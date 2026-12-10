import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

const COOKIE = "hrms_session";
const MAX_AGE_S = 60 * 60 * 12; // one working day

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET must be set (32+ random characters).");
  return new TextEncoder().encode(s);
}

export type SessionPayload = { eid: number; via: "password" | "dev" };

export async function createSession(p: SessionPayload) {
  const token = await new SignJWT({ ...p })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE_S}s`)
    .sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

export async function readSession(): Promise<SessionPayload | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (typeof payload.eid !== "number") return null;
    return { eid: payload.eid, via: payload.via === "dev" ? "dev" : "password" };
  } catch {
    return null;
  }
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

/** Dev sign-in (pick an employee without a password) exists only on a local dev server. */
export function devLoginEnabled() {
  return process.env.NODE_ENV === "development" && process.env.DEV_LOGIN === "true";
}
