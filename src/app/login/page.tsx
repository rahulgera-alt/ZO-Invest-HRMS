import { redirect } from "next/navigation";
import { asc, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { getViewer } from "@/lib/auth/current";
import { devLoginEnabled } from "@/lib/auth/session";
import { devSignIn } from "@/app/actions/auth";
import { Avatar, ROLES } from "@/components/ui";
import { LoginForm } from "@/components/login-form";

export const metadata = { title: "Sign in" };


export default async function LoginPage() {
  if (await getViewer()) redirect("/");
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
        <p className="muted" style={{ margin: "6px 0 20px" }}>Use the email and password HR gave you.</p>
        <LoginForm />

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
