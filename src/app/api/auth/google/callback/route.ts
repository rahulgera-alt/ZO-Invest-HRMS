import { NextResponse, type NextRequest } from "next/server";
import { decodeIdToken } from "arctic";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import { googleClient, allowedDomains } from "@/lib/auth/google";
import { createSession } from "@/lib/auth/session";
import { audit } from "@/lib/audit";

type GoogleClaims = { email?: string; email_verified?: boolean; hd?: string; name?: string };

export async function GET(req: NextRequest) {
  const fail = (code: string) => {
    const r = NextResponse.redirect(new URL(`/login?error=${code}`, req.url));
    r.cookies.delete("g_state");
    r.cookies.delete("g_verifier");
    return r;
  };

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const savedState = req.cookies.get("g_state")?.value;
  const verifier = req.cookies.get("g_verifier")?.value;
  if (!code || !state || !savedState || !verifier || state !== savedState) return fail("state");

  let claims: GoogleClaims;
  try {
    const tokens = await googleClient(req.nextUrl.origin).validateAuthorizationCode(code, verifier);
    // The ID token comes straight from Google's token endpoint over TLS, so decoding is enough.
    claims = decodeIdToken(tokens.idToken()) as GoogleClaims;
  } catch (e) {
    // Log Google's reason (e.g. invalid_client, redirect_uri_mismatch) — never tokens or secrets.
    const err = e as { code?: string; description?: string | null; message?: string };
    console.error("Google token exchange failed:", err.code ?? err.message, err.description ?? "");
    return fail("google");
  }

  const email = (claims.email || "").toLowerCase();
  const domain = email.split("@")[1] || "";
  if (!email || claims.email_verified !== true || !allowedDomains().includes(domain) || (claims.hd && claims.hd.toLowerCase() !== domain)) {
    return fail("domain");
  }

  const db = await getDb();
  let [emp] = await db.select().from(t.employees).where(sql`lower(${t.employees.email}) = ${email}`);

  // First sign-in of a bootstrap admin whose record has no email yet.
  const bootstrapAdmins = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase());
  if (!emp && bootstrapAdmins.includes(email)) {
    [emp] = await db.update(t.employees).set({ email, updatedAt: new Date() })
      .where(and(eq(t.employees.role, "admin"), isNull(t.employees.email))).returning();
  }
  if (!emp) return fail("not_registered");
  if (emp.status === "exited") return fail("inactive");

  await createSession({ eid: emp.id, via: "google" });
  await audit({ actorId: emp.id, actorLabel: emp.displayName }, "LOGIN", "session", emp.id, "Signed in with Google");

  const res = NextResponse.redirect(new URL("/", req.url));
  res.cookies.delete("g_state");
  res.cookies.delete("g_verifier");
  return res;
}
