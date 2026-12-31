import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/current";
import { LoginForm } from "@/components/login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getViewer()) redirect("/");

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16, background: "linear-gradient(160deg,#1d1b2c 0%,#2c2750 55%,#3b3470 100%)" }}>
      <div className="card" style={{ width: "100%", maxWidth: 400, padding: 28 }}>
        <div className="logo" style={{ margin: "0 0 16px" }}>ZO</div>
        <h1 style={{ fontSize: 22 }}>Sign in to ZOInvest HRMS</h1>
        <p className="muted" style={{ margin: "6px 0 20px" }}>Use the email and password HR gave you.</p>
        <LoginForm />
      </div>
    </div>
  );
}
