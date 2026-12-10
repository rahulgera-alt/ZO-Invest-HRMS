import Link from "next/link";
import { I } from "@/components/icons";
import { fD, plural } from "@/lib/fmt";

/** Apps Script status pill class (.pill.Pending / .Approved / .Recorded / .Rejected / .Cancelled). */
export const PILL: Record<string, string> = { recorded: "Recorded", approved: "Approved", pending: "Pending", rejected: "Rejected", cancelled: "Cancelled" };

export function StatusPill({ status }: { status: string }) {
  const s = PILL[status] ?? status;
  return <span className={`pill ${s}`}>{s}</span>;
}

/** Apps Script leaveLine(): plane icon, dates (n days), type, status pill. */
export function LeaveLine({ from, to, days, type, status, who, href }: { from: string; to: string; days: number; type: string; status: string; who?: string; href?: string }) {
  const body = (
    <>
      <div style={{ width: 34, height: 34, borderRadius: "50%", border: "1.5px solid var(--pri)", color: "var(--pri)", display: "grid", placeItems: "center", flex: "none" }}><I.plane /></div>
      <div style={{ flex: 1 }}>
        {who ? <div style={{ fontWeight: 600 }}>{who}</div> : null}
        <div>{fD(from)}{to !== from ? ` – ${fD(to)}` : ""} <span className="muted">({plural(days, "day")})</span></div>
        <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{type}</div>
      </div>
      <StatusPill status={status} />
    </>
  );
  return href ? <Link href={href} className="list-item" style={{ color: "inherit", textDecoration: "none" }}>{body}</Link> : <div className="list-item">{body}</div>;
}

/** Wavy lines behind the welcome banner (Apps Script welcomeArt). */
export function WelcomeArt() {
  return (
    <svg className="bgart" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden>
      {Array.from({ length: 14 }, (_, i) => (
        <path key={i} d={`M${i * 95 - 120} 120 C ${i * 95} ${20 + (i % 3) * 18}, ${i * 95 + 120} ${90 - (i % 4) * 15}, ${i * 95 + 260} 0`}
          stroke={`rgba(255,255,255,${0.06 + (i % 4) * 0.03})`} strokeWidth={1 + (i % 3)} fill="none" />
      ))}
    </svg>
  );
}
