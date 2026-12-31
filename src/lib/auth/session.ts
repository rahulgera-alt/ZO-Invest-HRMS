import "server-only";
import { cookies } from "next/headers";

export const COOKIE = "hrms_session";
const MAX_AGE_S = 60 * 60 * 8; // matches backend ADMIN_TOKEN_TTL default

export async function setSessionToken(token: string) {
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    // Defaults to true in production (HTTPS). Set COOKIE_SECURE=false only on HTTP-only VPN staging.
    secure: process.env.COOKIE_SECURE !== "false" && process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

export async function readSessionToken(): Promise<string | null> {
  return (await cookies()).get(COOKIE)?.value ?? null;
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export function devLoginEnabled() {
  return false;
}
