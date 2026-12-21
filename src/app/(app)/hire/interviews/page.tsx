import Link from "next/link";
import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { isHireAdmin, msNow } from "@/lib/hire";
import { MODE } from "@/lib/hire-rules";

export const metadata = { title: "Hire · Interviews" };
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default async function Interviews({ searchParams }: { searchParams: Promise<{ who?: string; when?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const admin = isHireAdmin(v);
  const all = admin && sp.who === "all";
  const past = sp.when === "past";
  const db = await getDb();
  const now = new Date(msNow() - 2 * 3600000);
  const rows = await db.select({ iv: t.interviews, a: t.applications, j: t.jobs }).from(t.interviews)
    .innerJoin(t.applications, eq(t.interviews.applicationId, t.applications.id)).innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id))
    .where(and(past ? lt(t.interviews.startsAt, now) : gte(t.interviews.startsAt, now))).orderBy(past ? desc(t.interviews.startsAt) : asc(t.interviews.startsAt)).limit(300);
  const list = rows.filter((r) => all || r.iv.interviewerIds.includes(v.id));
  const done = new Set((await db.select({ iv: t.scorecards.interviewId, who: t.scorecards.interviewerId }).from(t.scorecards)).map((x) => `${x.iv}:${x.who}`));
  const pending = rows.filter((r) => r.iv.status !== "cancelled" && r.iv.interviewerIds.includes(v.id) && r.iv.startsAt < new Date() && !done.has(`${r.iv.id}:${v.id}`));
  const q = (p: Record<string, string>) => `/hire/interviews?${new URLSearchParams({ ...(sp.who ? { who: sp.who } : {}), ...(sp.when ? { when: sp.when } : {}), ...p })}`;
  return (
    <>
      <div className="ta-head"><h2>{all ? "All interviews" : "My interviews"}</h2>
        <div className="ta-head-r">
          {admin ? <div className="seg"><Link href={q({ who: "" })} className={`btn sm ${!all ? "pri" : "out"}`} style={{ borderRadius: 0 }}>Mine</Link><Link href={q({ who: "all" })} className={`btn sm ${all ? "pri" : "out"}`} style={{ borderRadius: 0 }}>Everyone</Link></div> : null}
          <div className="seg"><Link href={q({ when: "" })} className={`btn sm ${!past ? "pri" : "out"}`} style={{ borderRadius: 0 }}>Upcoming</Link><Link href={q({ when: "past" })} className={`btn sm ${past ? "pri" : "out"}`} style={{ borderRadius: 0 }}>Past</Link></div>
        </div></div>
      {pending.length ? <div className="ex-banner" style={{ marginBottom: 12 }}><span><b>{pending.length}</b> interview{pending.length === 1 ? "" : "s"} waiting for your scorecard.</span><Link className="btn pri sm" href={`/hire/candidates/${pending[0].a.id}?iv=${pending[0].iv.id}`}>Fill the next one</Link></div> : null}
      <section className="card scroll-x"><table className="grid"><thead><tr><th>When (IST)</th><th>Candidate</th><th>Job · round</th><th>Mode</th><th>Status</th><th /></tr></thead><tbody>
        {list.map(({ iv, a, j }) => {
          const mine = iv.interviewerIds.includes(v.id);
          return (
            <tr key={iv.id}><td>{ist(iv.startsAt)}<div className="muted small">{iv.minutes} min</div></td><td><b>{a.firstName} {a.lastName}</b></td><td>{j.title}<div className="muted small">{iv.stage}</div></td>
              <td>{MODE[iv.mode]}{iv.where ? <div className="muted small">{iv.where.startsWith("http") ? <a href={iv.where} target="_blank" rel="noopener noreferrer">Join link</a> : iv.where}</div> : null}</td>
              <td><span className={`pill ${iv.status === "done" ? "ok" : iv.status === "cancelled" ? "bad" : "pri"}`}>{iv.status === "done" ? "Feedback in" : iv.status === "cancelled" ? "Cancelled" : iv.status === "no_show" ? "No show" : "Scheduled"}</span>{mine && iv.status !== "cancelled" && !done.has(`${iv.id}:${v.id}`) && iv.startsAt < new Date() ? <div className="neg small">Your scorecard is due</div> : null}</td>
              <td className="row-acts"><Link className="btn out sm" href={`/hire/candidates/${a.id}${mine ? `?iv=${iv.id}` : ""}`}>Open</Link>{iv.status === "scheduled" ? <a className="btn out sm" href={`/api/hire/ics/${iv.id}`}>Calendar</a> : null}</td></tr>
          );
        })}
        {!list.length ? <tr><td colSpan={6} className="empty">{past ? "No past interviews." : "No upcoming interviews."}</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
