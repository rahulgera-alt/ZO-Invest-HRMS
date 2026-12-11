import { redirect } from "next/navigation";
import Link from "next/link";
import { requireViewer } from "@/lib/auth/current";
import { directReports, type PersonPrivate } from "@/lib/people";
import { resolveTarget } from "@/lib/target";
import { Avatar } from "@/components/ui";
import { StatTile } from "@/components/time/dash-ui";
import { daysFor, todayBuckets, type Person } from "@/lib/time-dash";
import { daysInMonth, DOW, dowOf, monthLabel, todayIST, ymd } from "@/lib/dates";
import type { DayRow } from "@/lib/attendance";

export const metadata = { title: "My team" };

/** Keka "My Team → Summary": who's on leave / not in yet, today's tiles, a month calendar per person, and team cards. */
export default async function TeamPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  // Honour "View as": a previewed manager sees their own team.
  const { emp: lead } = await resolveTarget(v);
  const team = (await directReports(v, lead.id)) as PersonPrivate[];
  if (!team.length && lead.id === v.id && !v.isManager) redirect("/");

  const today = todayIST();
  const m = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : today.slice(0, 7);
  const [y, mo] = m.split("-").map(Number);
  const dim = daysInMonth(y, mo);
  const prev = mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`;
  const next = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;

  const ps: Person[] = team.map((p) => ({ id: p.id, name: p.name, code: p.code, dept: p.department ?? "—", loc: p.location ?? "—" }));
  const calPeople: Person[] = [{ id: lead.id, name: lead.displayName, code: lead.code, dept: "", loc: "" }, ...ps];
  const [todayDays, monthDays] = await Promise.all([daysFor(ps, today, today), daysFor(calPeople, ymd(y, mo, 1), ymd(y, mo, dim))]);
  const b = todayBuckets(ps, todayDays, today);
  const todayOf = (id: number) => todayDays.get(id)?.[0];
  const onLeave = team.filter((p) => todayOf(p.id)?.kind === "leave");
  const notIn = team.filter((p) => b.notIn.includes(p.name));

  return (
    <div className="tm">
      <div className="tm-top">
        <section className="card tm-box">
          <h3>Who is on leave today</h3>
          {onLeave.length ? <div className="tm-faces">{onLeave.map((p) => <Face key={p.id} id={p.id} name={p.name} />)}</div>
            : <div className="tm-none">No employee is on leave today.</div>}
        </section>
        <section className="card tm-box">
          <h3>Not in yet today</h3>
          {notIn.length ? <div className="tm-faces">{notIn.map((p) => <Face key={p.id} id={p.id} name={p.name} />)}</div>
            : <div className="tm-none ok">Everyone is in.</div>}
        </section>
      </div>

      <div className="ta-tiles">
        <StatTile label="Employees On Time today" value={b.onTime.length} color="#4fc3c9" names={b.onTime} />
        <StatTile label="Late Arrivals today" value={b.late.length} color="#c64fa8" names={b.late} />
        <StatTile label="Work from Home / On Duty today" value={b.wfh.length + b.onDuty.length} color="#b5b200" names={[...b.wfh, ...b.onDuty]} />
        <StatTile label="Remote Clock-ins today" value={b.remote.length} color="#f0b429" names={b.remote} />
      </div>

      <div className="ta-head"><h2>Team calendar</h2></div>
      <section className="card tc">
        <div className="tc-scroll">
          <table className="tc-t">
            <thead>
              <tr>
                <th className="tc-nav">
                  <Link href={`/team?m=${prev}`} className="tc-btn" aria-label="Previous month">‹</Link>
                  <span>{monthLabel(m)}</span>
                  <Link href={`/team?m=${next}`} className="tc-btn" aria-label="Next month">›</Link>
                </th>
                {Array.from({ length: dim }, (_, i) => {
                  const d = ymd(y, mo, i + 1);
                  return <th key={d} className={d === today ? "today" : ""}>{DOW[dowOf(d)].slice(0, 2)}</th>;
                })}
              </tr>
            </thead>
            <tbody>
              {calPeople.map((p) => {
                const rows = new Map((monthDays.get(p.id) ?? []).map((r) => [r.date, r]));
                return (
                  <tr key={p.id}>
                    <td className="tc-who"><Avatar name={p.name} size="sm" /><Link href={`/people/${p.id}`}>{p.name}</Link></td>
                    {Array.from({ length: dim }, (_, i) => {
                      const d = ymd(y, mo, i + 1);
                      const r = rows.get(d);
                      const c = dayClass(r);
                      return <td key={d}><span className={`tc-d ${c} ${d === today ? "today" : ""}`} title={r ? `${d}: ${LABEL[c] ?? "Working day"}${r.holiday ? ` (${r.holiday})` : ""}` : d}>{i + 1}</span></td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="tc-legend">{Object.entries(LABEL).map(([k, l]) => <span key={k}><i className={`tc-dot ${k}`} />{l}</span>)}</div>
      </section>

      <div className="ta-head"><h2>Team members ({team.length})</h2></div>
      <div className="tm-cards">
        {team.map((p) => {
          const r = todayOf(p.id);
          const st = statusOf(r);
          return (
            <section key={p.id} className="card tm-card">
              <Avatar name={p.name} size="xl" />
              <div className="tm-info">
                <div className="tm-name"><Link href={`/people/${p.id}`}>{p.name}</Link><span className={`tm-st ${st.c}`}>{st.l}</span></div>
                <div className="tm-title">{p.designation || "No job title yet"}</div>
                <dl>
                  <dt>Location</dt><dd>{p.location ?? "—"}</dd>
                  <dt>Department</dt><dd>{p.department ?? "—"}</dd>
                  <dt>Email</dt><dd>{p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : "—"}</dd>
                  <dt>Mobile</dt><dd>{p.phone ?? "—"}</dd>
                </dl>
                <Link href={`/me/attendance?emp=${p.id}`} className="tm-att">View attendance →</Link>
              </div>
            </section>
          );
        })}
      </div>
      {!team.length ? <div className="card empty">No direct reports. <Link href="/org">Open the directory</Link></div> : null}
    </div>
  );
}

const LABEL: Record<string, string> = {
  wfh: "Work from home", od: "On duty", paid: "Paid leave", unpaid: "Unpaid leave", absent: "Leave due to no attendance", woff: "Weekly off", hol: "Holiday",
};

function dayClass(r?: DayRow) {
  if (!r) return "";
  if (r.kind === "wfh") return "wfh";
  if (r.kind === "on_duty") return "od";
  if (r.kind === "leave") return /^(UL|LOP|LWP)$/i.test(r.leave?.code ?? "") ? "unpaid" : "paid";
  if (r.kind === "absent") return "absent";
  if (r.kind === "woff") return "woff";
  if (r.kind === "holiday") return "hol";
  return "";
}

function statusOf(r?: DayRow) {
  if (!r) return { l: "Not in yet", c: "out" };
  if (r.kind === "leave") return { l: "On leave", c: "leave" };
  if (r.kind === "wfh") return { l: "WFH", c: "in" };
  if (r.kind === "on_duty") return { l: "On duty", c: "in" };
  if (r.kind === "woff" || r.kind === "holiday") return { l: r.kind === "woff" ? "Weekly off" : "Holiday", c: "off" };
  if (r.firstIn) return { l: "In", c: "in" };
  return { l: "Not in yet", c: "out" };
}

function Face({ id, name }: { id: number; name: string }) {
  return <Link href={`/people/${id}`} className="tm-face" title={name}><Avatar name={name} size="lg" /><small>{name.split(" ")[0]}</small></Link>;
}
