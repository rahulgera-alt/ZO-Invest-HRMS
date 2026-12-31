"use server";
import { redirect } from "next/navigation";
import { backendJson, BackendError } from "@/lib/backend";
import { destroySession, setSessionToken } from "@/lib/auth/session";
import { getViewer, requireViewer } from "@/lib/auth/current";
import { passwordOk, PASSWORD_RULE } from "@/lib/auth/password";
import { audit } from "@/lib/audit";

export type PwState = { error?: string; ok?: string } | undefined;

export async function devSignIn() {
  redirect("/login");
}

export async function signOut() {
  const v = await getViewer();
  if (v) {
    await audit({ actorId: v.id, actorLabel: v.name }, "LOGOUT", "session", v.id, "Signed out").catch(() => undefined);
  }
  await destroySession();
  redirect("/login");
}

/** Authenticates directly against the Express + MongoDB backend (POST /api/hrms/auth/login). */
export async function passwordSignIn(_: PwState, fd: FormData): Promise<PwState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };
  try {
    const res = await backendJson<{ token: string; user: { id: string; email: string; name: string; role: string } }>(
      "POST",
      "/api/hrms/auth/login",
      { email, password },
      { skipAuth: true }
    );
    await setSessionToken(res.token);
  } catch (err) {
    if (err instanceof BackendError) return { error: err.message };
    return { error: "Unable to reach the HRMS backend. Ensure backend/ is running." };
  }
  redirect("/");
}

/** HR/admin sets (or resets) someone's password through the backend. */
export async function setPasswordFor(_: PwState, fd: FormData): Promise<PwState> {
  const v = await requireViewer();
  if (!v.isPeopleAdmin) return { error: "Only HR or admins can set passwords." };
  const id = String(fd.get("id") ?? "").trim();
  const pw = String(fd.get("password") ?? "");
  if (!passwordOk(pw)) return { error: PASSWORD_RULE };
  try {
    await backendJson("POST", "/api/hrms/auth/password/set", { employeeId: id, password: pw });
    await audit({ actorId: v.id, actorLabel: v.name }, "PASSWORD_SET", "employee", id, `Set the sign-in password for employee ${id}`);
    return { ok: "Password set successfully." };
  } catch (err) {
    return { error: err instanceof BackendError ? err.message : "Failed to set password." };
  }
}

/** Anyone changes their own password (current one required). */
export async function changeOwnPassword(_: PwState, fd: FormData): Promise<PwState> {
  const v = await requireViewer();
  const cur = String(fd.get("current") ?? "");
  const next = String(fd.get("password") ?? "");
  const again = String(fd.get("again") ?? "");
  if (!passwordOk(next)) return { error: PASSWORD_RULE };
  if (next !== again) return { error: "The new passwords don't match." };
  try {
    await backendJson("POST", "/api/hrms/auth/password/change", { currentPassword: cur, newPassword: next });
    await audit({ actorId: v.id, actorLabel: v.name }, "PASSWORD_CHANGE", "employee", v.id, "Changed own password");
    return { ok: "Password changed." };
  } catch (err) {
    return { error: err instanceof BackendError ? err.message : "Your current password is incorrect." };
  }
}
