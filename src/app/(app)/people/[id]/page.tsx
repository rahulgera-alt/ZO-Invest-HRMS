import Link from "next/link";
import { notFound } from "next/navigation";
import { requireViewer } from "@/lib/auth/current";
import { getPerson, directReports, lookups, type PersonPrivate, type PersonFull } from "@/lib/people";
import { updatePerson } from "@/app/actions/people";
import { PersonForm } from "@/components/person-form";
import { ChangePasswordForm, SetPasswordForm } from "@/components/password-forms";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { previewViewer } from "@/lib/target";
import { WelcomeArt } from "@/components/time/status";
import { Avatar, PersonLink, StatusTag, fmtDate, tenure, EMPLOYMENT_TYPES, ROLES } from "@/components/ui";
import { getExitSettings, lastWorkingDay, latestExitFor, tasksFor } from "@/lib/exits";
import { EXIT_STATUS, OWNER, TASK_STATUS } from "@/lib/exit-rules";
import { todayIST } from "@/lib/dates";
import { fD } from "@/lib/fmt";
import { ProfileMenu, SurveyForm, TaskStatus, WithdrawButton } from "@/components/exits/exit-ui";
import { SubTabs } from "@/components/nav";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Profile ${(await params).id}` };
}

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; tab?: string }> }) {
  const me = await requireViewer();
  // Previewing someone: the page follows *their* access (what they could see and edit), read-only.
  const pv = await previewViewer(me);
  const v = pv ?? me;
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const p = await getPerson(v, id);
  if (!p) notFound();
  const sq = await searchParams;
  const editing = sq.edit === "1";
  const isSelf = v.id === p.id;
  const canEdit = !pv && (v.isPeopleAdmin || isSelf);
  const priv = "phone" in p ? (p as PersonPrivate) : null;
  const full = "role" in p ? (p as PersonFull) : null;
  const reports = await directReports(v, p.id);
  const [cred] = v.isPeopleAdmin || isSelf
    ? await (await getDb()).select({ at: t.credentials.updatedAt, last: t.credentials.lastLoginAt }).from(t.credentials).where(eq(t.credentials.employeeId, p.id))
    : [];

  // Exits: the person, their manager and HR see the exit; only the person resigns, HR or the manager initiates.
  const exitSeen = isSelf || v.isPeopleAdmin || p.managerId === v.id;
  const xs = await getExitSettings();
  const ex = exitSeen ? await latestExitFor(p.id) : null;
  const open = ex && (ex.status === "under_review" || ex.status === "in_progress") ? ex : null;
  const showExit = !!ex && (ex.status !== "withdrawn" || !isSelf);
  const tab = sq.tab === "exit" && showExit ? "exit" : "about";
  const resignInfo = isSelf && !open && xs.allowResign && p.status !== "exited" && priv
    ? { reasons: xs.resignationReasons, noticeDays: xs.noticeDays[priv.employmentType], policyLwd: await lastWorkingDay(todayIST(), xs.noticeDays[priv.employmentType], xs), allowEarly: xs.allowEarlyLwd }
    : null;
  const initiate = !pv && !isSelf && !open && p.status !== "exited" && (v.isPeopleAdmin || p.managerId === v.id)
    ? { people: [], resignationReasons: xs.resignationReasons, terminationReasons: xs.terminationReasons, presetId: p.id } : null;

  return (
    <>
      <div className="welcome prof-hero">
        <WelcomeArt />
        <Avatar name={p.name} size="xl" />
        <div className="ph-main">
          <h2>{p.name} {isSelf ? <span className="pill pri" style={{ verticalAlign: 3 }}>You</span> : null}</h2>
          <p>{p.designation || "No job title yet"} · {p.code}</p>
          <div className="ph-meta">
            {p.email ? <span>✉ {p.email}</span> : <span className="pill warn">No sign-in email</span>}
            {priv?.phone ? <span>☏ {priv.phone}</span> : null}
            {p.department ? <span>{p.department}</span> : null}
            {p.location ? <span>⌖ {p.location}</span> : null}
          </div>
        </div>
        <div className="ph-acts">
          <StatusTag status={p.status} />
          {!isSelf && (v.isPeopleAdmin || p.managerId === v.id) ? <Link href={`/me/attendance?emp=${p.id}`} className="btn out">Attendance</Link> : null}
          {canEdit && !editing ? <Link href={`/people/${p.id}?edit=1`} className="btn pri">Edit</Link> : null}
          <ProfileMenu resignInfo={resignInfo} initiate={initiate} preview={pv ? pv.name : null} />
        </div>
      </div>

      {open ? (
        <div className="ex-banner">
          <span className="grow">{open.status === "under_review"
            ? <><b>{open.type === "resignation" ? "Resignation" : "Exit"} under review.</b> {isSelf ? "Your" : `${p.name.split(" ")[0]}'s`} requested last working day is {fD(open.preferredLwd ?? open.lastWorkingDay)}.</>
            : <><b>Serving notice period.</b> Last working day: {fD(open.lastWorkingDay)}.</>}</span>
          {tab !== "exit" ? <Link href={`/people/${p.id}?tab=exit`} className="btn out sm">View details</Link> : null}
          {v.isPeopleAdmin && !pv ? <Link href={`/org/exits/${open.id}`} className="btn out sm">Update details</Link> : null}
        </div>
      ) : null}
      {showExit && !editing ? <SubTabs tabs={[{ href: `/people/${p.id}`, label: "About" }, { href: `/people/${p.id}?tab=exit`, label: "Exit" }]} active={tab === "exit" ? `/people/${p.id}?tab=exit` : `/people/${p.id}`} /> : null}
      {tab === "exit" && ex ? <ExitTab ex={ex} isSelf={isSelf} ro={!!pv} admin={v.isPeopleAdmin} showStatus={xs.showStatus || !isSelf} allowWithdraw={xs.allowWithdraw} /> : null}

      {tab === "exit" ? null : editing && canEdit ? (
        <>
          <PersonForm
            action={updatePerson}
            mode={v.isPeopleAdmin ? "admin" : "self"}
            values={{ ...(p as unknown as Record<string, string | number | null>) }}
            lookups={v.isPeopleAdmin ? await lookups() : undefined}
            cancelHref={`/people/${p.id}`}
          />
          {v.isPeopleAdmin ? (
            <section className="card" style={{ marginTop: 16 }}>
              <div className="card-h"><h3>Sign-in password</h3>{cred?.last ? <span className="faint small">Last signed in {fmtDate(cred.last.toISOString().slice(0, 10))}</span> : null}</div>
              <SetPasswordForm id={p.id} hasPassword={!!cred} email={p.email ?? null} />
            </section>
          ) : null}
        </>
      ) : (
        <div className="cols g2">
          <section className="card">
            <div className="card-h"><h3>Job</h3></div>
            <dl className="dl card-b">
              <dt>Employee code</dt><dd>{p.code}</dd>
              <dt>Job title</dt><dd>{p.designation ?? "—"}</dd>
              <dt>Department</dt><dd>{p.department ?? "—"}</dd>
              <dt>Location</dt><dd>{p.location ?? "—"}</dd>
              <dt>Reports to</dt><dd>{p.managerId ? <Link href={`/people/${p.managerId}`}>{p.managerName}</Link> : "—"}</dd>
              <dt>Date of joining</dt><dd>{fmtDate(p.dateOfJoining)} <span className="muted">({tenure(p.dateOfJoining)})</span></dd>
              {priv ? <><dt>Employment type</dt><dd>{EMPLOYMENT_TYPES[priv.employmentType]}</dd></> : null}
              {priv?.exitDate ? <><dt>Exit date</dt><dd>{fmtDate(priv.exitDate)}</dd></> : null}
              {full ? <><dt>HRMS access</dt><dd>{ROLES[full.role]}</dd></> : null}
            </dl>
          </section>

          {priv ? (
            <section className="card">
              <div className="card-h"><h3>Personal <span className="faint small" style={{ fontWeight: 400 }}>· visible to {isSelf ? "you" : p.name.split(" ")[0]}, their manager and HR</span></h3></div>
              <dl className="dl card-b">
                <dt>Mobile</dt><dd>{priv.phone ?? "—"}</dd>
                <dt>Personal email</dt><dd>{priv.personalEmail ?? "—"}</dd>
                <dt>Date of birth</dt><dd>{fmtDate(priv.dateOfBirth)}</dd>
                <dt>Gender</dt><dd>{priv.gender ?? "—"}</dd>
              </dl>
            </section>
          ) : null}

          <section className="card">
            <div className="card-h"><h3>Direct reports</h3><span className="count">{reports.length}</span></div>
            {reports.length ? (
              <div className="card-b" style={{ display: "grid", gap: 12 }}>
                {reports.map((r) => <PersonLink key={r.id} id={r.id} name={r.name} sub={r.designation ?? r.code} />)}
              </div>
            ) : <div className="empty small">No direct reports.</div>}
          </section>

          {isSelf && cred && !pv ? (
            <section className="card">
              <div className="card-h"><h3>Change password</h3></div>
              <ChangePasswordForm />
            </section>
          ) : null}

        </div>
      )}
    </>
  );
}

const STAGES = [["under_review", "Under review"], ["in_progress", "Exit in progress"], ["exited", "Exited"]] as const;

async function ExitTab({ ex, isSelf, ro, admin, showStatus, allowWithdraw }: { ex: NonNullable<Awaited<ReturnType<typeof latestExitFor>>>; isSelf: boolean; ro: boolean; admin: boolean; showStatus: boolean; allowWithdraw: boolean }) {
  const tasks = await tasksFor([ex.id]);
  const mine = tasks.filter((x) => isSelf ? x.task.owner === "employee" : true);
  const at = STAGES.findIndex(([k]) => k === ex.status);
  const [st, cls] = EXIT_STATUS[ex.status];
  return (
    <div className="cols g2">
      <section className="card">
        <div className="card-h"><h3>{ex.type === "resignation" ? "Resignation" : "Termination"}</h3>{showStatus ? <span className={`pill ${cls}`}>{st}</span> : null}</div>
        <div className="card-b">
          {at >= 0 && showStatus ? <div className="ex-stage">{STAGES.map(([k, l], i) => <span key={k} className={i < at ? "done" : i === at ? "cur" : ""}>{l}</span>)}</div> : null}
          <dl className="dl">
            <dt>Reason</dt><dd>{ex.reason}</dd>
            {ex.comment ? <><dt>Comments</dt><dd>{ex.comment}</dd></> : null}
            <dt>Notice date</dt><dd>{fD(ex.noticeDate)}</dd>
            <dt>Notice period</dt><dd>{ex.noticeDays} days (ends {fD(ex.policyLwd)})</dd>
            {ex.preferredLwd ? <><dt>Requested last day</dt><dd>{fD(ex.preferredLwd)}</dd></> : null}
            <dt>Last working day</dt><dd><b>{fD(ex.lastWorkingDay)}</b></dd>
            {showStatus && ex.reviewers.length ? <><dt>Approvals</dt><dd>{ex.reviewers.map((r) => <div key={r.level}>{r.who === "manager" ? "Reporting manager" : "HR"}: <b>{r.status === "accepted" ? `Accepted${r.by ? ` by ${r.by}` : ""}` : r.status === "pending" ? "Pending" : r.status === "skipped" ? "Not needed" : "Waiting"}</b></div>)}</dd></> : null}
            {ex.reviewNote && (showStatus || ex.status === "retained") ? <><dt>Review note</dt><dd>{ex.reviewNote}</dd></> : null}
            {ex.closeNote && ["retained", "withdrawn"].includes(ex.status) ? <><dt>Closed</dt><dd>{ex.closeNote}</dd></> : null}
            {admin ? <><dt>Rehire</dt><dd>{({ yes: "Eligible", no: "Not eligible", undecided: "Not decided" })[ex.rehire]}</dd><dt>Full &amp; final</dt><dd>{ex.fnfStatus === "settled" ? `Settled ${fD(ex.fnfSettledOn!)}` : "Pending"}</dd></> : null}
          </dl>
          {isSelf && !ro && ex.status === "under_review" && ex.type === "resignation" && allowWithdraw ? <div style={{ marginTop: 16 }}><WithdrawButton exitId={ex.id} /></div> : null}
        </div>
      </section>
      {ex.status !== "under_review" && mine.length ? (
        <section className="card">
          <div className="card-h"><h3>{isSelf ? "My exit tasks" : "Exit tasks"}</h3><span className="count">{mine.filter((x) => x.task.status === "done").length}/{mine.length}</span></div>
          {mine.map(({ task, assignee }) => (
            <div key={task.id} className="ap">
              <div className={`avatar ${task.status === "done" ? "ok" : ""}`}>{task.status === "done" ? "✓" : "•"}</div>
              <div><div className="who">{task.title}</div><div className="det"><span>{OWNER[task.owner]}{assignee ? ` · ${assignee}` : ""}</span><span>Due {fD(task.dueDate)}</span><span>{TASK_STATUS[task.status]}</span></div>{task.description ? <div className="muted small" style={{ marginTop: 4 }}>{task.description}</div> : null}</div>
              {isSelf && !ro && task.owner === "employee" && ex.status === "in_progress" ? <TaskStatus id={task.id} status={task.status} compact /> : <span />}
            </div>
          ))}
        </section>
      ) : null}
      {isSelf && ex.surveyRequired && ex.status === "in_progress" ? (
        <section className="card" style={{ gridColumn: "1/-1" }}>
          <div className="card-h"><h3>Exit survey</h3>{ex.surveyAt ? <span className="pill Approved">Sent</span> : null}</div>
          {ex.surveyAt ? <div className="card-b muted">Thank you. HR has your answers.</div> : ro ? <div className="card-b muted">Not filled yet.</div> : <SurveyForm exitId={ex.id} />}
        </section>
      ) : null}
    </div>
  );
}
