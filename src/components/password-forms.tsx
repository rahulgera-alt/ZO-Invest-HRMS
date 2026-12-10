"use client";
import { useRef } from "react";
import { changeOwnPassword, setPasswordFor, type PwState } from "@/app/actions/auth";
import { useFormAction } from "./use-form";

const RULE = "At least 8 characters, with a letter and a number.";

/** HR/admin: set or reset someone's sign-in password (also clears a lockout). */
export function SetPasswordForm({ id, hasPassword, email }: { id: number; hasPassword: boolean; email: string | null }) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, onSubmit, pending] = useFormAction<PwState>(async (prev, fd) => {
    const r = await setPasswordFor(prev, fd);
    if (r?.ok) ref.current?.reset();
    return r;
  }, undefined);
  return (
    <form ref={ref} onSubmit={onSubmit} className="card-b pwf">
      <input type="hidden" name="id" value={id} />
      <div className="muted small">
        {email ? <>Signs in with <b>{email}</b>. </> : <>Add a sign-in email (Edit) before setting a password. </>}
        {hasPassword ? "A password is set; saving a new one replaces it." : "No password set yet: they can't sign in."}
      </div>
      <div className="pwf-row">
        <input className="inp" name="password" type="text" autoComplete="new-password" minLength={8} required placeholder={hasPassword ? "New password" : "Set a password"} disabled={!email} />
        <button className="btn pri" disabled={pending || !email}>{pending ? <span className="spinner" /> : hasPassword ? "Reset password" : "Set password"}</button>
      </div>
      <div className="faint small">{RULE} Share it with them privately; they can change it from their profile.</div>
      {state?.error ? <div className="alert bad small" role="alert">{state.error}</div> : null}
      {state?.ok ? <div className="alert ok small" role="status">{state.ok}</div> : null}
    </form>
  );
}

/** Anyone: change your own password. */
export function ChangePasswordForm() {
  const ref = useRef<HTMLFormElement>(null);
  const [state, onSubmit, pending] = useFormAction<PwState>(async (prev, fd) => {
    const r = await changeOwnPassword(prev, fd);
    if (r?.ok) ref.current?.reset();
    return r;
  }, undefined);
  return (
    <form ref={ref} onSubmit={onSubmit} className="card-b pwf">
      <input className="inp" name="current" type="password" autoComplete="current-password" required placeholder="Current password" />
      <input className="inp" name="password" type="password" autoComplete="new-password" minLength={8} required placeholder="New password" />
      <input className="inp" name="again" type="password" autoComplete="new-password" minLength={8} required placeholder="New password again" />
      <div className="faint small">{RULE}</div>
      <div><button className="btn pri" disabled={pending}>{pending ? <span className="spinner" /> : "Change password"}</button></div>
      {state?.error ? <div className="alert bad small" role="alert">{state.error}</div> : null}
      {state?.ok ? <div className="alert ok small" role="status">{state.ok}</div> : null}
    </form>
  );
}
