"use client";
import { useActionState } from "react";
import type { FormState } from "@/app/actions/people";

/** One-field "add" form (departments, locations). */
export function MiniForm({ action, placeholder, label }: { action: (s: FormState, fd: FormData) => Promise<FormState>; placeholder: string; label: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const err = state?.fieldErrors?.name?.[0] ?? state?.error;
  return (
    <form action={formAction} style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <div className="field" style={{ flex: 1 }}>
          <input name="name" placeholder={placeholder} aria-label={label} required minLength={2} />
        </div>
        <button className="btn" disabled={pending}>{pending ? "Adding…" : "Add"}</button>
      </div>
      {err ? <span className="small" style={{ color: "var(--bad)" }}>{err}</span> : state?.ok ? <span className="small" style={{ color: "var(--ok)" }}>{state.ok}</span> : null}
    </form>
  );
}
