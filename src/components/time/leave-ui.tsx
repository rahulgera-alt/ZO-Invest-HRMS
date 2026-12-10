"use client";
import Link from "next/link";
import { useState } from "react";
import { fD, MONL, n2 } from "@/lib/fmt";
import type { LedgerMonth, LedgerTx } from "@/lib/leave";
import { Modal } from "./modal";

/** Apps Script donut(): ring segments with a track, available first. */
export function Donut({ segs, size = 150, stroke = 15 }: { segs: { v: number; c: string; t: string }[]; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const total = segs.reduce((s, x) => s + Math.max(0, x.v), 0) || 1;
  const lens = segs.map((x) => (Math.max(0, x.v) / total) * c);
  const offs = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line2)" strokeWidth={stroke} />
      {segs.map((x, i) => {
        return (
          <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={x.c} strokeWidth={stroke} strokeDasharray={`${lens[i]} ${c}`}
            strokeDashoffset={-offs[i]} transform={`rotate(-90 ${size / 2} ${size / 2})`}><title>{x.t}</title></circle>
        );
      })}
    </svg>
  );
}

const KEKA = { avail: "#c2b89c", used: "#e8e3d8", bAvail: "#4fc3c9", bUsed: "#d3f0f2", unl: "#f6e7b8" };

export type KekaData = {
  title: string;
  who: string;
  earned: boolean;
  /** Unlimited types (Unpaid Leave): ∞ donut, no running balance. */
  unlimited?: boolean;
  available: number | null;
  used: number;
  facts: { k: string; v: string; neg?: boolean; tip?: string }[];
  link?: { href: string; text: string };
  details?: { transactions: LedgerTx[]; monthly: LedgerMonth[]; policy: string; sum: { k: string; v: string; neg?: boolean }[] };
};

/** Keka-style balance card: centred title, "View details", donut with "N Days Available", 2×2 facts. */
export function KekaCard({ d }: { d: KekaData }) {
  const [open, setOpen] = useState(false);
  const avail = d.available;
  const neg = avail != null && avail < 0;
  const segs = avail == null ? [{ v: 1, c: KEKA.unl, t: `No limit · ${n2(d.used)} days taken this year` }]
    : neg ? [{ v: 1, c: "#f3c9c4", t: `Overdrawn by ${n2(-avail)} days` }]
    : [{ v: avail, c: d.earned ? KEKA.avail : KEKA.bAvail, t: `Available ${n2(avail)} days` }, { v: d.used, c: d.earned ? KEKA.used : KEKA.bUsed, t: `Consumed ${n2(d.used)} days` }];
  return (
    <div className="card kcard">
      <div className="kh"><h3>{d.title}</h3>
        {d.link ? <Link className="link" href={d.link.href}>{d.link.text}</Link> : d.details ? <button type="button" className="link" onClick={() => setOpen(true)}>View details</button> : <span />}
      </div>
      <div className="donut-wrap"><Donut segs={segs} /><div className={`donut-c ${neg ? "neg" : ""}`}>{avail == null ? "∞ Days" : `${n2(avail)} Days`}<br />Available</div></div>
      <div className="kv">
        {d.facts.map((f) => <div key={f.k} data-tip={f.tip}><span>{f.k}</span><b className={f.neg ? "neg" : ""}>{f.v}</b></div>)}
      </div>
      {d.details ? <Details open={open} onClose={() => setOpen(false)} d={d} /> : null}
    </div>
  );
}

function Details({ open, onClose, d }: { open: boolean; onClose: () => void; d: KekaData }) {
  const det = d.details!;
  const tabs: [string, string][] = d.earned ? [["history", "Balance history"], ["monthly", "Monthly summary"], ["policy", "Policy"]] : [["history", "Leave history"], ["policy", "Policy"]];
  const [tab, setTab] = useState(tabs[0][0]);
  const [more, setMore] = useState<Set<number>>(new Set());
  const tot = det.monthly.reduce((a, m) => [a[0] + m.credit, a[1] + m.used], [0, 0]);
  let body: React.ReactNode;
  if (tab === "history") {
    body = det.transactions.length ? (
      <table className="hist"><thead><tr><th style={{ width: 170 }}>Transaction date</th><th style={{ width: 140 }}>Change</th>{d.unlimited ? null : <th style={{ width: 140 }}>Balance</th>}<th>Reason</th></tr></thead><tbody>
        {det.transactions.map((t, i) => (
          <tr key={i}><td>{fD(t.date)}</td><td><span className={`chg ${t.change >= 0 ? "plus" : "minus"}`}>{t.change >= 0 ? "+ " : "- "}{n2(Math.abs(t.change))}</span></td>
            {d.unlimited ? null : <td className={t.balance < 0 ? "neg" : ""}>{n2(t.balance)}</td>}
            <td>{t.reason}{t.detail ? <><button type="button" className="vm" onClick={() => setMore((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })}>{more.has(i) ? "View Less" : "View More"}</button><div className={`vm-d ${more.has(i) ? "show" : ""}`}>{t.detail}</div></> : null}</td></tr>
        ))}
      </tbody></table>
    ) : <div className="empty">No transactions yet.</div>;
  } else if (tab === "monthly") {
    body = (
      <table className="hist"><thead><tr><th>Month</th><th>Opening</th><th>Accrued</th><th>Leaves taken</th><th>Closing</th></tr></thead><tbody>
        {det.monthly.slice().reverse().map((m) => (
          <tr key={m.month}><td>{MONL[Number(m.month.slice(5, 7)) - 1]} {m.month.slice(0, 4)}</td><td className={m.opening < 0 ? "neg" : ""}>{n2(m.opening)}</td>
            <td><span className="chg plus">+ {n2(m.credit)}</span></td><td>{m.used ? <span className="chg minus">- {n2(m.used)}</span> : <span className="muted">0</span>}</td>
            <td className={m.closing < 0 ? "neg" : ""}><b>{n2(m.closing)}</b></td></tr>
        ))}
        <tr style={{ background: "var(--line2)" }}><td><b>Total</b></td><td /><td><b>+ {n2(tot[0])}</b></td><td><b>- {n2(tot[1])}</b></td><td><b className={tot[0] - tot[1] < 0 ? "neg" : ""}>{n2(tot[0] - tot[1])}</b></td></tr>
      </tbody></table>
    );
  } else {
    body = <div className="modal-b" style={{ fontSize: 13, lineHeight: 1.65 }}><PolicyBody text={det.policy} earned={d.earned} /></div>;
  }
  return (
    <Modal open={open} onClose={onClose} wide title={<>{d.title} <span className="muted" style={{ fontSize: 13 }}>· {d.who}</span></>}>
      <div className="hist-top">
        <div className="segbtn">{tabs.map(([k, l]) => <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div className="hist-sum">{det.sum.map((s) => <div key={s.k}><span>{s.k}</span><b className={s.neg ? "neg" : ""}>{s.v}</b></div>)}</div>
      </div>
      <div>{body}</div>
    </Modal>
  );
}

function PolicyBody({ text, earned }: { text: string; earned: boolean }) {
  return (
    <>
      <p style={{ marginTop: 0 }}>{text}</p>
      {earned ? (
        <>
          <table className="grid"><thead><tr><th>Attendance remark</th><th className="num">Deduction</th></tr></thead><tbody>
            <tr><td>Absent / Leave</td><td className="num">1 day</td></tr><tr><td>First half / Second half</td><td className="num">0.5 day</td></tr>
            <tr><td>Present / WFH / Holiday / Cosec issue</td><td className="num">0</td></tr></tbody></table>
          <p>Annual quota is prorated till December — joined 1 Jul → 15 days, joined 1 Oct → 7.5 days.</p>
        </>
      ) : null}
    </>
  );
}

/** "Leave Policy Explanation" link + modal (Apps Script openPolicy). */
export function PolicyLink({ items }: { items: { name: string; policy: string; earned: boolean }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="link" id="policyBtn" style={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>Leave Policy Explanation</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Leave Policy Explanation">
        <div className="modal-b" style={{ display: "flex", flexDirection: "column", gap: 14, fontSize: 13, lineHeight: 1.6 }}>
          {items.map((it) => (
            <div key={it.name}><b>{it.name}</b><div style={{ marginTop: 6 }}><PolicyBody text={it.policy} earned={it.earned} /></div></div>
          ))}
        </div>
      </Modal>
    </>
  );
}
