import Link from "next/link";
import { asc, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { allPolicies } from "@/lib/time-policy";
import { describeWork } from "@/lib/policy-config";
import { plural } from "@/lib/fmt";
import { AddPolicy } from "@/components/time/policy-editor";
import { PolicyList, PolicyTools } from "@/components/time/policy-ui";

export const metadata = { title: "Time Tracking Policy" };

const Row = ({ on, label, lines = [] }: { on: boolean; label: string; lines?: string[] }) => (
  <div className="tp-row">
    <i className={`tp-mk ${on ? "y" : "n"}`} aria-hidden>{on ? "✓" : "✕"}</i>
    <div>{label}{on && lines.length ? <ul>{lines.map((l) => <li key={l}>{l}</li>)}</ul> : null}</div>
    <span className={on ? "y" : "n"}>{on ? "Allowed" : "Not Allowed"}</span>
  </div>
);

/** Keka "Time Tracking Policy": the list of policies and what the chosen one allows. */
export default async function TrackingPolicies({ searchParams }: { searchParams: Promise<{ p?: string; tab?: string }> }) {
  await requirePeopleAdmin();
  const sp = await searchParams;
  const db = await getDb();
  const [all, staff] = await Promise.all([
    allPolicies(),
    db.select({ id: t.employees.id, name: t.employees.displayName, code: t.employees.code, title: t.employees.designation, pid: t.employees.timePolicyId })
      .from(t.employees).where(ne(t.employees.status, "exited")).orderBy(asc(t.employees.displayName)),
  ]);
  const def = all.find((p) => p.isDefault);
  const on = (id: number) => staff.filter((e) => (e.pid ?? def?.id) === id);
  const cur = all.find((p) => p.id === Number(sp.p)) ?? def ?? all[0];
  const tab = sp.tab === "employees" ? "employees" : "summary";
  const people = cur ? on(cur.id) : [];
  const c = cur?.config;
  return (
    <>
      <div className="ta-head"><div><h2>Time Tracking Policy</h2><p className="muted tp-subt">Here you can manage the way you capture attendance of your employees</p></div><AddPolicy /></div>
      {!cur || !c ? <div className="card empty">No policies yet. Add one to start.</div> : (
        <div className="tp">
          <PolicyList current={cur.id} items={all.map((p) => ({ id: p.id, name: p.name, count: on(p.id).length, isDefault: p.isDefault }))} />
          <section className="card tp-main">
            <div className="tp-hd">
              <div><h3>{cur.name}{cur.isDefault ? <em>DEFAULT</em> : null}</h3><p className="muted">{cur.description || "No description"}</p></div>
              <PolicyTools key={cur.id} policy={cur} isDefault={cur.isDefault} count={people.length} />
            </div>
            <div className="ta-sub tp-tabs">
              <Link href={`/time/tracking?p=${cur.id}`} className={tab === "summary" ? "on" : ""}>Summary</Link>
              <Link href={`/time/tracking?p=${cur.id}&tab=employees`} className={tab === "employees" ? "on" : ""}>Employees ({people.length})</Link>
            </div>
            {tab === "employees" ? (
              people.length ? (
                <table className="grid ta-table"><thead><tr><th>Employee</th><th>Employee number</th></tr></thead>
                  <tbody>{people.map((e) => <tr key={e.id}><td><Link href={`/people/${e.id}`}>{e.name}</Link><small>{e.title}</small></td><td>{e.code}</td></tr>)}</tbody></table>
              ) : <div className="empty">Nobody is on this policy yet. <Link className="link" href="/time/tracking/allocation">Allocate employees</Link></div>
            ) : (
              <div className="tp-sum">
                <h4>Capture mode</h4>
                <Row on={c.biometric} label="Bio-metric device" lines={c.forgotCard ? ["Web clock-in allowed if the access card is forgotten"] : []} />
                <Row on={c.web} label="Web clock-in" />
                <Row on={c.remote.allowed} label="Remote clock-in (Captures Location)" lines={[
                  c.remote.comment ? "Comment required" : "", c.remote.approval ? "First remote clock-in of the day needs approval" : "",
                  c.remote.geo.on ? `Only within ${c.remote.geo.radius} m of ${c.remote.geo.lat}, ${c.remote.geo.lng}` : ""].filter(Boolean)} />
                <h4>Work from home</h4>
                <Row on={c.wfh.allowed} label="Work from home" lines={describeWork(c.wfh, "work from home")} />
                <h4>On duty</h4>
                <Row on={c.od.allowed} label="On duty" lines={describeWork(c.od, "on duty")} />
                <h4>Regularization</h4>
                <Row on={c.reg.allowed} label="Attendance regularization" lines={[`Up to ${plural(c.reg.daysBack, "day")} back`, c.reg.max.on ? `At most ${plural(c.reg.max.n, "request")} a ${c.reg.max.per}` : ""].filter(Boolean)} />
                <h4>Partial work day</h4>
                <Row on={c.partial.late} label="Late arrival" />
                <Row on={c.partial.early} label="Early leaving" />
                <Row on={c.partial.mid} label="Intervening time-off" />
                {c.partial.limit.on ? <p className="muted tp-lim">Limit: {c.partial.limit.n} {c.partial.limit.by === "minutes" ? "minutes in total" : "requests"} a {c.partial.limit.per}.</p> : null}
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
