import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import mongoose from "mongoose";
import { env } from "../config/env";
import type { IStoredFileRef } from "../models/Payroll";
import { ApiError } from "../utils/ApiError";
import { decryptBuffer, encryptBuffer, sha1Hex, sha256Hex } from "../utils/crypto";

interface B2AuthSession {
  authorizationToken: string;
  apiUrl: string;
  downloadUrl: string;
  bucketId?: string;
  bucketName?: string;
  expiresAtMs: number;
}

let b2Session: B2AuthSession | null = null;

function safeFileName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || `file_${Date.now()}.bin`;
}

function resolveDriver(): "backblaze" | "local" | "gridfs" {
  return env.storageDriver;
}

async function authorizeB2(force = false): Promise<B2AuthSession> {
  if (!env.backblaze.configured) {
    throw new ApiError(503, "Backblaze B2 keys are not configured.", "STORAGE_NOT_CONFIGURED");
  }
  if (!force && b2Session && Date.now() < b2Session.expiresAtMs) {
    return b2Session;
  }
  const basic = Buffer.from(`${env.backblaze.keyId}:${env.backblaze.applicationKey}`).toString("base64");
  const res = await fetch("https://api.backblazeb2.com/b2api/v3/b2_authorize_account", {
    method: "GET",
    headers: { Authorization: `Basic ${basic}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new ApiError(502, `Backblaze B2 authorization failed (${res.status}): ${errText}`, "B2_AUTH_ERROR");
  }
  const data = (await res.json()) as {
    authorizationToken: string;
    apiUrl?: string;
    downloadUrl?: string;
    allowed?: { bucketId?: string; bucketName?: string; buckets?: Array<{ id?: string; name?: string }> };
    apiInfo?: {
      storageApi?: {
        apiUrl?: string;
        downloadUrl?: string;
        bucketId?: string;
        bucketName?: string;
        buckets?: Array<{ id?: string; name?: string }>;
      };
    };
  };

  const storageApi = data.apiInfo?.storageApi;
  const apiUrl = storageApi?.apiUrl ?? data.apiUrl ?? "";
  const downloadUrl = storageApi?.downloadUrl ?? data.downloadUrl ?? "";
  const bucketId =
    env.backblaze.bucketId ||
    storageApi?.bucketId ||
    storageApi?.buckets?.[0]?.id ||
    data.allowed?.bucketId ||
    data.allowed?.buckets?.[0]?.id;
  const bucketName =
    env.backblaze.bucketName ||
    storageApi?.bucketName ||
    storageApi?.buckets?.[0]?.name ||
    data.allowed?.bucketName ||
    data.allowed?.buckets?.[0]?.name;

  if (!apiUrl || !downloadUrl) {
    throw new ApiError(502, "Backblaze B2 response missing apiUrl/downloadUrl.", "B2_AUTH_ERROR");
  }

  b2Session = {
    authorizationToken: data.authorizationToken,
    apiUrl: apiUrl.replace(/\/+$/, ""),
    downloadUrl: downloadUrl.replace(/\/+$/, ""),
    bucketId,
    bucketName,
    expiresAtMs: Date.now() + 20 * 3600_000,
  };
  return b2Session;
}

async function resolveB2Bucket(session: B2AuthSession): Promise<{ bucketId: string; bucketName: string }> {
  if (session.bucketId && session.bucketName) {
    return { bucketId: session.bucketId, bucketName: session.bucketName };
  }
  const res = await fetch(`${session.apiUrl}/b2api/v3/b2_list_buckets`, {
    method: "POST",
    headers: { Authorization: session.authorizationToken, "Content-Type": "application/json" },
    body: JSON.stringify({
      accountId: env.backblaze.keyId,
      ...(session.bucketId ? { bucketId: session.bucketId } : {}),
      ...(session.bucketName ? { bucketName: session.bucketName } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const errText = (await res.text()).slice(0, 300);
    throw new ApiError(
      502,
      `Backblaze B2 bucket lookup failed (${res.status}). Set BACKBLAZE_BUCKET_ID and BACKBLAZE_BUCKET_NAME in backend/.env. ${errText}`,
      "B2_BUCKET_ERROR"
    );
  }
  const body = (await res.json()) as { buckets?: Array<{ bucketId: string; bucketName: string }> };
  const bucket = body.buckets?.[0];
  if (!bucket?.bucketId || !bucket?.bucketName) {
    throw new ApiError(
      503,
      "No Backblaze B2 bucket found. Create a bucket or set BACKBLAZE_BUCKET_ID and BACKBLAZE_BUCKET_NAME in backend/.env.",
      "B2_BUCKET_MISSING"
    );
  }
  session.bucketId = bucket.bucketId;
  session.bucketName = bucket.bucketName;
  return { bucketId: bucket.bucketId, bucketName: bucket.bucketName };
}

function encodeB2Path(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

async function uploadToBackblaze(key: string, payload: Buffer, mimeType: string): Promise<{ fileId: string; bucketId: string; bucketName: string }> {
  let session = await authorizeB2();
  const bucket = await resolveB2Bucket(session);

  let urlRes = await fetch(`${session.apiUrl}/b2api/v3/b2_get_upload_url`, {
    method: "POST",
    headers: { Authorization: session.authorizationToken, "Content-Type": "application/json" },
    body: JSON.stringify({ bucketId: bucket.bucketId }),
    signal: AbortSignal.timeout(15_000),
  });
  if (urlRes.status === 401) {
    session = await authorizeB2(true);
    urlRes = await fetch(`${session.apiUrl}/b2api/v3/b2_get_upload_url`, {
      method: "POST",
      headers: { Authorization: session.authorizationToken, "Content-Type": "application/json" },
      body: JSON.stringify({ bucketId: bucket.bucketId }),
      signal: AbortSignal.timeout(15_000),
    });
  }
  if (!urlRes.ok) {
    throw new ApiError(502, `Backblaze B2 upload URL request failed (${urlRes.status}).`, "B2_UPLOAD_ERROR");
  }
  const { uploadUrl, authorizationToken: uploadToken } = (await urlRes.json()) as {
    uploadUrl: string;
    authorizationToken: string;
  };

  const uploadRes = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Authorization: uploadToken,
      "X-Bz-File-Name": encodeB2Path(key),
      "Content-Type": mimeType || "b2/x-auto",
      "Content-Length": String(payload.byteLength),
      "X-Bz-Content-Sha1": sha1Hex(payload),
    },
    body: new Uint8Array(payload),
    signal: AbortSignal.timeout(60_000),
  });
  if (!uploadRes.ok) {
    const errText = (await uploadRes.text()).slice(0, 300);
    throw new ApiError(502, `Backblaze B2 upload failed (${uploadRes.status}): ${errText}`, "B2_UPLOAD_ERROR");
  }
  const uploaded = (await uploadRes.json()) as { fileId: string };
  return { fileId: uploaded.fileId, bucketId: bucket.bucketId, bucketName: bucket.bucketName };
}

async function downloadFromBackblaze(ref: IStoredFileRef): Promise<Buffer> {
  let session = await authorizeB2();
  const bucketName = ref.bucketName || (await resolveB2Bucket(session)).bucketName;
  const url = `${session.downloadUrl}/file/${encodeURIComponent(bucketName)}/${encodeB2Path(ref.key)}`;
  let res = await fetch(url, {
    headers: { Authorization: session.authorizationToken },
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 401) {
    session = await authorizeB2(true);
    res = await fetch(url, {
      headers: { Authorization: session.authorizationToken },
      signal: AbortSignal.timeout(60_000),
    });
  }
  if (!res.ok) {
    throw new ApiError(res.status === 404 ? 404 : 502, `Backblaze B2 download failed (${res.status}).`, "B2_DOWNLOAD_ERROR");
  }
  return Buffer.from(await res.arrayBuffer());
}

function getGridFsBucket(): mongoose.mongo.GridFSBucket {
  if (!mongoose.connection.db) {
    throw new ApiError(503, "MongoDB connection is not ready for GridFS.", "DB_NOT_READY");
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "hrms_files" });
}

export async function saveFile(params: {
  folder: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  driverOverride?: "backblaze" | "local" | "gridfs";
}): Promise<IStoredFileRef> {
  const driver = params.driverOverride ?? resolveDriver();
  const cleanName = safeFileName(params.fileName);
  const key = `${params.folder.replace(/^\/+|\/+$/g, "")}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${cleanName}`;
  const hash = sha256Hex(params.buffer);

  // Encrypt binary contents at rest when DOCUMENT_ENCRYPTION_KEY is configured.
  const enc = encryptBuffer(params.buffer);
  const bytesToStore = enc ? enc.cipher : params.buffer;

  const baseMeta = {
    driver,
    key,
    fileName: cleanName,
    mimeType: params.mimeType || "application/pdf",
    size: params.buffer.byteLength,
    sha256: hash,
    encrypted: Boolean(enc),
    ...(enc ? { iv: enc.iv, authTag: enc.authTag } : {}),
  };

  if (driver === "backblaze") {
    const uploaded = await uploadToBackblaze(key, bytesToStore, params.mimeType || "application/octet-stream");
    return {
      ...baseMeta,
      bucketId: uploaded.bucketId,
      bucketName: uploaded.bucketName,
      b2FileId: uploaded.fileId,
    };
  }

  if (driver === "gridfs") {
    const bucket = getGridFsBucket();
    await new Promise<void>((resolve, reject) => {
      const stream = bucket.openUploadStream(key, { metadata: { mimeType: params.mimeType, sha256: hash } });
      stream.once("finish", () => resolve());
      stream.once("error", reject);
      stream.end(bytesToStore);
    });
    return baseMeta;
  }

  const dest = path.resolve(env.uploadDir, key);
  const root = path.resolve(env.uploadDir);
  if (!dest.startsWith(root + path.sep)) {
    throw new ApiError(400, "Invalid storage path.", "INVALID_PATH");
  }
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, bytesToStore);
  return baseMeta;
}

export async function readFile(ref: IStoredFileRef): Promise<Buffer> {
  let raw: Buffer;

  if (ref.driver === "backblaze") {
    raw = await downloadFromBackblaze(ref);
  } else if (ref.driver === "gridfs") {
    const bucket = getGridFsBucket();
    raw = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      const stream = bucket.openDownloadStreamByName(ref.key);
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.once("end", () => resolve(Buffer.concat(chunks)));
      stream.once("error", reject);
    });
  } else {
    const dest = path.resolve(env.uploadDir, ref.key);
    const root = path.resolve(env.uploadDir);
    if (!dest.startsWith(root + path.sep)) {
      throw new ApiError(400, "Invalid storage path.", "INVALID_PATH");
    }
    raw = await fs.readFile(dest);
  }

  if (ref.encrypted && ref.iv && ref.authTag) {
    return decryptBuffer(raw, ref.iv, ref.authTag);
  }
  return raw;
}
