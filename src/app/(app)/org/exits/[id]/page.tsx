import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, eq, ne } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { listExits, tasksFor, workingDaysAfter } from "@/lib/exits";
import { activityFor, messagesFor } from "@/lib/notify";
import { templates } from "@/lib/inbox-view";
import { EXIT_STATUS, OWNER, SURVEY, TASK_STATUS } from "@/lib/exit-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { Avatar } from "@/components/ui";
import { AddTaskButton, ExitAdminActions, ExitReviewButton, TaskStatus } from "@/components/exits/exit-ui";

export const metadata = { title: "Exit details" };
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const STAGES = [["under_review", "Under review"], ["in_progress", "Exit in progress"], ["exited", "Exited"]] as const;

export default async function ExitDetail({ params }: { params: Promise<{ id: string }> }) {
  const v = await requireViewer();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [row] = await listExits(eq(t.exits.id, id));
  if (!row) notFound();
  const ro = await isPreviewing(v);
  const admin = v.isPeopleAdmin && !ro;
  const isMgr = row.managerId === v.id;
  if (!v.isPeopleAdmin && !isMgr) notFound();
  const { x } = row;
  const db = await getDb();
  const [tasks, log, msgs, tpl, people, [{ n: reportees }]] = await Promise.all([
    tasksFor([x.id]), activityFor([`exit:${x.id}`]), v.isPeopleAdmin ? messagesFor(`exit:${x.id}`) : Promise.resolve([]), templates(),
    db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees).where(and(ne(t.employees.status, "exited"), ne(t.employees.id, x.employeeId))).orderBy(asc(t.employees.displayName)),
    db.select({ n: t.employees.id }).from(t.employees).where(and(eq(t.employees.managerId, x.employeeId), ne(t.employees.status, "exited"))).then((r) => [{ n: r.length }]),
  ]);
  const today = todayIST();
  const at = STAGES.findIndex(([k]) => k === x.status);
  const [st, cls] = EXIT_STATUS[x.status];
  const open = x.status === "under_review" || x.status === "in_progress";
  const cur = x.reviewers.find((r) => r.status === "pending");
  const myTurn = cur && (cur.assigneeId ? cur.assigneeId === v.id : v.isPeopleAdmin);
  const fnfDue = await workingDaysAfter(x.lastWorkingDay, 2);
  const review = { id: x.id, name: row.name, type: x.type, reason: x.reason, comment: x.comment, noticeDate: x.noticeDate, policyLwd: x.policyLwd, preferredLwd: x.preferredLwd, lastWorkingDay: x.lastWorkingDay, surveyRequired: !!x.surveyRequired };
  const tplRows = tpl.map((r) => ({ id: r.id, title: r.title, owner: r.owner, daysBefore: r.daysBefore }));

  return (
    <>
      <div className="ta-head">
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          {admin ? <Link href={`/org/exits/process?st=${["under_review", "in_progress", "exited"].includes(x.status) ? x.status : "under_review"}`} className="iconbtn" aria-label="Back to exits">←</Link> : null}
          <Avatar name={row.name} />
          <div><h2><Link href={`/people/${x.employeeId}`} style={{ color: "inherit" }}>{row.name}</Link> <span className={`pill ${cls}`} style={{ verticalAlign: 2 }}>{st}</span></h2>
            <div className="muted small">{[row.code, row.title, row.dept, row.loc].filter(Boolean).join(" · ")}</div></div>
        </div>
        <div className="ta-head-r">
          {x.status === "under_review" && !ro && (myTurn || v.isPeopleAdmin) ? <ExitReviewButton x={review} templates={tplRows} admin={v.isPeopleAdmin} final={v.isPeopleAdmin} label="Complete review" /> : null}
        </div>
      </div>
      {at >= 0 ? <div className="ex-stage">{STAGES.map(([k, l], i) => <span key={k} className={i < at ? "done" : i === at ? "cur" : ""}>{l}</span>)}</div> : null}
      {admin ? <div style={{ marginBottom: 16 }}><ExitAdminActions x={{ id: x.id, lastWorkingDay: x.lastWorkingDay, rehire: x.rehire, status: x.status, fnfStatus: x.fnfStatus, fnfSettledOn: x.fnfSettledOn, fnfNote: x.fnfNote }} open={open} people={people} reportees={reportees} /></div> : null}

      <div className="cols g2">
        <section className="card">
          <div className="card-h"><h3>Exit details</h3></div>
          <dl className="dl card-b">
            <dt>Exit type</dt><dd>{x.type === "resignation" ? "Resignation" : "Termination"} · requested by {x.requestedById === x.employeeId ? "the employee" : row.by ?? "HR"}</dd>
            <dt>Reason</dt><dd>{x.reason}{x.comment ? <div className="muted">“{x.comment}”</div> : null}</dd>
            <dt>Notice date</dt><dd>{fD(x.noticeDate)}</dd>
            <dt>Notice period</dt><dd>{x.noticeDays} days · ends {fD(x.policyLwd)}</dd>
            {x.preferredLwd ? <><dt>Preferred last day</dt><dd>{fD(x.preferredLwd)}</dd></> : null}
            <dt>Last working day</dt><dd><b>{fD(x.lastWorkingDay)}</b>{x.lastWorkingDay < x.policyLwd ? <span className="muted"> · {Math.round((Date.parse(x.policyLwd) - Date.parse(x.lastWorkingDay)) / 86400000)} days short of the notice period</span> : null}</dd>
            <dt>Reporting manager</dt><dd>{row.manager ?? "—"}</dd>
            <dt>Review</dt><dd>{x.reviewers.length ? x.reviewers.map((r) => <div key={r.level}>Level {r.level} · {r.who === "manager" ? "Reporting manager" : "HR"}: <b>{r.status === "accepted" ? `Accepted by ${r.by}` : r.status === "pending" ? "Waiting" : r.status === "skipped" ? "Skipped (HR completed the review)" : "Next"}</b>{r.note ? <span className="muted"> · “{r.note}”</span> : null}</div>) : "No review needed"}</dd>
            {x.reviewNote ? <><dt>Review note</dt><dd>{x.reviewNote}</dd></> : null}
            <dt>Eligible for rehire</dt><dd>{({ yes: "Yes", no: "No", undecided: "Not decided" })[x.rehire]}</dd>
            <dt>Full &amp; final</dt><dd>{x.fnfStatus === "settled" ? <span className="pill Approved">Settled {fD(x.fnfSettledOn!)}</span> : x.status === "under_review" ? "—" : <><span className={`pill ${today > fnfDue ? "Rejected" : "Pending"}`}>Pending</span> <span className="muted">due by {fD(fnfDue)}</span></>}{x.fnfNote ? <div className="muted">{x.fnfNote}</div> : null}</dd>
            {x.closeNote ? <><dt>Closed</dt><dd>{x.closeNote}</dd></> : null}
          </dl>
        </section>

        <section className="card">
          <div className="card-h"><h3>Exit tasks</h3><span className="count">{tasks.filter((k) => k.task.status === "done").length}/{tasks.length}</span>{admin && x.status === "in_progress" ? <AddTaskButton exitId={x.id} lwd={x.lastWorkingDay} /> : null}</div>
          {tasks.length ? tasks.map(({ task, assignee }) => {
            const late = task.status !== "done" && task.dueDate < today;
            const can = !ro && (v.isPeopleAdmin || task.assigneeId === v.id) && ["in_progress", "exited"].includes(x.status);
            return (
              <div key={task.id} className="ap">
                <div className={`avatar ${task.status === "done" ? "ok" : ""}`}>{task.status === "done" ? "✓" : "•"}</div>
                <div><div className="who">{task.title}</div>
                  <div className="det"><span>{OWNER[task.owner]} · {assignee ?? "HR team"}</span><span className={late ? "neg" : ""}>Due {fD(task.dueDate)}{late ? " · overdue" : ""}</span><span>{TASK_STATUS[task.status]}</span></div></div>
                {can ? <TaskStatus id={task.id} status={task.status} compact /> : <span />}
              </div>
            );
          }) : <div className="empty small">{x.status === "under_review" ? "Tasks are assigned when the exit is accepted." : "No exit tasks."}</div>}
        </section>

        {v.isPeopleAdmin && x.surveyRequired ? (
          <section className="card">
            <div className="card-h"><h3>Exit survey</h3>{x.surveyAt ? <span className="pill Approved">Received</span> : <span className="pill Pending">Waiting</span>}</div>
            {x.survey ? <dl className="dl card-b">{SURVEY.map((q) => <Fragment key={q.key}><dt>{q.q}</dt><dd>{x.survey![q.key] || "—"}</dd></Fragment>)}</dl> : <div className="empty small">The employee hasn&apos;t filled it yet.</div>}
          </section>
        ) : null}

        <section className="card">
          <div className="card-h"><h3>Activity</h3></div>
          <div className="card-b ib-log" style={{ border: 0, margin: 0 }}>
            {log.length ? <ol>{log.map((l) => <li key={l.id}><b>{l.actorLabel}</b> · {l.action}<time>{ist(l.at)}</time>{l.note ? <p>{l.note}</p> : null}</li>)}</ol> : <p className="muted">No activity yet.</p>}
          </div>
        </section>

        {v.isPeopleAdmin ? (
          <section className="card" style={{ gridColumn: "1/-1" }}>
            <div className="card-h"><h3>Communications</h3><span className="muted small">Every message the HRMS sent about this exit</span></div>
            <div className="scroll-x">
              <table className="grid"><thead><tr><th>Sent</th><th>To</th><th>Message</th><th>Read</th></tr></thead>
                <tbody>{msgs.map(({ n, to }) => <tr key={n.id}><td>{ist(n.createdAt)}</td><td>{to}</td><td style={{ whiteSpace: "normal", maxWidth: 520 }}><b style={{ fontWeight: 500 }}>{n.title}</b>{n.body ? <div className="muted small">{n.body}</div> : null}</td><td>{n.readAt ? ist(n.readAt) : <span className="faint">Not yet</span>}</td></tr>)}
                  {!msgs.length ? <tr><td colSpan={4} className="empty">No messages yet.</td></tr> : null}</tbody></table>
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
