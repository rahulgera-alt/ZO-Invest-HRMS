"use client";
import { useMemo, useState } from "react";
import { CancelLeaveButton } from "./cancel-leave";

export type HistRow = {
  key: string;
  from: string;             // YYYY-MM-DD, for sorting
  range: string;
  days: string;             // "1 Day · First Half"
  type: string;
  sub: string;              // "Requested on 01 Dec 2026"
  status: string;           // pill text: Recorded / Approved / Rejected / Cancelled
  pill: string;             // pill css class
  statusBy: string | null;  // "by Rahul Gera"
  requestedBy: string;
  actionOn: string;
  note: string;
  reason: string;
  cancel?: { leaveId: number; label: string };
};

const PAGE = 10;

/** Keka "Leave History": Leave Type and Status filters, search, and paging. */
export function LeaveHistory({ rows }: { rows: HistRow[] }) {
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const types = useMemo(() => [...new Set(rows.map((r) => r.type))].sort(), [rows]);
  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status))].sort(), [rows]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => (!type || r.type === type) && (!status || r.status === status)
      && (!s || [r.range, r.type, r.status, r.requestedBy, r.note, r.reason, r.statusBy ?? ""].join(" ").toLowerCase().includes(s)));
  }, [rows, type, status, q]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const p = Math.min(page, pages - 1);
  const shown = list.slice(p * PAGE, p * PAGE + PAGE);
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(0); };

  return (
    <div className="lh">
      <div className="lh-f">
        <select aria-label="Leave type" value={type} onChange={(e) => set(setType)(e.target.value)}>
          <option value="">Leave Type</option>{types.map((x) => <option key={x}>{x}</option>)}
        </select>
        <select aria-label="Status" value={status} onChange={(e) => set(setStatus)(e.target.value)}>
          <option value="">Status</option>{statuses.map((x) => <option key={x}>{x}</option>)}
        </select>
        <label className="lh-s"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input placeholder="Search" value={q} onChange={(e) => set(setQ)(e.target.value)} /></label>
      </div>
      <div className="htable"><table className="grid lh-t">
        <thead><tr><th>Leave dates</th><th>Leave type</th><th>Status</th><th>Requested by</th><th>Action taken on</th><th>Leave note</th><th>Reject/Cancellation reason</th><th>Actions</th></tr></thead>
        <tbody>
          {shown.length ? shown.map((r) => (
            <tr key={r.key}>
              <td>{r.range}<small>{r.days}</small></td>
              <td>{r.type}<small>{r.sub}</small></td>
              <td><span className={`pill ${r.pill}`}>{r.status}</span>{r.statusBy ? <small>{r.statusBy}</small> : null}</td>
              <td>{r.requestedBy}</td>
              <td>{r.actionOn}</td>
              <td className="note"><div className="clamp" title={r.note}>{r.note || "—"}</div></td>
              <td className="note"><div className="clamp" title={r.reason}>{r.reason || "—"}</div></td>
              <td style={{ width: 80 }}>{r.cancel ? <CancelLeaveButton leaveId={r.cancel.leaveId} label={r.cancel.label} sub="The dates will be cleared from attendance and the balance restored." /> : null}</td>
            </tr>
          )) : <tr><td colSpan={8} className="lh-none">No leave matches these filters.</td></tr>}
        </tbody>
      </table></div>
      <div className="lh-p">
        <span>{list.length ? `${p * PAGE + 1} to ${Math.min(list.length, (p + 1) * PAGE)} of ${list.length}` : "0 of 0"}</span>
        <button type="button" disabled={p === 0} onClick={() => setPage(0)} aria-label="First page">«</button>
        <button type="button" disabled={p === 0} onClick={() => setPage(p - 1)} aria-label="Previous page">‹</button>
        <span>Page {p + 1} of {pages}</span>
        <button type="button" disabled={p >= pages - 1} onClick={() => setPage(p + 1)} aria-label="Next page">›</button>
        <button type="button" disabled={p >= pages - 1} onClick={() => setPage(pages - 1)} aria-label="Last page">»</button>
      </div>
    </div>
  );
}
