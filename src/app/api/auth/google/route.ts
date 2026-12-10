import { NextResponse, type NextRequest } from "next/server";
import { generateState, generateCodeVerifier } from "arctic";
import { googleClient, googleConfigured, allowedDomains } from "@/lib/auth/google";

export async function GET(req: NextRequest) {
  if (!googleConfigured()) return NextResponse.redirect(new URL("/login?error=google_not_configured", req.url));
  const state = generateState();
  const verifier = generateCodeVerifier();
  const url = googleClient(req.nextUrl.origin).createAuthorizationURL(state, verifier, ["openid", "email", "profile"]);
  const domains = allowedDomains();
  if (domains.length === 1) url.searchParams.set("hd", domains[0]); // Google shows only work accounts
  url.searchParams.set("prompt", "select_account");

  const res = NextResponse.redirect(url);
  const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: 600 };
  res.cookies.set("g_state", state, opts);
  res.cookies.set("g_verifier", verifier, opts);
  return res;
}
