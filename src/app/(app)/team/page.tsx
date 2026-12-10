import { redirect } from "next/navigation";
import Link from "next/link";
import { requireViewer } from "@/lib/auth/current";
import { directReports, type PersonPrivate } from "@/lib/people";
import { Avatar, StatusTag, fmtDate, tenure } from "@/components/ui";
import { todayStatus, KIND_LABEL } from "@/lib/attendance";
import { hhmm } from "@/lib/dates";

export const metadata = { title: "My team" };

export default async function TeamPage() {
  const v = await requireViewer();
  if (!v.isManager) redirect("/");
  const team = (await directReports(v, v.id)) as PersonPrivate[];
  const today = await todayStatus(team.map((p) => p.id));
  const missing = team.filter((p) => !p.email || !p.designation || !p.dateOfBirth);

  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>My team <small>{team.length} direct report{team.length === 1 ? "" : "s"}</small></div>
      {missing.length ? (
        <div className="alert info" style={{ marginBottom: 16 }}>
          {missing.length} profile{missing.length > 1 ? "s are" : " is"} incomplete (work email, title or birthday).{" "}
          {v.isPeopleAdmin ? "Open a profile to fill it in." : "Ask HR to update them."}
        </div>
      ) : null}
      <div className="people-grid">
        {team.map((p) => {
          const r = today.get(p.id);
          const kind = r?.kind ?? "none";
          return (
            <div key={p.id} className="card pcard">
              <Link href={`/people/${p.id}`} className="person" style={{ color: "inherit" }}><Avatar name={p.name} size="lg" /><span><b>{p.name}</b><small>{p.designation || "No title yet"}</small></span></Link>
              <div className="facts">
                <span>Code</span><b style={{ fontWeight: 500 }}>{p.code}</b>
                <span>Joined</span><b style={{ fontWeight: 500 }}>{fmtDate(p.dateOfJoining)} · {tenure(p.dateOfJoining)}</b>
                <span>Email</span><b style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis" }}>{p.email ?? <span className="pill warn">Missing</span>}</b>
                <span>Status</span><span><StatusTag status={p.status} /></span>
              </div>
              <Link href={`/me/attendance?emp=${p.id}`} className="row" style={{ color: "inherit", fontSize: 12.5, borderTop: "1px solid var(--line2)", paddingTop: 10 }}>
                <span className="muted">Today</span>
                <span className={`chip ${kind === "on_duty" ? "wfh" : kind}`} style={{ fontSize: 10.5, fontWeight: 600, borderRadius: 4, padding: "2px 6px" }}>{r ? KIND_LABEL[r.kind] : "No record"}</span>
                {r?.firstIn ? <span>{hhmm(r.firstIn)}{r.lastOut ? `–${hhmm(r.lastOut)}` : ""}{r.lateMin ? <span style={{ color: "var(--warn)" }}> · {r.lateMin}m late</span> : null}</span> : null}
                <span style={{ marginLeft: "auto", color: "var(--pri)" }}>Attendance →</span>
              </Link>
            </div>
          );
        })}
      </div>
      {!team.length ? <div className="card empty">No direct reports. <Link href="/org">Open the directory</Link></div> : null}
    </>
  );
}
