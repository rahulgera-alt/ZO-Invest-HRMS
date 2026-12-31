import Link from "next/link";
import { empMap, getCoreState, getLifecycleState } from "@/lib/api-store";
import { OWNER, TASK_STATUS } from "@/lib/exit-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { QuerySelect } from "@/components/time/dash-filters";
import { OnbTaskStatus } from "@/components/onboarding/onb-ui";

export const metadata = { title: "Onboarding · Tasks" };

export default async function OnbTasks({ searchParams }: { searchParams: Promise<{ status?: string; owner?: string; overdue?: string }> }) {
  const sp = await searchParams;
  const [lc, core] = await Promise.all([getLifecycleState(), getCoreState()]);
  const em = empMap(core.employees);
  const rows = [...lc.onboardingTasks]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((task) => ({
      task,
      name: em.get(task.employeeId)?.displayName ?? "Former employee",
      assignee: task.assigneeId ? em.get(task.assigneeId)?.displayName ?? null : null,
    }));
  const today = todayIST();
  const st = sp.status ?? "open";
  const list = rows.filter(({ task }) => (st === "open" ? task.status !== "done" : st === "all" || task.status === st) && (!sp.owner || task.owner === sp.owner) && (!sp.overdue || (task.status !== "done" && task.dueDate < today)));
  return (
    <>
      <div className="ta-head"><h2>Onboarding tasks</h2>
        <div className="ta-head-r">
          <QuerySelect name="status" label="Status" options={[{ value: "all", label: "All" }, ...Object.entries(TASK_STATUS).map(([value, label]) => ({ value, label }))]} allLabel="Open tasks" />
          <QuerySelect name="owner" label="Owner" options={Object.entries(OWNER).map(([value, label]) => ({ value, label: value === "employee" ? "New joiner" : label }))} allLabel="All owners" />
          <QuerySelect name="overdue" label="Overdue" options={[{ value: "1", label: "Overdue only" }]} allLabel="Any due date" />
        </div></div>
      <section className="card scroll-x">
        <table className="grid"><thead><tr><th>Task</th><th>New joiner</th><th>Owner</th><th>Due</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{list.map(({ task, name, assignee }) => {
            const late = task.status !== "done" && task.dueDate < today;
            return (
              <tr key={task.id}>
                <td style={{ whiteSpace: "normal", maxWidth: 300 }}><b style={{ fontWeight: 500 }}>{task.title}</b>{task.kind === "document" ? <span className="ib-chip" style={{ marginLeft: 6 }}>Document</span> : null}</td>
                <td><Link href={`/org/onboarding/joiners/${task.employeeId}`}>{name}</Link></td>
                <td>{task.owner === "employee" ? "New joiner" : OWNER[task.owner]}<div className="muted small">{assignee ?? "HR team"}</div></td>
                <td className={late ? "neg" : ""}>{fD(task.dueDate)}{late ? " · overdue" : ""}</td>
                <td><span className={`pill ${task.status === "done" ? "Approved" : task.status === "in_progress" ? "pri" : "Pending"}`}>{TASK_STATUS[task.status]}</span></td>
                <td><OnbTaskStatus id={task.id} status={task.status} kind={task.kind} hasFile={!!task.fileId} /></td>
              </tr>
            );
          })}{!list.length ? <tr><td colSpan={6} className="empty">No tasks match.</td></tr> : null}</tbody></table>
      </section>
    </>
  );
}
