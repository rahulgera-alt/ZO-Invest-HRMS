import "server-only";
import { cookies } from "next/headers";

export const SESSION_COOKIE = "hrms_session";

/** Base URL of the unified Express + MongoDB backend (no trailing slash). */
export function backendUrl(): string {
  return (process.env.BACKEND_API_URL || "http://localhost:4000").replace(/\/+$/, "");
}

const DATE_KEY_RE = /(At|at|Until)$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Restores JSON ISO timestamp strings back to Date instances on timestamp fields. */
export function hydrateDates<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((item) => hydrateDates(item)) as unknown as T;
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === "string" && DATE_KEY_RE.test(k) && ISO_RE.test(v)) {
        out[k] = new Date(v);
      } else {
        out[k] = hydrateDates(v);
      }
    }
    return out as T;
  }
  return value;
}

export class BackendError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function getSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/**
 * Authenticated HTTP helper for calling the Express + MongoDB backend from Next.js
 * Server Components, Server Actions, and Route Handlers.
 */
export async function backendFetch<T = unknown>(
  path: string,
  init: RequestInit & { raw?: boolean; skipAuth?: boolean; tokenOverride?: string | null } = {}
): Promise<T> {
  const { raw, skipAuth, tokenOverride, headers: extraHeaders, ...rest } = init;
  const headers = new Headers(extraHeaders);
  if (!skipAuth) {
    const token = tokenOverride !== undefined ? tokenOverride : await getSessionToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  if (rest.body && !(rest.body instanceof FormData) && typeof rest.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${backendUrl()}${path.startsWith("/") ? path : `/${path}`}`, {
    ...rest,
    headers,
    cache: "no-store",
  });

  if (raw) {
    if (!res.ok) {
      const msg = (await res.text()).slice(0, 300) || `Backend error (${res.status})`;
      throw new BackendError(res.status, msg);
    }
    return res as unknown as T;
  }

  const text = await res.text();
  let json: { succeeded?: boolean; data?: unknown; message?: string; code?: string } | null = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    throw new BackendError(res.status, json?.message || text.slice(0, 300) || `Request failed (${res.status})`, json?.code);
  }

  return hydrateDates((json ?? text) as T);
}

/** Shorthand returning `{ data }` payload unwrapped when present. */
export async function backendData<T>(path: string, init?: Parameters<typeof backendFetch>[1]): Promise<T> {
  const res = await backendFetch<{ data?: T } & T>(path, init);
  if (res && typeof res === "object" && "data" in res && res.data !== undefined) {
    return res.data as T;
  }
  return res as T;
}

export async function backendJson<T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  opts?: { skipAuth?: boolean; tokenOverride?: string | null }
): Promise<T> {
  return backendData<T>(path, {
    method,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    skipAuth: opts?.skipAuth,
    tokenOverride: opts?.tokenOverride,
  });
}

export async function backendUpload<T>(path: string, file: File | Blob, fields?: Record<string, string>, fileName?: string, opts?: { skipAuth?: boolean }): Promise<T> {
  const fd = new FormData();
  fd.append("file", file, fileName ?? (file instanceof File ? file.name : "upload.bin"));
  if (fields) {
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  }
  return backendData<T>(path, { method: "POST", body: fd, skipAuth: opts?.skipAuth });
}
