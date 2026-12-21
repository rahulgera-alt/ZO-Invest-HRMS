import Link from "next/link";
import { inArray } from "drizzle-orm";
import { t } from "@/db";
import { listExits, tasksFor } from "@/lib/exits";
import { OWNER, TASK_STATUS } from "@/lib/exit-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { PersonLink } from "@/components/ui";
import { QuerySelect } from "@/components/time/dash-filters";
import { TaskStatus } from "@/components/exits/exit-ui";
import { exitAdmin } from "../shared";

export const metadata = { title: "Exits · Task tracking" };

export default async function TaskTracking({ searchParams }: { searchParams: Promise<{ status?: string; owner?: string; overdue?: string; who?: string }> }) {
  await exitAdmin();
  const sp = await searchParams;
  const exits = await listExits(inArray(t.exits.status, ["in_progress", "exited"]));
  const byId = new Map(exits.map((x) => [x.x.id, x]));
  const today = todayIST();
  const all = await tasksFor(exits.map((x) => x.x.id));
  const rows = all.filter(({ task, assignee }) => (!sp.status || task.status === sp.status) && (!sp.owner || task.owner === sp.owner)
    && (!sp.overdue || (task.status !== "done" && task.dueDate < today)) && (!sp.who || (assignee ?? "HR team") === sp.who));
  return (
    <>
      <div className="ta-head"><h2>Task tracking</h2>
        <div className="ta-head-r">
          <QuerySelect name="status" label="Status" options={Object.entries(TASK_STATUS).map(([value, label]) => ({ value, label }))} allLabel="All statuses" />
          <QuerySelect name="owner" label="Owner" options={Object.entries(OWNER).map(([value, label]) => ({ value, label }))} allLabel="All owners" />
          <QuerySelect name="overdue" label="Overdue" options={[{ value: "1", label: "Overdue only" }]} allLabel="Any due date" />
        </div></div>
      {sp.who ? <p className="muted">Assigned to <b>{sp.who}</b> · <Link href="/org/exits/tasks">Clear</Link></p> : null}
      <section className="card scroll-x">
        <table className="grid"><thead><tr><th>Task</th><th>Employee</th><th>Owner</th><th>Assignee</th><th>Due</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {rows.map(({ task, assignee }) => {
              const ex = byId.get(task.exitId)!;
              const late = task.status !== "done" && task.dueDate < today;
              return (
                <tr key={task.id}>
                  <td style={{ whiteSpace: "normal", maxWidth: 280 }}><b style={{ fontWeight: 500 }}>{task.title}</b>{task.note ? <div className="muted small">{task.note}</div> : null}</td>
                  <td><PersonLink id={ex.x.employeeId} name={ex.name} sub={`Last day ${fD(ex.x.lastWorkingDay)}`} /></td>
                  <td>{OWNER[task.owner]}</td><td>{assignee ?? "HR team"}</td>
                  <td className={late ? "neg" : ""}>{fD(task.dueDate)}{late ? " · overdue" : ""}</td>
                  <td><span className={`pill ${task.status === "done" ? "Approved" : task.status === "in_progress" ? "pri" : "Pending"}`}>{TASK_STATUS[task.status]}</span></td>
                  <td><TaskStatus id={task.id} status={task.status} compact /></td>
                </tr>
              );
            })}
            {!rows.length ? <tr><td colSpan={7} className="empty">No tasks match.</td></tr> : null}
          </tbody></table>
      </section>
    </>
  );
}
