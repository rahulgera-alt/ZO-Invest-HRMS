import { redirect } from "next/navigation";
import { asc, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { getViewer } from "@/lib/auth/current";
import { devLoginEnabled } from "@/lib/auth/session";
import { googleConfigured, allowedDomains } from "@/lib/auth/google";
import { devSignIn } from "@/app/actions/auth";
import { Avatar, ROLES } from "@/components/ui";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  state: "The sign-in link expired. Please try again.",
  google: "Google sign-in failed. Please try again.",
  domain: `Use your work Google account (${allowedDomains().join(", ")}).`,
  not_registered: "Your account isn't set up in the HRMS yet. Ask HR to add your work email to your profile.",
  inactive: "Your HRMS access has ended.",
  google_not_configured: "Google sign-in isn't configured yet (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getViewer()) redirect("/");
  const { error } = await searchParams;
  const dev = devLoginEnabled();
  const people = dev
    ? await (await getDb()).select({ id: t.employees.id, name: t.employees.displayName, role: t.employees.role, code: t.employees.code })
        .from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName))
    : [];

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16, background: "linear-gradient(160deg,#1d1b2c 0%,#2c2750 55%,#3b3470 100%)" }}>
      <div className="card" style={{ width: "100%", maxWidth: 400, padding: 28 }}>
        <div className="logo" style={{ margin: "0 0 16px" }}>ZO</div>
        <h1 style={{ fontSize: 22 }}>Sign in to ZOInvest HRMS</h1>
        <p className="muted" style={{ margin: "6px 0 20px" }}>Use your WinZO Google Workspace account.</p>
        {error ? <div className="alert bad">{ERRORS[error] ?? "Sign-in failed."}</div> : null}
        <a href="/api/auth/google" className="btn pri" style={{ width: "100%", justifyContent: "center", padding: "10px 14px" }} aria-disabled={!googleConfigured()}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
          Continue with Google
        </a>

        {dev ? (
          <div style={{ marginTop: 24 }}>
            <div className="alert info small" style={{ marginBottom: 10 }}>
              <b>Local dev sign-in.</b> Only on <code>next dev</code> with DEV_LOGIN=true; never available on the live site.
            </div>
            <div className="card">
              {people.map((p) => (
                <form key={p.id} action={devSignIn} style={{ borderBottom: "1px solid var(--line2)" }}>
                  <input type="hidden" name="eid" value={p.id} />
                  <button className="btn ghost" style={{ width: "100%", justifyContent: "flex-start", padding: "10px 12px", gap: 10 }}>
                    <Avatar name={p.name} />
                    <span style={{ textAlign: "left" }}>
                      <b style={{ display: "block" }}>{p.name}</b>
                      <span className="muted small">{p.code} · {ROLES[p.role]}</span>
                    </span>
                  </button>
                </form>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
