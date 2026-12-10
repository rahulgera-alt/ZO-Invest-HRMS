import Link from "next/link";
import { notFound } from "next/navigation";
import { requireViewer } from "@/lib/auth/current";
import { getPerson, directReports, lookups, type PersonPrivate, type PersonFull } from "@/lib/people";
import { updatePerson } from "@/app/actions/people";
import { PersonForm } from "@/components/person-form";
import { ChangePasswordForm, SetPasswordForm } from "@/components/password-forms";
import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { Avatar, PersonLink, StatusTag, fmtDate, tenure, EMPLOYMENT_TYPES, ROLES } from "@/components/ui";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return { title: `Profile ${(await params).id}` };
}

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const v = await requireViewer();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const p = await getPerson(v, id);
  if (!p) notFound();
  const editing = (await searchParams).edit === "1";
  const isSelf = v.id === p.id;
  const canEdit = v.isPeopleAdmin || isSelf;
  const priv = "phone" in p ? (p as PersonPrivate) : null;
  const full = "role" in p ? (p as PersonFull) : null;
  const reports = await directReports(v, p.id);
  const [cred] = v.isPeopleAdmin || isSelf
    ? await (await getDb()).select({ at: t.credentials.updatedAt, last: t.credentials.lastLoginAt }).from(t.credentials).where(eq(t.credentials.employeeId, p.id))
    : [];

  return (
    <>
      <div className="card prof" style={{ marginBottom: 16 }}>
        <Avatar name={p.name} size="xl" />
        <div style={{ flex: 1, minWidth: 200 }}>
          <h2>{p.name} {isSelf ? <span className="pill pri" style={{ verticalAlign: 3 }}>You</span> : null}</h2>
          <div className="muted" style={{ marginTop: 2 }}>{p.designation || "No job title yet"} · {p.code}</div>
          <div className="meta">
            {p.email ? <span>✉ {p.email}</span> : <span className="pill warn">No sign-in email</span>}
            {priv?.phone ? <span>☏ {priv.phone}</span> : null}
            {p.department ? <span>{p.department}</span> : null}
            {p.location ? <span>⌖ {p.location}</span> : null}
          </div>
        </div>
        <StatusTag status={p.status} />
        {!isSelf && (v.isPeopleAdmin || p.managerId === v.id) ? <Link href={`/me/attendance?emp=${p.id}`} className="btn out">Attendance</Link> : null}
        {canEdit && !editing ? <Link href={`/people/${p.id}?edit=1`} className="btn pri">Edit</Link> : null}
      </div>

      {editing && canEdit ? (
        <PersonForm
          action={updatePerson}
          mode={v.isPeopleAdmin ? "admin" : "self"}
          values={{ ...(p as unknown as Record<string, string | number | null>) }}
          lookups={v.isPeopleAdmin ? await lookups() : undefined}
          cancelHref={`/people/${p.id}`}
        />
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

          {v.isPeopleAdmin ? (
            <section className="card">
              <div className="card-h"><h3>Sign-in</h3>{cred?.last ? <span className="faint small">Last signed in {fmtDate(cred.last.toISOString().slice(0, 10))}</span> : null}</div>
              <SetPasswordForm id={p.id} hasPassword={!!cred} email={p.email ?? null} />
            </section>
          ) : null}

          {isSelf && cred ? (
            <section className="card">
              <div className="card-h"><h3>Change password</h3></div>
              <ChangePasswordForm />
            </section>
          ) : null}

          <section className="card">
            <div className="card-h"><h3>Coming next</h3></div>
            <div className="card-b muted small" style={{ display: "grid", gap: 6 }}>
                            <span>Phase 3: documents, onboarding and probation</span>
              <span>Phase 4: goals, reviews and 1:1s</span>
              <span>Phase 5: expenses, salary and payslips</span>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
