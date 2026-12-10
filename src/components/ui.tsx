import Link from "next/link";

import { initials } from "@/lib/initials";

export { initials };

/** Apps Script avatar: purple gradient circle with initials. */
export function Avatar({ name, size }: { name: string; size?: "sm" | "lg" | "xl" }) {
  return <span className={`avatar ${size ?? ""}`} aria-hidden>{initials(name)}</span>;
}

export function PersonLink({ id, name, sub }: { id: number; name: string; sub?: string | null }) {
  return (
    <Link href={`/people/${id}`} className="person">
      <Avatar name={name} size="sm" />
      <span>
        <b>{name}</b>
        {sub ? <small>{sub}</small> : null}
      </span>
    </Link>
  );
}

const STATUS: Record<string, [string, string]> = {
  active: ["Active", "ok"],
  probation: ["Probation", "warn"],
  onboarding: ["Onboarding", "pri"],
  notice: ["Notice period", "warn"],
  exited: ["Exited", "neutral"],
};
export function StatusTag({ status }: { status: string }) {
  const [label, cls] = STATUS[status] ?? [status, ""];
  return <span className={`pill ${cls}`}>{label}</span>;
}

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short", year: "numeric" }) {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", ...opts });
}

export function fmtDateTime(d: Date | string) {
  return new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** "1 yr 3 mos" style tenure from a joining date. */
export function tenure(doj: string | null) {
  if (!doj) return "—";
  const start = new Date(`${doj}T00:00:00`);
  const now = new Date();
  let months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  if (now.getDate() < start.getDate()) months--;
  if (months < 1) return "Less than a month";
  const y = Math.floor(months / 12), m = months % 12;
  return [y ? `${y} yr${y > 1 ? "s" : ""}` : "", m ? `${m} mo${m > 1 ? "s" : ""}` : ""].filter(Boolean).join(" ");
}

export const EMPLOYMENT_TYPES: Record<string, string> = { full_time: "Full time", intern: "Intern", contract: "Contract", consultant: "Consultant" };
export const ROLES: Record<string, string> = { employee: "Employee", hr: "HR", admin: "Admin" };
