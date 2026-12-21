import Link from "next/link";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { kindLabel } from "@/lib/inbox";
import { activityLog, exitForRef, exitTaskOf, GROUPS, inboxEntries, onbTaskOf, templates, type Entry, type Group } from "@/lib/inbox-view";
import { leaveBalances } from "@/lib/leave";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";
import { fD, fDlong, n2, plural } from "@/lib/fmt";
import { initials } from "@/lib/initials";
import { I } from "@/components/icons";
import { leaveView } from "@/lib/leave-view";
import { policyFor } from "@/lib/time-policy";
import { requestRules } from "@/lib/policy-config";
import { previewViewer, resolveTarget } from "@/lib/target";
import { addDays, todayIST } from "@/lib/dates";
import { closeDueExits } from "@/lib/exits";
import { notificationsFor } from "@/lib/notifications";
import { EXIT_STATUS, OWNER, TASK_STATUS } from "@/lib/exit-rules";
import { ApplyLeaveProvider } from "@/components/time/apply-leave";
import { DayMenu } from "@/components/time/day-menu";
import { DecideButtons, DismissButton } from "@/components/time/decide";
import { ExitReviewButton, TaskStatus } from "@/components/exits/exit-ui";
import { CommentBox, MarkAllRead } from "@/components/inbox-ui";
import { OnbTaskStatus } from "@/components/onboarding/onb-ui";

export const metadata = { title: "Inbox" };

type SP = { tab?: string; g?: string; id?: string; q?: string; sort?: string };
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const ago = (d: Date) => {
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : s < 86400 * 30 ? `${Math.round(s / 86400)}d ago` : d.toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short" });
};

/** Keka Inbox: Take Action (grouped tasks → list → detail with activity log), Notifications, Archive. */
export default async function InboxPage({ searchParams, only, base = "/inbox" }: { searchParams: Promise<SP>; only?: "time"; base?: string }) {
  const me = await requireViewer();
  const pv = await previewViewer(me);
  const v = pv ?? me;
  const ro = !!pv;
  const sp = await searchParams;
  await closeDueExits();
  const tab = sp.tab === "notifications" && !only ? "notifications" : sp.tab === "archive" ? "archive" : "action";
  const qs = (o: Partial<SP>) => {
    const p = new URLSearchParams(Object.entries({ tab, g: sp.g, q: sp.q, sort: sp.sort, ...o }).filter(([k, x]) => x && !(k === "tab" && x === "action")) as [string, string][]);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };

  const groupsAllowed: Group[] | undefined = only ? ["leave", "attendance"] : undefined;
  const [pending, notices] = await Promise.all([
    inboxEntries(v, "pending", { withMissing: !only, only: groupsAllowed }),
    only ? Promise.resolve([]) : notificationsFor(v),
  ]);
  const unread = notices.filter((n) => n.unread).length;

  const tabs = (
    <div className="ib-tabs" role="tablist">
      <Link href={qs({ tab: "action", g: undefined, id: undefined })} className={tab === "action" ? "on" : ""}>Take Action <span className="ib-n">{pending.length}</span></Link>
      {only ? null : <Link href={qs({ tab: "notifications", g: undefined, id: undefined })} className={tab === "notifications" ? "on" : ""}>Notifications {unread ? <span className="ib-n">{unread}</span> : null}</Link>}
      <Link href={qs({ tab: "archive", g: undefined, id: undefined })} className={tab === "archive" ? "on" : ""}>Archive</Link>
      {ro ? <span className="pill neutral" style={{ marginLeft: "auto" }}>Previewing {v.name} · read-only</span> : null}
    </div>
  );

  if (tab === "notifications") {
    return (
      <>
        {tabs}
        <div className="card ib-notes">
          <div className="ib-notes-h"><b>Notifications</b><MarkAllRead n={ro ? 0 : unread} /></div>
          {notices.length ? notices.map((n) => (
            <Link key={n.id} href={n.href} className={`ib-note ${n.unread ? "new" : ""}`}>
              <span className={`ib-dot ${n.kind}`} aria-hidden />
              <span><b>{n.text}</b>{n.sub ? <small>{n.sub}</small> : null}</span>
              <time>{ago(new Date(n.at))}</time>
            </Link>
          )) : <div className="empty"><I.inboxEmpty />No notifications yet.</div>}
        </div>
      </>
    );
  }

  const all = tab === "archive" ? await inboxEntries(v, "closed", { withMissing: false, only: groupsAllowed }) : pending;
  const counts = new Map<Group, number>();
  for (const e of all) counts.set(e.group, (counts.get(e.group) ?? 0) + 1);
  const g = (Object.keys(GROUPS) as Group[]).find((x) => x === sp.g);
  const q = (sp.q ?? "").trim().toLowerCase();
  const list = all.filter((e) => (!g || e.group === g) && (!q || `${e.who} ${e.title} ${e.sub}`.toLowerCase().includes(q)))
    .sort((a, b) => (sp.sort === "oldest" ? 1 : -1) * (a.at.getTime() - b.at.getTime()));
  const sel = list.find((e) => e.key === sp.id) ?? (sp.id ? undefined : list[0]);

  return (
    <>
      {tabs}
      <div className={`ib ${sp.id ? "has-sel" : ""}`}>
        <aside className="card ib-groups">
          <Link href={qs({ g: undefined, id: undefined })} className={!g ? "on" : ""}>All <span>{all.length}</span></Link>
          {(Object.keys(GROUPS) as Group[]).filter((x) => counts.get(x)).map((x) => (
            <Link key={x} href={qs({ g: x, id: undefined })} className={g === x ? "on" : ""}>{GROUPS[x]} <span>{counts.get(x)}</span></Link>
          ))}
        </aside>
        <section className="card ib-list">
          <form action={base} className="ib-tools">
            {tab !== "action" ? <input type="hidden" name="tab" value={tab} /> : null}
            {g ? <input type="hidden" name="g" value={g} /> : null}
            <input className="inp" type="search" name="q" defaultValue={sp.q ?? ""} placeholder="Search" aria-label="Search requests" />
            <select className="inp" name="sort" defaultValue={sp.sort ?? "newest"} aria-label="Sort">
              <option value="newest">Newest</option><option value="oldest">Oldest</option>
            </select>
            <button className="btn out sm">Go</button>
          </form>
          {list.length ? list.map((e) => (
            <Link key={e.key} href={qs({ id: e.key })} className={`ib-row ${sel?.key === e.key ? "on" : ""}`} scroll={false}>
              <span className="avatar">{e.missing ? <I.cal /> : initials(e.who)}</span>
              <span className="ib-row-m"><b>{e.missing ? fDlong(e.missing.date) : e.who}</b><small>{e.missing ? "No time entries logged" : e.title}</small></span>
              <span className="ib-row-r"><span className="ib-chip">{GROUPS[e.group]}</span><time>{ago(e.at)}</time></span>
            </Link>
          )) : <div className="empty"><I.inboxEmpty />{tab === "archive" ? "Nothing archived yet." : q ? "No requests match." : "All caught up — no pending requests."}</div>}
        </section>
        <section className="card ib-detail">
          {sel ? <Detail e={sel} me={me} ro={ro || tab === "archive"} back={qs({ id: undefined })} vId={v.id} vName={v.name} /> : <div className="empty">Pick a request to see its details.</div>}
        </section>
      </div>
    </>
  );
}

async function Detail({ e, me, ro, back, vId, vName }: { e: Entry; me: Awaited<ReturnType<typeof requireViewer>>; ro: boolean; back: string; vId: number; vName: string }) {
  const db = await getDb();
  const ref = /^(leave|attreq|exit):(\d+)$/.exec(e.ref ?? "");
  const log = e.missing ? [] : await activityLog(e, !!e.ref?.startsWith("exit:") && e.item?.subjectId === vId);
  let head: React.ReactNode = null, body: React.ReactNode = null, acts: React.ReactNode = null;

  if (e.missing) {
    const d = e.missing;
    const policy = await policyFor(vId);
    const rules = requestRules(policy);
    const old = !me.isPeopleAdmin && rules.regularize && d.date < addDays(todayIST(), -policy.reg.daysBack);
    const lv = ro ? null : await leaveView(me, (await resolveTarget(me, String(me.id))).emp);
    head = <><h3>{fDlong(d.date)}</h3><p>Missing time entries</p></>;
    body = <dl className="dl"><dt>Status</dt><dd>No time entries logged</dd>{old ? <><dt>Note</dt><dd>Older than {plural(policy.reg.daysBack, "day")}: ask HR to regularize it</dd></> : null}</dl>;
    acts = ro ? null : (
      <ApplyLeaveProvider p={lv?.apply ?? null}>
        <DayMenu quick employeeId={vId} who={vName} self admin={me.isPeopleAdmin} rules={old ? { ...rules, regularize: false } : rules}
          day={{ date: d.date, dow: d.dow, firstIn: d.firstIn, lastOut: d.lastOut, remark: d.remark, note: d.note, isOff: d.isOff, isFuture: false, canLeave: !(d.leave && d.leave.portion >= 1), leave: d.leave, pending: [] }} />
      </ApplyLeaveProvider>
    );
  } else if (ref?.[1] === "leave") {
    const [L] = await db.select({ r: t.leaveRequests, type: t.leaveTypes.name }).from(t.leaveRequests).innerJoin(t.leaveTypes, eq(t.leaveTypes.id, t.leaveRequests.leaveTypeId)).where(eq(t.leaveRequests.id, Number(ref[2])));
    if (L) {
      const el = (await leaveBalances(L.r.employeeId)).find((b) => b.type.id === L.r.leaveTypeId);
      head = <><h3>{e.who}</h3><p>{L.type} request</p></>;
      body = (
        <dl className="dl">
          <dt>Dates</dt><dd>{L.r.fromDate === L.r.toDate ? `${fDlong(L.r.fromDate)}${Number(L.r.days) === 0.5 ? ` (${L.r.fromSession})` : ""}` : `${fD(L.r.fromDate)}${L.r.fromSession === "Second Half" ? " (2nd half)" : ""} → ${fD(L.r.toDate)}${L.r.toSession === "First Half" ? " (1st half)" : ""}`}</dd>
          <dt>Days</dt><dd>{plural(Number(L.r.days), "day")}</dd>
          {el ? <><dt>{el.type.code} balance</dt><dd className={el.available < 0 ? "neg" : ""}>{n2(el.available)} {el.available < 0 ? "· lower than the requested days" : ""}</dd></> : null}
          <dt>Status</dt><dd><span className={`pill ${L.r.status === "approved" ? "Approved" : L.r.status === "pending" ? "Pending" : L.r.status === "rejected" ? "Rejected" : "Cancelled"}`}>{L.r.status}</span></dd>
          {L.r.note ? <><dt>Reason</dt><dd>“{L.r.note}”</dd></> : null}
        </dl>
      );
      acts = !ro && L.r.status === "pending" ? <DecideButtons kind="leave" id={L.r.id} who={e.who} what="leave" summary={`${L.type} · ${fD(L.r.fromDate)}${L.r.toDate !== L.r.fromDate ? ` – ${fD(L.r.toDate)}` : ""} (${plural(Number(L.r.days), "day")})`} /> : null;
    }
  } else if (ref?.[1] === "attreq") {
    const [A] = await db.select().from(t.attendanceRequests).where(eq(t.attendanceRequests.id, Number(ref[2])));
    if (A) {
      head = <><h3>{e.who}</h3><p>{REQUEST_KIND_NAME[A.kind]} request</p></>;
      body = (
        <dl className="dl">
          <dt>Date</dt><dd>{A.fromDate === A.toDate ? fDlong(A.fromDate) : `${fD(A.fromDate)} → ${fD(A.toDate)}`}</dd>
          {A.kind === "regularize" ? <><dt>Times</dt><dd>In {String(A.payload.firstIn).slice(0, 5)} · Out {String(A.payload.lastOut).slice(0, 5)}</dd></> : null}
          {A.kind === "partial_day" ? <><dt>Partial day</dt><dd>{String(A.payload.minutes)} min {String(A.payload.when).replace("_", " ")}</dd></> : null}
          {A.kind === "comp_off" ? <><dt>Comp off</dt><dd>{String(A.payload.portion)} day</dd></> : null}
          {A.kind === "remote" ? <><dt>Clock-in</dt><dd>{String(A.payload.time).slice(0, 5)} · <a href={`https://www.google.com/maps?q=${A.payload.lat},${A.payload.lng}`} target="_blank" rel="noopener noreferrer">View location</a></dd></> : null}
          {A.payload.half ? <><dt>Half</dt><dd>{String(A.payload.half)}</dd></> : null}
          {A.payload.days ? <><dt>Working days</dt><dd>{String(A.payload.days)}</dd></> : null}
          {A.payload.fileId ? <><dt>Attachment</dt><dd><a href={`/api/files/${A.payload.fileId}`} target="_blank" rel="noopener noreferrer">Open</a></dd></> : null}
          <dt>Status</dt><dd><span className={`pill ${A.status === "approved" ? "Approved" : A.status === "pending" ? "Pending" : A.status === "rejected" ? "Rejected" : "Cancelled"}`}>{A.status}</span></dd>
          <dt>Reason</dt><dd>“{A.reason}”</dd>
        </dl>
      );
      acts = !ro && A.status === "pending" ? <DecideButtons kind="att" id={A.id} who={e.who} what={REQUEST_KIND_NAME[A.kind].toLowerCase()} summary={`${REQUEST_KIND_NAME[A.kind]} · ${fD(A.fromDate)}${A.toDate !== A.fromDate ? ` – ${fD(A.toDate)}` : ""}`} /> : null;
    }
  } else if (ref?.[1] === "exit") {
    const x = await exitForRef(e.ref);
    const task = e.item?.kind === "exit.task" ? await exitTaskOf(e.item.dedupeKey) : null;
    if (x) {
      const [st, cls] = EXIT_STATUS[x.status];
      head = <><h3>{e.who}</h3><p>{task ? "Exit task" : e.item?.kind === "exit.survey" ? "Exit survey" : `${x.type === "resignation" ? "Resignation" : "Termination"} review`}</p></>;
      body = (
        <dl className="dl">
          {task ? <><dt>Task</dt><dd><b>{task.title}</b>{task.description ? <div className="muted">{task.description}</div> : null}</dd><dt>Owner</dt><dd>{OWNER[task.owner]}</dd><dt>Due</dt><dd>{fD(task.dueDate)}</dd><dt>Task status</dt><dd>{TASK_STATUS[task.status]}</dd></> : null}
          <dt>Exit type</dt><dd>{x.type === "resignation" ? "Resignation" : "Termination"}</dd>
          <dt>Reason</dt><dd>{x.reason}{x.comment ? <div className="muted">“{x.comment}”</div> : null}</dd>
          <dt>Notice date</dt><dd>{fD(x.noticeDate)}</dd>
          <dt>Last working day</dt><dd>{fD(x.lastWorkingDay)}{x.preferredLwd ? <span className="muted"> · asked for {fD(x.preferredLwd)}</span> : null}</dd>
          <dt>As per notice period</dt><dd>{fD(x.policyLwd)} ({x.noticeDays} days)</dd>
          <dt>Exit status</dt><dd><span className={`pill ${cls}`}>{st}</span></dd>
          {x.reviewers.length ? <><dt>Review</dt><dd>{x.reviewers.map((r) => <div key={r.level}>Level {r.level} · {r.who === "manager" ? "Reporting manager" : "HR"}: <b>{r.status === "accepted" ? `Accepted by ${r.by}` : r.status === "pending" ? "Waiting" : r.status === "skipped" ? "Skipped" : "Next"}</b></div>)}</dd></> : null}
        </dl>
      );
      if (!ro && e.item?.status === "pending") {
        if (e.item.kind === "exit.review" && x.status === "under_review") {
          const tpl = (await templates()).map((t) => ({ id: t.id, title: t.title, owner: t.owner, daysBefore: t.daysBefore }));
          const lastLevel = !x.reviewers.some((r) => r.status === "waiting");
          acts = <ExitReviewButton admin={me.isPeopleAdmin && lastLevel} templates={tpl} x={{ id: x.id, name: e.who, type: x.type, reason: x.reason, comment: x.comment, noticeDate: x.noticeDate, policyLwd: x.policyLwd, preferredLwd: x.preferredLwd, lastWorkingDay: x.lastWorkingDay, surveyRequired: !!x.surveyRequired }} />;
        } else if (task) acts = <TaskStatus id={task.id} status={task.status} />;
        else if (e.item.link) acts = <Link className="btn pri" href={e.item.link}>{e.item.kind === "exit.survey" ? "Fill the survey" : "Open"}</Link>;
      }
      if (me.isPeopleAdmin) acts = <>{acts}<Link className="btn out" href={`/org/exits/${x.id}`}>View exit details</Link></>;
    }
  }
  if (!head && e.item?.kind === "onboarding.task") {
    const task = await onbTaskOf(e.item.dedupeKey);
    if (task) {
      head = <><h3>{e.who}</h3><p>Onboarding task</p></>;
      body = (
        <dl className="dl">
          <dt>Task</dt><dd><b>{task.title}</b>{task.description ? <div className="muted">{task.description}</div> : null}</dd>
          <dt>Type</dt><dd>{task.kind === "document" ? "Document collection" : "General task"}</dd>
          <dt>Owner</dt><dd>{task.owner === "employee" ? "New joiner" : OWNER[task.owner]}</dd>
          <dt>Due</dt><dd>{fD(task.dueDate)}</dd><dt>Status</dt><dd>{TASK_STATUS[task.status]}</dd>
          {task.fileId ? <><dt>File</dt><dd><a href={`/api/files/${task.fileId}`} target="_blank" rel="noopener noreferrer">Open</a></dd></> : null}
        </dl>
      );
      acts = <>{!ro && e.item.status === "pending" ? <OnbTaskStatus id={task.id} status={task.status} kind={task.kind} hasFile={!!task.fileId} /> : null}{me.isPeopleAdmin ? <Link className="btn out" href={`/org/onboarding/joiners/${task.employeeId}`}>All onboarding tasks</Link> : null}</>;
    }
  }
  if (!head && e.item) {
    head = <><h3>{e.item.title}</h3><p>{kindLabel(e.item.kind)}</p></>;
    body = <dl className="dl"><dt>Raised</dt><dd>{ist(e.item.createdAt)}</dd>{e.item.body ? <><dt>Details</dt><dd>{e.item.body}</dd></> : null}{e.item.subjectName ? <><dt>Employee</dt><dd>{e.item.subjectName}</dd></> : null}</dl>;
    acts = !ro && e.item.status === "pending" ? <>{e.item.link ? <Link className="btn pri" href={e.item.link}>Take action</Link> : null}<DismissButton id={e.item.id} /></> : null;
  }
  return (
    <>
      <Link href={back} className="ib-back" scroll={false}>← Back</Link>
      <div className="ib-dh"><span className="avatar lg">{e.missing ? <I.cal /> : initials(e.who)}</span><div>{head}</div></div>
      <div className="ib-db">{body}</div>
      {acts ? <div className="ib-acts">{acts}</div> : null}
      {e.item?.status && e.item.status !== "pending" ? <div className="ib-closed">{e.item.status === "dismissed" ? "Dismissed" : "Closed"}{e.item.closedBy ? ` by ${e.item.closedBy}` : ""}{e.item.closedAt ? ` · ${ist(e.item.closedAt)}` : ""}{e.item.closeNote ? ` · ${e.item.closeNote}` : ""}</div> : null}
      {e.missing ? null : (
        <div className="ib-log">
          <h4>Activity</h4>
          {log.length ? <ol>{log.map((l, i) => <li key={i}><b>{l.who}</b> {l.what.toLowerCase().startsWith("commented") ? "commented" : <>· {l.what}</>}<time>{ist(l.at)}</time>{l.note ? <p>{l.note}</p> : null}</li>)}</ol> : <p className="muted">No activity yet.</p>}
          {!ro && e.item ? <CommentBox id={e.item.id} /> : null}
        </div>
      )}
    </>
  );
}
