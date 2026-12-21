import Link from "next/link";
import { inArray } from "drizzle-orm";
import { t } from "@/db";
import { listExits, tasksFor } from "@/lib/exits";
import { EXIT_STATUS } from "@/lib/exit-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { PersonLink } from "@/components/ui";
import { QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { RemindBar } from "@/components/exits/exit-ui";
import { exitAdmin, filterOptions, Initiate } from "../shared";

export const metadata = { title: "Exits · Exit process" };

const STAGES = [["under_review", "Under review"], ["in_progress", "Exits in progress"], ["exited", "Exited employees"]] as const;
type SP = { st?: string; q?: string; dept?: string; loc?: string; type?: string };

export default async function ExitProcess({ searchParams }: { searchParams: Promise<SP> }) {
  await exitAdmin();
  const sp = await searchParams;
  const st = STAGES.find(([k]) => k === sp.st)?.[0] ?? "under_review";
  const [all, opts] = await Promise.all([listExits(inArray(t.exits.status, ["under_review", "in_progress", "exited"])), filterOptions()]);
  const q = (sp.q ?? "").toLowerCase();
  const pass = (x: (typeof all)[number]) => (!sp.dept || String(x.deptId) === sp.dept) && (!sp.loc || String(x.locId) === sp.loc) && (!sp.type || x.x.type === sp.type) && (!q || `${x.name} ${x.code}`.toLowerCase().includes(q));
  const rows = all.filter((x) => x.x.status === st && pass(x));
  const tasks = st === "under_review" ? [] : await tasksFor(rows.map((x) => x.x.id));
  const today = todayIST();
  const qs = (o: Partial<SP>) => `/org/exits/process?${new URLSearchParams(Object.entries({ ...sp, ...o }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <>
      <div className="ta-head"><h2>Exit process</h2><div className="ta-head-r"><Initiate /></div></div>
      <div className="ib-tabs">{STAGES.map(([k, l]) => <Link key={k} href={qs({ st: k })} className={st === k ? "on" : ""}>{l} <span className="ib-n">{all.filter((x) => x.x.status === k && pass(x)).length}</span></Link>)}</div>
      <div className="ta-filters" style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <QuerySelect name="type" label="Exit type" options={[{ value: "resignation", label: "Resignation" }, { value: "termination", label: "Termination" }]} allLabel="All exit types" />
        <QuerySelect name="dept" label="Department" options={opts.depts} allLabel="All departments" />
        <QuerySelect name="loc" label="Location" options={opts.locs} allLabel="All locations" />
        <QuerySearch placeholder="Search employee" />
      </div>
      <section className="card">
        {st !== "exited" ? <RemindBar count={rows.length} /> : null}
        <div className="scroll-x">
          <table className="grid">
            <thead><tr>{st !== "exited" ? <th aria-label="Select" /> : null}<th>Employee</th><th>Exit type</th><th>Notice date</th><th>Reason</th><th>Last working day</th>
              {st === "under_review" ? <><th>Preferred last day</th><th>Review status</th></> : <><th>Tasks</th><th>Full &amp; final</th></>}<th>Actions</th></tr></thead>
            <tbody>
              {rows.map(({ x, name, title, by, dept }) => {
                const tk = tasks.filter((k) => k.task.exitId === x.id);
                const late = tk.filter((k) => k.task.status !== "done" && k.task.dueDate < today).length;
                const cur = x.reviewers.find((r) => r.status === "pending");
                return (
                  <tr key={x.id}>
                    {st !== "exited" ? <td><input type="checkbox" name="exitSel" value={x.id} aria-label={`Select ${name}`} /></td> : null}
                    <td><PersonLink id={x.employeeId} name={name} sub={[title, dept].filter(Boolean).join(" · ")} /></td>
                    <td>{x.type === "resignation" ? "Resignation" : "Termination"}<div className="muted small">by {x.requestedById === x.employeeId ? "Employee" : by ?? "HR"}</div></td>
                    <td>{fD(x.noticeDate)}</td>
                    <td style={{ whiteSpace: "normal", maxWidth: 220 }}>{x.reason}{x.comment ? <div className="muted small">“{x.comment.slice(0, 90)}{x.comment.length > 90 ? "…" : ""}”</div> : null}</td>
                    <td>{fD(x.lastWorkingDay)}<div className="muted small">Policy {fD(x.policyLwd)}</div></td>
                    {st === "under_review" ? <>
                      <td>{x.preferredLwd ? fD(x.preferredLwd) : <span className="faint">—</span>}</td>
                      <td>{cur ? <span className="pill Pending">Waiting for {cur.who === "manager" ? "manager" : "HR"}</span> : <span className={`pill ${EXIT_STATUS[x.status][1]}`}>{EXIT_STATUS[x.status][0]}</span>}</td>
                      <td><Link className="btn pri sm" href={`/org/exits/${x.id}`}>Complete review</Link></td>
                    </> : <>
                      <td>{tk.filter((k) => k.task.status === "done").length}/{tk.length}{late ? <div className="neg small">{late} overdue</div> : null}</td>
                      <td>{x.fnfStatus === "settled" ? <span className="pill Approved">Settled</span> : <span className="pill Pending">Pending</span>}</td>
                      <td><Link className="btn out sm" href={`/org/exits/${x.id}`}>{st === "in_progress" ? "Process & settle" : "View exit details"}</Link></td>
                    </>}
                  </tr>
                );
              })}
              {!rows.length ? <tr><td colSpan={9} className="empty">Nothing here.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
