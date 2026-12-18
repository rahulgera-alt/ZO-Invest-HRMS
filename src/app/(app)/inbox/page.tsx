import Link from "next/link";
import { eq, inArray } from "drizzle-orm";
import { getDb, t } from "@/db";
import { requireViewer } from "@/lib/auth/current";
import { previewViewer } from "@/lib/target";
import { listInbox, kindLabel } from "@/lib/inbox";
import { leaveBalances } from "@/lib/leave";
import { REQUEST_KIND_NAME } from "@/lib/att-constants";
import { fD, fDlong, n2, plural } from "@/lib/fmt";
import { initials } from "@/lib/initials";
import { I } from "@/components/icons";
import { DecideButtons, DismissButton } from "@/components/time/decide";

export const metadata = { title: "Inbox" };

const key = (k: string | null) => /^(leave|attreq):(\d+)$/.exec(k ?? "");
const ist = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export default async function InboxPage({ searchParams, only }: { searchParams: Promise<{ id?: string }>; only?: "time" }) {
  const me = await requireViewer();
  // Previewing someone: show their inbox (read-only), never the admin's own tasks.
  const pv = await previewViewer(me);
  const v = pv ?? me;
  const ro = !!pv;
  const hl = (await searchParams).id;
  // Time Attend → Approvals shows only leave and attendance requests; people tasks stay in the Inbox.
  const keep = (k: string) => only !== "time" || k.startsWith("leave.") || k.startsWith("attendance.");
  const [pending, closed] = await Promise.all([listInbox(v, "pending"), listInbox(v, "closed")]).then(([p, c]) => [p.filter((i) => keep(i.kind)), c.filter((i) => keep(i.kind))]);
  const db = await getDb();
  const leaveIds = pending.map((i) => key(i.dedupeKey)).filter((m) => m?.[1] === "leave").map((m) => Number(m![2]));
  const attIds = pending.map((i) => key(i.dedupeKey)).filter((m) => m?.[1] === "attreq").map((m) => Number(m![2]));
  const [leaves, atts] = await Promise.all([
    leaveIds.length ? db.select({ r: t.leaveRequests, type: t.leaveTypes.name, accrual: t.leaveTypes.accrual }).from(t.leaveRequests)
      .innerJoin(t.leaveTypes, eq(t.leaveTypes.id, t.leaveRequests.leaveTypeId)).where(inArray(t.leaveRequests.id, leaveIds)) : Promise.resolve([]),
    attIds.length ? db.select().from(t.attendanceRequests).where(inArray(t.attendanceRequests.id, attIds)) : Promise.resolve([]),
  ]);
  const leaveMap = new Map(leaves.map((x) => [x.r.id, x]));
  const attMap = new Map(atts.map((x) => [x.id, x]));
  const empIds = [...new Set(leaves.map((x) => x.r.employeeId))];
  const bal = new Map(await Promise.all(empIds.map(async (id) => [id, (await leaveBalances(id)).find((b) => b.type.accrual === "monthly_upfront")] as const)));

  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Approvals <small>{plural(pending.length, "task")} waiting for {pv ? `${pv.name}` : "action"}</small></div>
      <div className="card">
        {pending.length ? pending.map((it) => {
          const m = key(it.dedupeKey);
          const who = it.subjectName ?? "HRMS";
          const L = m?.[1] === "leave" ? leaveMap.get(Number(m[2])) : undefined;
          const A = m?.[1] === "attreq" ? attMap.get(Number(m[2])) : undefined;
          const el = L ? bal.get(L.r.employeeId) : undefined;
          return (
            <div key={it.id} className={`ap ${hl === String(it.id) ? "hl" : ""}`} id={`ap-${it.id}`}>
              <div className="avatar lg">{initials(who)}</div>
              {L ? (
                <div><div className="who">{who} <span className="muted" style={{ fontWeight: 400, fontSize: 12.5 }}>· {L.type}</span></div>
                  <div className="det">
                    <span><b>{L.r.fromDate === L.r.toDate ? `${fDlong(L.r.fromDate)}${Number(L.r.days) === 0.5 ? ` (${L.r.fromSession})` : ""}` : `${fD(L.r.fromDate)}${L.r.fromSession === "Second Half" ? " (2nd half)" : ""} → ${fD(L.r.toDate)}${L.r.toSession === "First Half" ? " (1st half)" : ""}`}</b></span>
                    <span><b>{plural(Number(L.r.days), "day")}</b></span><span>Requested {fD(istDay(L.r.createdAt))}</span>
                    {el ? <span data-tip={`${el.type.name} available (accrued − consumed − pending), before this request`}>{el.type.code} balance <b className={el.available < 0 ? "neg" : ""}>{n2(el.available)}</b></span> : null}
                  </div>
                  {L.r.note ? <div className="nt">“{L.r.note}”</div> : null}
                  {el && L.accrual === "monthly_upfront" && el.available < 0 ? <div className="nobal" style={{ marginTop: 8 }}>Balance is lower than the requested days.</div> : null}
                </div>
              ) : A ? (
                <div><div className="who">{who} <span className="muted" style={{ fontWeight: 400, fontSize: 12.5 }}>· {REQUEST_KIND_NAME[A.kind]}</span></div>
                  <div className="det">
                    <span><b>{A.fromDate === A.toDate ? fDlong(A.fromDate) : `${fD(A.fromDate)} → ${fD(A.toDate)}`}</b></span>
                    {A.kind === "regularize" ? <span>In <b>{String(A.payload.firstIn).slice(0, 5)}</b> · Out <b>{String(A.payload.lastOut).slice(0, 5)}</b></span> : null}
                    {A.kind === "partial_day" ? <span><b>{A.payload.minutes} min</b> {String(A.payload.when).replace("_", " ")}</span> : null}
                    {A.kind === "comp_off" ? <span><b>{A.payload.portion} day</b> comp off</span> : null}
                    {A.kind === "remote" ? <span>In <b>{String(A.payload.time).slice(0, 5)}</b> · <a href={`https://www.google.com/maps?q=${A.payload.lat},${A.payload.lng}`} target="_blank" rel="noopener noreferrer">View location</a></span> : null}
                    {A.payload.half ? <span><b>{A.payload.half}</b></span> : null}
                    {A.payload.fileId ? <a href={`/api/files/${A.payload.fileId}`} target="_blank" rel="noopener noreferrer">Attachment</a> : null}
                    {A.payload.days ? <span><b>{plural(Number(A.payload.days), "working day")}</b></span> : null}
                    <span>Requested {fD(istDay(A.createdAt))}</span>
                  </div>
                  <div className="nt">“{A.reason}”</div>
                </div>
              ) : (
                <div><div className="who">{it.title}</div>
                  <div className="det"><span>{kindLabel(it.kind)}</span><span>Raised {ist(it.createdAt)}</span></div>
                  {it.body ? <div className="nt">{it.body}</div> : null}
                </div>
              )}
              {ro ? <div className="acts"><span className="muted" style={{ fontSize: 12 }}>Preview · read-only</span></div>
                : L ? <DecideButtons kind="leave" id={L.r.id} who={who} what="leave" summary={`${L.type} · ${fD(L.r.fromDate)}${L.r.toDate !== L.r.fromDate ? ` – ${fD(L.r.toDate)}` : ""} (${plural(Number(L.r.days), "day")})`} />
                : A ? <DecideButtons kind="att" id={A.id} who={who} what={REQUEST_KIND_NAME[A.kind].toLowerCase()} summary={`${REQUEST_KIND_NAME[A.kind]} · ${fD(A.fromDate)}${A.toDate !== A.fromDate ? ` – ${fD(A.toDate)}` : ""}`} />
                : <div className="acts">{it.link ? <Link className="btn pri" href={it.link}>Take action</Link> : null}<DismissButton id={it.id} /></div>}
            </div>
          );
        }) : <div className="empty"><I.inboxEmpty />All caught up — no pending requests.</div>}
      </div>

      <div className="sec-title">Recent decisions</div>
      <div className="card scroll-x">
        <table className="grid"><thead><tr><th>Employee</th><th>Task</th><th>Module</th><th>Status</th><th>By</th><th>On</th><th>Comment</th></tr></thead>
          <tbody>
            {closed.length ? closed.slice(0, 50).map((it) => (
              <tr key={it.id}>
                <td>{it.subjectName ?? "—"}</td>
                <td style={{ whiteSpace: "normal", maxWidth: 380 }}>{it.title}</td>
                <td>{kindLabel(it.kind)}</td>
                <td><span className={`pill ${/^reject/i.test(it.closeNote ?? "") ? "Rejected" : /cancel/i.test(it.closeNote ?? "") || it.status === "dismissed" ? "Cancelled" : "Approved"}`}>
                  {/^reject/i.test(it.closeNote ?? "") ? "Rejected" : /cancel/i.test(it.closeNote ?? "") ? "Cancelled" : it.status === "dismissed" ? "Dismissed" : "Done"}</span></td>
                <td>{it.closedBy ?? "System"}</td>
                <td>{it.closedAt ? ist(it.closedAt) : "—"}</td>
                <td style={{ whiteSpace: "normal", maxWidth: 260 }}>{it.closeNote?.replace(/^Rejected: /, "")}</td>
              </tr>
            )) : <tr><td colSpan={7} className="empty">No decisions yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
