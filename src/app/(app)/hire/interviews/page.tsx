import Link from "next/link";
import { empMap, getCoreState, getLifecycleState } from "@/lib/api-store";
import { requireViewer } from "@/lib/auth/current";
import { isHireAdmin, msNow } from "@/lib/hire";
import { MODE, RECO } from "@/lib/hire-rules";
import { todayIST } from "@/lib/dates";
import { fD, MON } from "@/lib/fmt";
import { Head, HireEmpty } from "@/components/hire/parts";

export const metadata = { title: "Hire · Interviews" };
const DAY = 86400000;
const iso = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const time = (d: Date) => d.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

export default async function Interviews({ searchParams }: { searchParams: Promise<{ view?: string; d?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const admin = isHireAdmin(v);
  const now = msNow();
  const [lc, core] = await Promise.all([getLifecycleState(), getCoreState()]);
  const em = empMap(core.employees);
  const am = new Map(lc.applications.map((a) => [a.id, a]));
  const jm = new Map(lc.jobs.map((j) => [j.id, j]));
  const rows = lc.interviews
    .map((iv) => {
      const a = am.get(iv.applicationId);
      const j = a ? jm.get(a.jobId) : undefined;
      return a && j ? { iv, a, j } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((p, q) => p.iv.startsAt.getTime() - q.iv.startsAt.getTime());
  const cards = lc.scorecards
    .filter((s) => s.submittedAt.getTime() >= now - 7 * DAY)
    .map((s) => {
      const a = am.get(s.applicationId);
      const j = a ? jm.get(a.jobId) : undefined;
      return a && j ? { s, who: em.get(s.interviewerId)?.displayName ?? "Interviewer", a, j: j.title } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
    .sort((p, q) => q.s.submittedAt.getTime() - p.s.submittedAt.getTime());
  const given = new Set(lc.scorecards.filter((x) => x.interviewerId === v.id).map((x) => x.interviewId));
  type R = (typeof rows)[number];
  const mine = (r: R) => r.iv.interviewerIds.includes(v.id);
  const scope = admin ? rows : rows.filter(mine);
  const ends = (r: R) => r.iv.startsAt.getTime() + r.iv.minutes * 60000;
  const upcoming = rows.filter((r) => mine(r) && r.iv.status === "scheduled" && ends(r) >= now);
  const pending = rows.filter((r) => mine(r) && r.iv.status !== "cancelled" && r.iv.status !== "no_show" && r.iv.startsAt.getTime() < now && r.iv.startsAt.getTime() > now - 30 * DAY && !given.has(r.iv.id));
  const feedback = cards.filter((c) => admin || c.a.ownerId === v.id);
  const table = (list: R[]) => (
    <div className="scroll-x"><table className="grid"><thead><tr><th>When</th><th>Candidate</th><th>Job</th><th>Stage</th><th>Mode</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      {list.map((r) => <tr key={r.iv.id}><td>{fD(iso(r.iv.startsAt))}<div className="muted small">{time(r.iv.startsAt)} · {r.iv.minutes} min</div></td><td>{r.a.firstName} {r.a.lastName}</td><td>{r.j.title}</td><td>{r.iv.stage}</td>
        <td>{MODE[r.iv.mode]}{r.iv.where ? <div className="muted small">{/^https?:\/\//.test(r.iv.where) ? <a href={r.iv.where} target="_blank" rel="noopener noreferrer">Join link</a> : r.iv.where}</div> : null}</td>
        <td>{r.iv.status === "done" ? "Feedback in" : r.iv.status === "cancelled" ? "Cancelled" : r.iv.status === "no_show" ? "No show" : "Scheduled"}</td>
        <td><div className="row-acts"><Link className="btn out sm" href={`/hire/candidates/${r.a.id}${mine(r) ? `?iv=${r.iv.id}` : ""}`}>{mine(r) && r.iv.startsAt.getTime() < now && !given.has(r.iv.id) && r.iv.status !== "cancelled" ? "Give feedback" : "Open"}</Link>{r.iv.status === "scheduled" ? <a className="btn out sm" href={`/api/hire/ics/${r.iv.id}`}>Calendar</a> : null}</div></td></tr>)}
      {!list.length ? <tr><td colSpan={7} className="empty kq-none">No records found</td></tr> : null}
    </tbody></table></div>
  );
  if (sp.view === "previous" || sp.view === "all") {
    const prev = sp.view === "previous";
    return <><Head title={prev ? "Previous interviews" : "All scheduled interviews"}><Link className="hk-link" href="/hire/interviews">Back to interviews</Link></Head><section className="card">{table(prev ? scope.filter((r) => ends(r) < now).reverse().slice(0, 300) : scope.filter((r) => r.iv.status === "scheduled" && ends(r) >= now).slice(0, 300))}</section></>;
  }
  const today = todayIST();
  const day = sp.d && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) && !Number.isNaN(Date.parse(sp.d)) ? sp.d : today;
  const first = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => new Date(first.getTime() + (i - lead) * DAY).toISOString().slice(0, 10));
  const month = (n: number) => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
  const planned = scope.filter((r) => r.iv.status !== "cancelled");
  const busy = new Set(planned.map((r) => iso(r.iv.startsAt)));
  const onDay = planned.filter((r) => iso(r.iv.startsAt) === day);
  return (
    <>
      <Head title="My Upcoming Interviews"><Link className="hk-link" href="/hire/interviews?view=previous">View all previous interviews</Link></Head>
      <section className="card kq-gap">{upcoming.length ? table(upcoming) : <HireEmpty art="cal" title="No upcoming interviews" />}</section>
      <div className="hk-row">
        <div><Head title="New feedbacks (in last 7 days)" /><section className="card">{feedback.length ? <ul className="kq-ul">{feedback.slice(0, 10).map((c) => <li key={c.s.id}><Link className="hk-link" href={`/hire/candidates/${c.a.id}`}>{c.a.firstName} {c.a.lastName}</Link><span className="muted">{c.j} · by {c.who}</span><span className={`pill ${RECO[c.s.recommendation][1]}`}>{RECO[c.s.recommendation][0]}</span></li>)}</ul> : <div className="hk-empty">No New Feedbacks</div>}</section></div>
        <div id="pending"><Head title="My Pending Feedbacks (in last 30 days)" /><section className="card">{pending.length ? <ul className="kq-ul">{pending.map((r) => <li key={r.iv.id}><b>{r.a.firstName} {r.a.lastName}</b><span className="muted">{r.j.title} · {r.iv.stage} · {fD(iso(r.iv.startsAt))}</span><Link className="btn pri sm" href={`/hire/candidates/${r.a.id}?iv=${r.iv.id}`}>Give feedback</Link></li>)}</ul> : <div className="hk-empty">No Pending Feedbacks</div>}</section></div>
      </div>
      <Head title="All planned interviews"><Link className="hk-link" href="/hire/interviews?view=all">View all scheduled interviews</Link></Head>
      <section className="card kq-plan">
        <div className="kq-hours" aria-label={`Interviews on ${fD(day)}`}><h4>{fD(day)}</h4>{Array.from({ length: 24 }, (_, h) => h).filter((h) => (h >= 8 && h <= 20) || onDay.some((r) => Number(r.iv.startsAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit" }).slice(0, 2)) === h)).map((h) => <div key={h}><small>{h % 12 || 12}:00 {h < 12 ? "AM" : "PM"}</small><span>{onDay.filter((r) => Number(r.iv.startsAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit" }).slice(0, 2)) === h).map((r) => <Link key={r.iv.id} href={`/hire/candidates/${r.a.id}`}>{time(r.iv.startsAt)} · {r.a.firstName} {r.a.lastName} · {r.iv.stage}</Link>)}</span></div>)}</div>
        <div className="kq-cal"><div><Link href={`/hire/interviews?d=${month(-1)}`} aria-label="Previous month">‹</Link><b>{MON[Number(day.slice(5, 7)) - 1]} {day.slice(0, 4)}</b><Link href={`/hire/interviews?d=${month(1)}`} aria-label="Next month">›</Link></div>
          <div className="g">{["M", "T", "W", "T", "F", "S", "S"].map((x, i) => <small key={i}>{x}</small>)}{cells.map((c) => <Link key={c} href={`/hire/interviews?d=${c}`} className={`${c === day ? "on" : ""} ${c.slice(0, 7) !== day.slice(0, 7) ? "off" : ""} ${busy.has(c) ? "has" : ""} ${c === today ? "td" : ""}`} aria-label={`${fD(c)}${busy.has(c) ? ", has interviews" : ""}`}>{Number(c.slice(8))}</Link>)}</div></div>
      </section>
    </>
  );
}
