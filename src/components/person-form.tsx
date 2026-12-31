"use client";
import { useActionState } from "react";
import Link from "next/link";
import type { FormState } from "@/app/actions/people";

type Opt = { id: string; name: string };
type Values = Partial<Record<string, string | number | null>>;
type Ctx = { get: (k: string) => string; err: (k: string) => string | undefined };

function Input({ ctx, name, label, type = "text", required, hint }: { ctx: Ctx; name: string; label: string; type?: string; required?: boolean; hint?: string }) {
  const e = ctx.err(name);
  return (
    <div className="field">
      <label htmlFor={name}>{label}{required ? " *" : ""}</label>
      <input id={name} name={name} type={type} defaultValue={ctx.get(name)} required={required} aria-invalid={!!e} aria-describedby={e ? `${name}-err` : undefined} />
      {e ? <span id={`${name}-err`} className="small" style={{ color: "var(--bad)" }}>{e}</span> : hint ? <span className="faint small">{hint}</span> : null}
    </div>
  );
}

function Select({ ctx, name, label, options, empty }: { ctx: Ctx; name: string; label: string; options: [string, string][]; empty?: string }) {
  const e = ctx.err(name);
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <select id={name} name={name} defaultValue={ctx.get(name)} aria-invalid={!!e} aria-describedby={e ? `${name}-err` : undefined}>
        {empty !== undefined ? <option value="">{empty}</option> : null}
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
      {e ? <span id={`${name}-err`} className="small" style={{ color: "var(--bad)" }}>{e}</span> : null}
    </div>
  );
}

export function PersonForm({
  action, values, mode, lookups, cancelHref,
}: {
  action: (s: FormState, fd: FormData) => Promise<FormState>;
  values: Values;
  /** admin/create = every field; self = only personal contact fields. */
  mode: "admin" | "self" | "create";
  lookups?: { departments: Opt[]; locations: Opt[]; managers: Opt[] };
  cancelHref: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  // After a submit React resets the form to defaultValue, so feed back what was submitted.
  const ctx: Ctx = {
    get: (k) => (state?.values && k in state.values ? state.values[k] : values[k] == null ? "" : String(values[k])),
    err: (k) => state?.fieldErrors?.[k]?.[0],
  };
  const full = mode !== "self";
  const opts = (list?: Opt[], skip?: string) => (list ?? []).filter((o) => o.id !== skip).map((o) => [String(o.id), o.name] as [string, string]);

  return (
    <form action={formAction} className="card card-b" style={{ display: "grid", gap: 18 }}>
      {values.id ? <input type="hidden" name="id" value={String(values.id)} /> : null}
      {state?.error ? <div className="alert bad" role="alert">{state.error}</div> : null}
      {state?.ok ? <div className="alert ok" role="status">{state.ok}</div> : null}

      {full ? (
        <>
          <h3 style={{ fontSize: 14 }}>Identity</h3>
          <div className="form-grid">
            <Input ctx={ctx} name="firstName" label="First name" required />
            <Input ctx={ctx} name="lastName" label="Last name" />
            <Input ctx={ctx} name="email" label="Sign-in email" type="email" hint="Any email: used with the password to sign in" />
            <Select ctx={ctx} name="gender" label="Gender" empty="Not specified" options={["Female", "Male", "Non-binary", "Prefer not to say"].map((g) => [g, g])} />
            <Input ctx={ctx} name="dateOfBirth" label="Date of birth" type="date" />
          </div>
          <h3 style={{ fontSize: 14 }}>Job</h3>
          <div className="form-grid">
            <Input ctx={ctx} name="designation" label="Job title" />
            <Select ctx={ctx} name="employmentType" label="Employment type" options={[["full_time", "Full time"], ["intern", "Intern"], ["contract", "Contract"], ["consultant", "Consultant"]]} />
            <Select ctx={ctx} name="departmentId" label="Department" empty="—" options={opts(lookups?.departments)} />
            <Select ctx={ctx} name="locationId" label="Location" empty="—" options={opts(lookups?.locations)} />
            <Select ctx={ctx} name="managerId" label="Reports to" empty="No manager" options={opts(lookups?.managers, String(values.id ?? ""))} />
            <Input ctx={ctx} name="dateOfJoining" label="Date of joining" type="date" />
            <Select ctx={ctx} name="status" label="Status" options={[["onboarding", "Onboarding"], ["probation", "Probation"], ["active", "Active"], ["notice", "Notice period"], ["exited", "Exited"]]} />
            <Input ctx={ctx} name="exitDate" label="Exit date" type="date" />
            <Select ctx={ctx} name="role" label="HRMS access" options={[["employee", "Employee"], ["hr", "HR"], ["admin", "Admin"]]} />
          </div>
        </>
      ) : null}

      <h3 style={{ fontSize: 14 }}>Contact</h3>
      <div className="form-grid">
        <Input ctx={ctx} name="phone" label="Mobile" type="tel" />
        <Input ctx={ctx} name="personalEmail" label="Personal email" type="email" />
      </div>

      <div style={{ display: "flex", gap: 10 }}>
        <button className="btn pri" disabled={pending}>{pending ? "Saving…" : mode === "create" ? "Add employee" : "Save changes"}</button>
        <Link href={cancelHref} className="btn ghost">{state?.ok ? "Done" : "Cancel"}</Link>
      </div>
    </form>
  );
}
