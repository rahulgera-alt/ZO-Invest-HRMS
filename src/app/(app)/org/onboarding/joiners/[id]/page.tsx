import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { onboardingTasksFor, startOnboarding } from "@/lib/onboarding";
import { activityFor } from "@/lib/notify";
import { requirePeopleAdmin } from "@/lib/auth/current";
import { OWNER, TASK_STATUS } from "@/lib/exit-rules";
import { TASK_WHEN } from "@/lib/onboarding-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { Avatar, StatusTag } from "@/components/ui";
import { OnbTaskStatus } from "@/components/onboarding/onb-ui";

export const metadata = { title: "New joiner" };
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default async function Joiner({ params }: { params: Promise<{ id: string }> }) {
  const v = await requirePeopleAdmin();
  const id = Number((await params).id);
  const db = await getDb();
  const [e] = Number.isInteger(id) ? await db.select().from(t.employees).where(eq(t.employees.id, id)) : [];
  if (!e) notFound();
  let tasks = await onboardingTasksFor([e.id]);
  if (!tasks.length && e.status === "onboarding") { await startOnboarding(e.id, { id: v.id, name: v.name }); tasks = await onboardingTasksFor([e.id]); }
  const log = await activityFor([`onboarding:${e.id}`]);
  const today = todayIST();
  const [cand] = await db.select({ id: t.candidates.id }).from(t.candidates).where(eq(t.candidates.employeeId, e.id));
  return (
    <>
      <div className="ta-head">
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Link href="/org/onboarding/joiners" className="iconbtn" aria-label="Back to new joiners">←</Link>
          <Avatar name={e.displayName} />
          <div><h2>{e.displayName} <StatusTag status={e.status} /></h2><div className="muted small">{[e.code, e.designation, e.dateOfJoining ? `joins ${fD(e.dateOfJoining)}` : null].filter(Boolean).join(" · ")}</div></div>
        </div>
        <div className="ta-head-r">{cand ? <Link className="btn out" href={`/org/onboarding/candidates/${cand.id}`}>Preboarding record</Link> : null}<Link className="btn out" href={`/people/${e.id}`}>Profile</Link></div>
      </div>
      <div className="cols g2">
        <section className="card" style={{ gridColumn: "1/-1" }}>
          <div className="card-h"><h3>Onboarding tasks</h3><span className="count">{tasks.filter((x) => x.task.status === "done").length}/{tasks.length}</span></div>
          <div className="scroll-x"><table className="grid">
            <thead><tr><th>Task</th><th>When</th><th>Owner</th><th>Due</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>{tasks.map(({ task, assignee }) => {
              const late = task.status !== "done" && task.dueDate < today;
              return (
                <tr key={task.id}>
                  <td style={{ whiteSpace: "normal", maxWidth: 320 }}><b style={{ fontWeight: 500 }}>{task.title}</b>{task.kind === "document" ? <span className="ib-chip" style={{ marginLeft: 6 }}>Document</span> : null}{task.description ? <div className="muted small">{task.description}</div> : null}{task.fileId ? <div className="small"><a href={`/api/files/${task.fileId}`} target="_blank" rel="noopener noreferrer">Uploaded file</a></div> : null}</td>
                  <td>{task.dueDate < (e.dateOfJoining ?? "") ? TASK_WHEN.before_joining : task.dueDate === e.dateOfJoining ? TASK_WHEN.joining_day : TASK_WHEN.after_joining}</td>
                  <td>{task.owner === "employee" ? "New joiner" : OWNER[task.owner]}<div className="muted small">{assignee ?? "HR team"}</div></td>
                  <td className={late ? "neg" : ""}>{fD(task.dueDate)}{late ? " · overdue" : ""}</td>
                  <td><span className={`pill ${task.status === "done" ? "Approved" : task.status === "in_progress" ? "pri" : "Pending"}`}>{TASK_STATUS[task.status]}</span></td>
                  <td><OnbTaskStatus id={task.id} status={task.status} kind={task.kind} hasFile={!!task.fileId} /></td>
                </tr>
              );
            })}{!tasks.length ? <tr><td colSpan={6} className="empty">No onboarding tasks.</td></tr> : null}</tbody></table></div>
        </section>
        <section className="card">
          <div className="card-h"><h3>Activity</h3></div>
          <div className="card-b ib-log" style={{ border: 0, margin: 0 }}>{log.length ? <ol>{log.map((x) => <li key={x.id}><b>{x.actorLabel}</b> · {x.action}<time>{ist(x.at)}</time>{x.note ? <p>{x.note}</p> : null}</li>)}</ol> : <p className="muted">No activity yet.</p>}</div>
        </section>
      </div>
    </>
  );
}
