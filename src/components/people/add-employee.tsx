"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { addEmployee, type NewEmployee } from "@/app/actions/add-employee";
import { toast } from "@/components/toast";
import { fD } from "@/lib/fmt";

type Opt = { id: number; name: string };
export type AddLookups = {
  code: string; today: string; departments: Opt[]; locations: Opt[]; managers: Opt[];
  leavePlans: (Opt & { isDefault: boolean })[]; timePolicies: (Opt & { isDefault: boolean })[];
  noticeDays: Record<NewEmployee["employmentType"], number>;
};

const STEPS = ["Basic details", "Job details", "Work details", "Compensation"] as const;
const COUNTRIES = ["India", "United Arab Emirates", "Singapore", "United Kingdom", "United States"];
const NATIONALITIES = ["Indian", "Emirati", "Singaporean", "British", "American", "Other"];
const WORKER: [NewEmployee["employmentType"], string][] = [["full_time", "Permanent"], ["intern", "Intern"], ["contract", "Contract"], ["consultant", "Consultant"]];
const PROBATION: [number, string][] = [[0, "No probation"], [90, "3 months (90 days)"], [180, "6 months (180 days)"]];

/** Which step each field sits on, so a server error jumps back to the right step. */
const STEP_OF: Record<string, number> = {
  workCountry: 0, firstName: 0, lastName: 0, displayName: 0, gender: 0, dateOfBirth: 0, code: 0, email: 0, phone: 0, personalEmail: 0,
  dateOfJoining: 1, designation: 1, departmentId: 1, locationId: 1, managerId: 1, dottedManagerId: 1,
  biometricId: 2, ctc: 3,
};

export function AddEmployeeWizard({ lk }: { lk: AddLookups }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [step, setStep] = useState(0);
  const [err, setErr] = useState<Record<string, string>>({});
  const [displayTouched, setDisplayTouched] = useState(false);
  const def = (xs: (Opt & { isDefault: boolean })[]) => xs.find((x) => x.isDefault)?.id ?? null;
  const [a, setA] = useState<NewEmployee>({
    workCountry: "India", firstName: "", middleName: "", lastName: "", displayName: "", gender: "" as NewEmployee["gender"], dateOfBirth: "", nationality: "Indian",
    code: lk.code, email: "", phone: "", personalEmail: "",
    dateOfJoining: "", designation: "", secondaryTitle: "", timeType: "full_time", employmentType: "full_time",
    departmentId: 0, locationId: lk.locations.length === 1 ? lk.locations[0].id : 0, managerId: null, dottedManagerId: null, probationDays: 90, noticeDays: lk.noticeDays.full_time,
    leavePlanId: def(lk.leavePlans), timePolicyId: def(lk.timePolicies), biometricId: "", role: "employee",
    payrollEnabled: true, ctc: null, ctcEffective: "", payFrequency: "monthly", taxRegime: "new", pfEligible: true, bonusInCtc: false,
  });
  const set = <K extends keyof NewEmployee>(k: K, val: NewEmployee[K]) => {
    setA((x) => {
      const n = { ...x, [k]: val };
      if (!displayTouched && (k === "firstName" || k === "lastName")) n.displayName = `${n.firstName} ${n.lastName}`.trim();
      if (k === "employmentType") n.noticeDays = lk.noticeDays[val as NewEmployee["employmentType"]];
      return n;
    });
    setErr((e) => { const rest = { ...e }; delete rest[k]; return rest; });
  };

  const check = (s: number) => {
    const e: Record<string, string> = {};
    const need = (k: keyof NewEmployee, label: string) => { if (!a[k]) e[k] = `${label} is required`; };
    if (s === 0) {
      need("firstName", "First name"); need("lastName", "Last name"); need("displayName", "Display name"); need("gender", "Gender"); need("dateOfBirth", "Date of birth"); need("code", "Employee number");
      if (a.dateOfBirth && a.dateOfBirth >= lk.today) e.dateOfBirth = "Date of birth must be in the past";
      if (a.email && !/^\S+@\S+\.\S+$/.test(a.email)) e.email = "Enter a valid email";
      if (a.personalEmail && !/^\S+@\S+\.\S+$/.test(a.personalEmail)) e.personalEmail = "Enter a valid email";
    }
    if (s === 1) { need("dateOfJoining", "Date of joining"); need("designation", "Job title"); need("departmentId", "Department"); need("locationId", "Location"); }
    if (s === 3 && a.payrollEnabled && !a.ctc) e.ctc = "Annual salary is required when payroll is on";
    setErr(e);
    return !Object.keys(e).length;
  };
  const next = () => { if (check(step)) setStep(step + 1); };
  const save = () => {
    if (!check(3)) return;
    start(async () => {
      const r = await addEmployee(a);
      if (r.error) {
        toast(r.error, "err");
        if (r.field) { setErr({ [r.field]: r.error }); if (STEP_OF[r.field] !== undefined) setStep(STEP_OF[r.field]); }
        return;
      }
      toast(r.ok ?? "Employee added.", "ok");
      router.push(`/people/${r.id}`);
    });
  };

  const status = !a.dateOfJoining ? null : a.dateOfJoining > lk.today ? "Onboarding (not joined yet)" : a.probationDays > 0 ? "Probation" : "Active";
  const probEnd = useMemo(() => {
    if (!a.dateOfJoining || !a.probationDays) return null;
    const d = new Date(`${a.dateOfJoining}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + a.probationDays);
    return d.toISOString().slice(0, 10);
  }, [a.dateOfJoining, a.probationDays]);
  const monthly = a.ctc ? Math.round(a.ctc / 12) : 0;
  const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

  const sel = (k: "departmentId" | "locationId" | "managerId" | "dottedManagerId" | "leavePlanId" | "timePolicyId", xs: Opt[], none: string) => (
    <select className="inp" id={`ae-${k}`} value={a[k] ?? ""} onChange={(e) => set(k, (Number(e.target.value) || (k === "departmentId" || k === "locationId" ? 0 : null)) as never)}>
      <option value="">{none}</option>{xs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </select>
  );
  const toggle = (k: "payrollEnabled" | "pfEligible" | "bonusInCtc", label: string, sub?: string) => (
    <label className="ae-tg"><input type="checkbox" checked={a[k]} onChange={(e) => set(k, e.target.checked)} /><span><b>{label}</b>{sub ? <small>{sub}</small> : null}</span></label>
  );

  return (
    <div className="ae">
      <div className="ae-top">
        <h2>Add New Employee</h2>
        <Link href="/org/dashboard" className="ae-x" aria-label="Close">×</Link>
      </div>
      <div className="ae-bar">
        <ol className="ae-steps">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "on" : i < step ? "done" : ""}>
              <button type="button" disabled={i > step} onClick={() => setStep(i)}><span className="n">{i < step ? "✓" : i + 1}</span>{s}</button>
            </li>
          ))}
        </ol>
        <div className="ae-acts">
          {step ? <button type="button" className="btn out" onClick={() => setStep(step - 1)} disabled={busy}>Back</button> : <Link href="/org/dashboard" className="btn out">Cancel</Link>}
          {step < 3 ? <button type="button" className="btn pri" onClick={next}>Continue</button>
            : <button type="button" className="btn pri" onClick={save} disabled={busy}>{busy ? "Saving…" : "Finish"}</button>}
        </div>
      </div>

      <div className="ae-body">
        {step === 0 ? (
          <section>
            <h3>Employee details</h3>
            <div className="ae-g1"><Field e={err} k="workCountry" label="Work country"><select className="inp" id="ae-workCountry" value={a.workCountry} onChange={(e) => set("workCountry", e.target.value)}>{COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></Field></div>
            <div className="ae-g2">
              <Field e={err} k="firstName" label="First name" req><input className="inp" id="ae-firstName" value={a.firstName} onChange={(e) => set("firstName", e.target.value)} placeholder="First name" /></Field>
              <Field e={err} k="middleName" label="Middle name"><input className="inp" id="ae-middleName" value={a.middleName} onChange={(e) => set("middleName", e.target.value)} placeholder="Middle name" /></Field>
              <Field e={err} k="lastName" label="Last name" req><input className="inp" id="ae-lastName" value={a.lastName} onChange={(e) => set("lastName", e.target.value)} placeholder="Last name" /></Field>
              <Field e={err} k="displayName" label="Display name" req hint="Shown across the HRMS"><input className="inp" id="ae-displayName" value={a.displayName} onChange={(e) => { setDisplayTouched(true); set("displayName", e.target.value); }} placeholder="Display name" /></Field>
              <Field e={err} k="gender" label="Gender" req><select className="inp" id="ae-gender" value={a.gender} onChange={(e) => set("gender", e.target.value as NewEmployee["gender"])}><option value="">Gender</option>{["Female", "Male", "Non-binary", "Prefer not to say"].map((g) => <option key={g}>{g}</option>)}</select></Field>
              <Field e={err} k="dateOfBirth" label="Date of birth" req><input className="inp" type="date" id="ae-dateOfBirth" value={a.dateOfBirth} max={lk.today} onChange={(e) => set("dateOfBirth", e.target.value)} /></Field>
              <Field e={err} k="nationality" label="Nationality"><select className="inp" id="ae-nationality" value={a.nationality} onChange={(e) => set("nationality", e.target.value)}>{NATIONALITIES.map((n) => <option key={n}>{n}</option>)}</select></Field>
              <Field e={err} k="series" label="Number series"><select className="inp" id="ae-series" disabled><option>Default number series (ZOI-)</option></select></Field>
              <Field e={err} k="code" label="Employee number" req hint="Next free number; change it only if needed"><input className="inp" id="ae-code" value={a.code} onChange={(e) => set("code", e.target.value.toUpperCase())} /></Field>
            </div>
            <h3>Contact details</h3>
            <div className="ae-g2">
              <Field e={err} k="email" label="Work email" hint="Used to sign in to the HRMS. Can be added later."><input className="inp" type="email" id="ae-email" value={a.email} onChange={(e) => set("email", e.target.value)} placeholder="name@zoinvest.in" /></Field>
              <Field e={err} k="phone" label="Mobile number"><input className="inp" type="tel" id="ae-phone" value={a.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98xxxxxxxx" /></Field>
              <Field e={err} k="personalEmail" label="Personal email"><input className="inp" type="email" id="ae-personalEmail" value={a.personalEmail} onChange={(e) => set("personalEmail", e.target.value)} placeholder="Personal email" /></Field>
            </div>
          </section>
        ) : null}

        {step === 1 ? (
          <section>
            <h3>Job details</h3>
            <div className="ae-g2">
              <Field e={err} k="dateOfJoining" label="Joining date" req><input className="inp" type="date" id="ae-dateOfJoining" value={a.dateOfJoining} onChange={(e) => set("dateOfJoining", e.target.value)} /></Field>
              <Field e={err} k="designation" label="Job title" req><input className="inp" id="ae-designation" value={a.designation} onChange={(e) => set("designation", e.target.value)} placeholder="e.g. Investment Analyst" /></Field>
              <Field e={err} k="secondaryTitle" label="Secondary job title"><input className="inp" id="ae-secondaryTitle" value={a.secondaryTitle} onChange={(e) => set("secondaryTitle", e.target.value)} /></Field>
              <Field e={err} k="timeType" label="Time type"><select className="inp" id="ae-timeType" value={a.timeType} onChange={(e) => set("timeType", e.target.value as NewEmployee["timeType"])}><option value="full_time">Full time</option><option value="part_time">Part time</option></select></Field>
              <Field e={err} k="employmentType" label="Worker type"><select className="inp" id="ae-employmentType" value={a.employmentType} onChange={(e) => set("employmentType", e.target.value as NewEmployee["employmentType"])}>{WORKER.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            </div>
            <h3>Organisation</h3>
            <div className="ae-g2">
              <Field e={err} k="departmentId" label="Department" req>{sel("departmentId", lk.departments, "Select department")}</Field>
              <Field e={err} k="locationId" label="Location" req>{sel("locationId", lk.locations, "Select location")}</Field>
              <Field e={err} k="managerId" label="Reporting manager">{sel("managerId", lk.managers, "Select manager")}</Field>
              <Field e={err} k="dottedManagerId" label="Dotted-line manager">{sel("dottedManagerId", lk.managers, "None")}</Field>
            </div>
            <h3>Employment terms</h3>
            <div className="ae-g2">
              <Field e={err} k="probationDays" label="Probation policy" hint={probEnd ? `Probation ends ${fD(probEnd)}` : undefined}>
                <select className="inp" id="ae-probationDays" value={a.probationDays} onChange={(e) => set("probationDays", Number(e.target.value))}>{PROBATION.map(([d, l]) => <option key={d} value={d}>{l}</option>)}</select></Field>
              <Field e={err} k="noticeDays" label="Notice period (days)" hint="From the exit settings for this worker type">
                <input className="inp" type="number" min={0} max={180} id="ae-noticeDays" value={a.noticeDays} onChange={(e) => set("noticeDays", Math.max(0, Math.min(180, Number(e.target.value) || 0)))} /></Field>
            </div>
            {status ? <div className="cur">They will be added as <b>{status}</b>{a.dateOfJoining >= lk.today ? <>, and onboarding tasks are assigned to them, their manager and HR.</> : "."}</div> : null}
          </section>
        ) : null}

        {step === 2 ? (
          <section>
            <h3>Attendance and leave</h3>
            <div className="ae-g2">
              <Field e={err} k="leavePlanId" label="Leave plan" hint="Which leave types and quotas apply">{sel("leavePlanId", lk.leavePlans, "Default plan")}</Field>
              <Field e={err} k="timePolicyId" label="Time tracking policy" hint="How attendance is captured">{sel("timePolicyId", lk.timePolicies, "Default policy")}</Field>
              <Field e={err} k="holiday" label="Holiday calendar"><select className="inp" id="ae-holiday" disabled><option>Company holiday list</option></select></Field>
              <Field e={err} k="weeklyOff" label="Weekly off"><select className="inp" id="ae-weeklyOff" disabled><option>As per company settings</option></select></Field>
              <Field e={err} k="biometricId" label="Attendance number" hint="Their user ID on the COSEC biometric device"><input className="inp" id="ae-biometricId" value={a.biometricId} onChange={(e) => set("biometricId", e.target.value)} placeholder="e.g. 1058" /></Field>
            </div>
            <h3>HRMS access</h3>
            <div className="ae-g2">
              <Field e={err} k="role" label="Access level"><select className="inp" id="ae-role" value={a.role} onChange={(e) => set("role", e.target.value as NewEmployee["role"])}><option value="employee">Employee</option><option value="hr">HR</option><option value="admin">Admin</option></select></Field>
            </div>
          </section>
        ) : null}

        {step === 3 ? (
          <section>
            <h3>Compensation</h3>
            {toggle("payrollEnabled", "Enable payroll for this employee", "Records their salary. Visible to HR only.")}
            {a.payrollEnabled ? (
              <>
                <div className="ae-g2">
                  <Field e={err} k="payGroup" label="Pay group"><select className="inp" id="ae-payGroup" disabled><option>{a.workCountry} · Monthly</option></select></Field>
                  <Field e={err} k="ctc" label="Annual salary (CTC)" req hint={monthly ? `About ${inr(monthly)} a month` : undefined}>
                    <input className="inp" type="number" min={0} step={1000} id="ae-ctc" value={a.ctc ?? ""} onChange={(e) => set("ctc", e.target.value ? Number(e.target.value) : null)} placeholder="e.g. 1200000" /></Field>
                  <Field e={err} k="ctcEffective" label="Salary effective from" hint="Leave empty to use the joining date"><input className="inp" type="date" id="ae-ctcEffective" value={a.ctcEffective} onChange={(e) => set("ctcEffective", e.target.value)} /></Field>
                  <Field e={err} k="taxRegime" label="Tax regime"><select className="inp" id="ae-taxRegime" value={a.taxRegime} onChange={(e) => set("taxRegime", e.target.value as NewEmployee["taxRegime"])}><option value="new">New regime</option><option value="old">Old regime</option></select></Field>
                </div>
                {toggle("bonusInCtc", "Bonus is included in the annual salary")}
                {toggle("pfEligible", "Eligible for Provident Fund (PF)")}
              </>
            ) : <div className="cur">Payroll is off. You can add salary details on their profile later.</div>}
            <h3>Review</h3>
            <dl className="dl ae-review">
              <dt>Name</dt><dd>{a.displayName} · {a.code}</dd>
              <dt>Job</dt><dd>{a.designation} · {lk.departments.find((d) => d.id === a.departmentId)?.name} · {lk.locations.find((l) => l.id === a.locationId)?.name}</dd>
              <dt>Reports to</dt><dd>{lk.managers.find((m) => m.id === a.managerId)?.name ?? "—"}</dd>
              <dt>Joining</dt><dd>{a.dateOfJoining ? fD(a.dateOfJoining) : "—"} · {status}</dd>
              <dt>Sign-in</dt><dd>{a.email || <span className="pill warn">No work email yet</span>}</dd>
            </dl>
            <p className="muted small">After you finish, set a password on their profile so they can sign in (there&apos;s no invitation email yet).</p>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function Field({ e, k, label, req, children, hint }: { e: Record<string, string>; k: string; label: string; req?: boolean; children: React.ReactNode; hint?: string }) {
  return (
    <div className={e[k] ? "ae-f bad" : "ae-f"}>
      <label htmlFor={`ae-${k}`}>{label}{req ? <span className="req">*</span> : null}</label>
      {children}
      {e[k] ? <small className="ae-err">{e[k]}</small> : hint ? <small className="muted">{hint}</small> : null}
    </div>
  );
}
