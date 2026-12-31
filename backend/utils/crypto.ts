import crypto from "crypto";
import { env } from "../config/env";

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function sha1Hex(input: Buffer): string {
  return crypto.createHash("sha1").update(input).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function generateOtp(digits = 6): string {
  const min = 10 ** (digits - 1);
  const max = 10 ** digits;
  return String(crypto.randomInt(min, max));
}

function getEncryptionKey(rawSecret: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(rawSecret)) {
    return Buffer.from(rawSecret, "hex");
  }
  return crypto.createHash("sha256").update(rawSecret).digest();
}

export function encryptBuffer(plain: Buffer, secret = env.documentEncryptionKey): { cipher: Buffer; iv: string; authTag: string } | null {
  if (!secret) return null;
  const key = getEncryptionKey(secret);
  const iv = crypto.randomBytes(12);
  const cipherObj = crypto.createCipheriv("aes-256-gcm", key, iv);
  const cipher = Buffer.concat([cipherObj.update(plain), cipherObj.final()]);
  return {
    cipher,
    iv: iv.toString("base64"),
    authTag: cipherObj.getAuthTag().toString("base64"),
  };
}

export function decryptBuffer(cipher: Buffer, ivB64: string, authTagB64: string, secret = env.documentEncryptionKey): Buffer {
  const key = getEncryptionKey(secret);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(authTagB64, "base64"));
  return Buffer.concat([decipher.update(cipher), decipher.final()]);
}

export interface SignedUrlPayload {
  kind: "hris_attachment" | "form16";
  docId: string;
  attachmentId?: string;
  part?: "a" | "b";
  exp: number;
}

export function signDownloadToken(payload: Omit<SignedUrlPayload, "exp">, ttlSeconds = env.signedUrlTtlSeconds): string {
  const full: SignedUrlPayload = { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const body = Buffer.from(JSON.stringify(full)).toString("base64url");
  const sig = crypto.createHmac("sha256", env.oauthJwtSecret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyDownloadToken(token: string): SignedUrlPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac("sha256", env.oauthJwtSecret).update(body).digest("base64url");
  if (!safeEqualHex(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SignedUrlPayload;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isValidUuidLike(val: string): boolean {
  return /^[0-9a-f-]{8,}$/i.test(val);
}
