"use client";
import { useState } from "react";
import { passwordSignIn, type PwState } from "@/app/actions/auth";
import { useFormAction } from "./use-form";

export function LoginForm() {
  const [state, onSubmit, pending] = useFormAction<PwState>(passwordSignIn, undefined);
  const [show, setShow] = useState(false);
  return (
    <form onSubmit={onSubmit} style={{ display: "grid", gap: 12 }}>
      {state?.error ? <div className="alert bad" role="alert">{state.error}</div> : null}
      <label className="lf">
        <span>Email</span>
        <input className="inp" name="email" type="email" autoComplete="username" required autoFocus placeholder="you@company.com" />
      </label>
      <label className="lf">
        <span>Password</span>
        <span className="lf-pw">
          <input className="inp" name="password" type={show ? "text" : "password"} autoComplete="current-password" required />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}>{show ? "Hide" : "Show"}</button>
        </span>
      </label>
      <button className="btn pri" disabled={pending} style={{ width: "100%", justifyContent: "center", padding: "10px 14px", marginTop: 4 }}>
        {pending ? <span className="spinner" /> : "Sign in"}
      </button>
      <p className="muted small" style={{ margin: 0, textAlign: "center" }}>Forgot your password? Ask HR to reset it.</p>
    </form>
  );
}
