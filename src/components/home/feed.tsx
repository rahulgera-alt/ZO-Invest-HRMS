"use client";
import { useFormAction } from "@/components/use-form";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { addComment, createPost, deletePost, toggleLike, vote, type FState } from "@/app/actions/feed";
import { BADGES } from "@/lib/feed-constants";
import type { FeedPost } from "@/lib/feed";
import { initials } from "@/lib/initials";
import { fD, MON } from "@/lib/fmt";
import { I } from "@/components/icons";
import { toast } from "@/components/toast";
import { Modal } from "@/components/time/modal";

const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hour${s < 7200 ? "" : "s"} ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} day${s < 172800 ? "" : "s"} ago`;
  if (s < 86400 * 365) return `${Math.floor(s / 86400 / 30)} month${s < 86400 * 60 ? "" : "s"} ago`;
  return `${Math.floor(s / 86400 / 365)} year${s < 86400 * 730 ? "" : "s"} ago`;
};
const fx = (r: FState) => { if (r?.error) toast(r.error, "err"); else if (r?.ok) toast(r.ok); };

/* ───────── Organization | Department switch ───────── */
export function FeedTabs({ scope, deptLabel }: { scope: "org" | "dept"; deptLabel: string | null }) {
  return (
    <div className="feed-tabs">
      <Link href="/" className={scope === "org" ? "on" : ""} scroll={false}>Organization</Link>
      {deptLabel ? <Link href="/?feed=dept" className={scope === "dept" ? "on" : ""} scroll={false}>{deptLabel}</Link> : null}
    </div>
  );
}

/* ───────── Post / Poll / Praise composer ───────── */
export function Composer({ scope, colleagues, me }: { scope: "org" | "dept"; colleagues: { id: number; name: string }[]; me: string }) {
  const [tab, setTab] = useState<"post" | "poll" | "praise">("post");
  const [n, setN] = useState(0);
  const [opts, setOpts] = useState(2);
  const [to, setTo] = useState<number[]>([]);
  const [badge, setBadge] = useState<string>(BADGES[0].key);
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useFormAction<FState>(async (prev, fd) => {
    const r = await createPost(prev, fd);
    if (r?.ok) { toast(r.ok); setN((x) => x + 1); setOpts(2); setTo([]); setOpen(false); setTab("post"); }
    return r;
  }, undefined);
  const placeholder = tab === "post" ? "Write your post here and mention your peers" : tab === "poll" ? "Ask a question…" : "Tell everyone what they did…";
  return (
    <div className="card composer">
      <div className="ctabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "post"} className={tab === "post" ? "on" : ""} onClick={() => setTab("post")}><span className="ci ci-post">✎</span>Post</button>
        <button type="button" role="tab" aria-selected={tab === "poll"} className={tab === "poll" ? "on" : ""} onClick={() => { setTab("poll"); setOpen(true); }}><span className="ci ci-poll">☰</span>Poll</button>
        <button type="button" role="tab" aria-selected={tab === "praise"} className={tab === "praise" ? "on" : ""} onClick={() => { setTab("praise"); setOpen(true); }}><span className="ci ci-praise">🏅</span>Praise</button>
      </div>
      <form key={`${tab}-${n}`} onSubmit={action} className="cbody" onFocus={() => setOpen(true)}>
        <input type="hidden" name="kind" value={tab} />
        <input type="hidden" name="scope" value={scope} />
        {tab === "praise" ? (
          <div className="praise-to">
            {to.map((id) => <span key={id} className="chipx">{colleagues.find((c) => c.id === id)?.name}<button type="button" aria-label="Remove" onClick={() => setTo(to.filter((x) => x !== id))}>×</button><input type="hidden" name="to" value={id} /></span>)}
            <select className="inp" aria-label="Who do you want to praise?" value="" onChange={(e) => { const id = Number(e.target.value); if (id && !to.includes(id)) setTo([...to, id]); }}>
              <option value="">{to.length ? "+ Add someone" : "Who do you want to praise?"}</option>
              {colleagues.filter((c) => !to.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        ) : null}
        <textarea name="body" className="ctext" placeholder={placeholder} aria-label={placeholder} maxLength={2000} rows={open ? 3 : 2} />
        {tab === "poll" ? (
          <div className="poll-opts">
            {Array.from({ length: opts }, (_, i) => <input key={i} className="inp" name="option" placeholder={`Option ${i + 1}`} maxLength={80} aria-label={`Option ${i + 1}`} />)}
            <div className="row">
              {opts < 5 ? <button type="button" className="linkbtn" onClick={() => setOpts(opts + 1)}>+ Add option</button> : null}
              <label className="muted small" style={{ marginLeft: "auto" }}>Closes in <select className="inp sm" name="days" defaultValue="7">{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} day{d > 1 ? "s" : ""}</option>)}</select></label>
            </div>
          </div>
        ) : null}
        {tab === "praise" ? (
          <div className="badges" role="radiogroup" aria-label="Badge">
            {BADGES.map((b) => (
              <label key={b.key} className={badge === b.key ? "on" : ""} style={{ ["--bc" as string]: b.color }}>
                <input type="radio" name="badge" value={b.key} checked={badge === b.key} onChange={() => setBadge(b.key)} /><span>{b.emoji}</span>{b.label}
              </label>
            ))}
          </div>
        ) : null}
        {open ? (
          <div className="cfoot">
            <span className="muted small">Posting as {me} to {scope === "dept" ? "your department" : "everyone"}</span>
            {state?.error ? <span className="er small" role="alert">{state.error}</span> : null}
            <button type="button" className="btn out sm" onClick={() => { setOpen(false); setTab("post"); }}>Cancel</button>
            <button className="btn pri sm" disabled={pending}>{pending ? "Posting…" : tab === "praise" ? "Praise" : "Post"}</button>
          </div>
        ) : null}
      </form>
    </div>
  );
}

/* ───────── Announcements ───────── */
export function Announcements({ items, canAdd, today }: { items: { id: number; title: string; body: string; until: string; by: string }[]; canAdd: boolean; today: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useFormAction<FState>(async (prev, fd) => {
    const r = await createPost(prev, fd);
    if (r?.ok) { toast(r.ok); setOpen(false); }
    return r;
  }, undefined);
  const [busy, start] = useTransition();
  return (
    <div className="card ann">
      <div className="ann-h">
        <span>{items.length ? `Announcements (${items.length})` : "No announcements"}</span>
        {canAdd ? <button type="button" className="plus" aria-label="New announcement" data-tip="New announcement" onClick={() => setOpen(true)}>+</button> : null}
      </div>
      {items.map((a) => (
        <div key={a.id} className="ann-i">
          <div className="ann-ic">📢</div>
          <div style={{ flex: 1 }}><b>{a.title}</b><p>{a.body}</p><small className="muted">{a.by} · until {fD(a.until)}</small></div>
          {canAdd ? <button type="button" className="x" aria-label="Remove announcement" disabled={busy} onClick={() => start(async () => { const fd = new FormData(); fd.set("id", String(a.id)); fx(await deletePost(fd)); })}>×</button> : null}
        </div>
      ))}
      <Modal open={open} onClose={() => setOpen(false)} title="New announcement" sub="Shown on everyone's Home page until the end date">
        <form onSubmit={action}>
          <input type="hidden" name="kind" value="announcement" /><input type="hidden" name="scope" value="org" />
          <div className="modal-b regf">
            <div><label htmlFor="an-t">Title <span className="req">*</span></label><input id="an-t" className="inp" name="title" maxLength={120} required autoFocus /></div>
            <div><label htmlFor="an-b">Message <span className="req">*</span></label><textarea id="an-b" className="inp" name="body" maxLength={2000} required /></div>
            <div><label htmlFor="an-e">Show until</label><input id="an-e" className="inp" type="date" name="expiresOn" min={today} /></div>
            <div className={`err ${state?.error ? "show" : ""}`} role="alert">{state?.error}</div>
          </div>
          <div className="drawer-f"><button type="button" className="btn out" onClick={() => setOpen(false)}>Cancel</button><button className="btn pri" disabled={pending}>{pending ? <span className="spinner" /> : "Publish"}</button></div>
        </form>
      </Modal>
    </div>
  );
}

/* ───────── Birthdays / Work anniversaries / New joinees ───────── */
type Cel = { id: number; name: string; days: number; date: string; years?: number };
export function Celebrations({ birthdays, anniversaries, joiners }: { birthdays: Cel[]; anniversaries: Cel[]; joiners: Cel[] }) {
  const [tab, setTab] = useState<"b" | "a" | "j">("b");
  const [open, setOpen] = useState(true);
  const lists = { b: birthdays, a: anniversaries, j: joiners };
  const list = lists[tab];
  const todayList = tab === "j" ? [] : list.filter((x) => x.days === 0);
  const upcoming = tab === "j" ? list : list.filter((x) => x.days > 0);
  const label = { b: ["Birthdays today", "Upcoming Birthdays", "No birthdays today."], a: ["Work anniversaries today", "Upcoming Work Anniversaries", "No work anniversaries today."], j: ["", "New joinees", "No new joinees in the last 45 days."] }[tab];
  const when = (c: Cel) => { const [, m, d] = c.date.split("-").map(Number); return `${d} ${tab === "j" ? MON[m - 1] : ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1]}`; };
  return (
    <div className="card cel">
      <div className="cel-tabs">
        <button type="button" className={tab === "b" ? "on" : ""} onClick={() => setTab("b")}><span className="ci" style={{ color: "#e06c6c" }}>🎂</span>{birthdays.filter((x) => x.days === 0).length} Birthdays</button>
        <button type="button" className={tab === "a" ? "on" : ""} onClick={() => setTab("a")}><span className="ci">🎉</span>{anniversaries.filter((x) => x.days === 0).length} Work Anniversaries</button>
        <button type="button" className={tab === "j" ? "on" : ""} onClick={() => setTab("j")}><span className="ci">👥</span>{joiners.length} New joinees</button>
        <button type="button" className="collapse" aria-label={open ? "Collapse" : "Expand"} aria-expanded={open} onClick={() => setOpen(!open)}><span style={{ display: "inline-block", transform: open ? "rotate(180deg)" : "none" }}><I.down /></span></button>
      </div>
      {open ? (
        <div className="cel-b">
          {tab !== "j" ? (
            <>
              <div className="cel-sub">{label[0]}</div>
              {todayList.length ? <div className="cel-people">{todayList.map((c) => <Person key={c.id} c={c} sub={tab === "a" ? `${c.years} year${c.years === 1 ? "" : "s"}` : "Today 🎉"} />)}</div>
                : <div className="cel-empty"><CakeArt /><span>{label[2]}</span></div>}
            </>
          ) : null}
          <div className="cel-sub" style={{ marginTop: tab === "j" ? 0 : 18 }}>{label[1]}</div>
          {upcoming.length ? <div className="cel-people">{upcoming.slice(0, 8).map((c) => <Person key={c.id} c={c} sub={tab === "a" ? `${when(c)} · ${c.years}y` : tab === "j" ? `Joined ${when(c)}` : when(c)} />)}</div>
            : <div className="muted small" style={{ padding: "6px 0 4px" }}>{tab === "j" ? label[2] : "Nothing in the next 30 days."}</div>}
        </div>
      ) : null}
    </div>
  );
}
function Person({ c, sub }: { c: Cel; sub: string }) {
  return <Link href={`/people/${c.id}`} className="cel-p"><span className="avatar lg">{initials(c.name)}</span><b>{c.name.length > 12 ? `${c.name.split(" ")[0].slice(0, 11)}…` : c.name}</b><small>{sub}</small></Link>;
}
function CakeArt() {
  return (
    <svg width="90" height="64" viewBox="0 0 90 64" aria-hidden="true">
      <ellipse cx="45" cy="58" rx="38" ry="3" fill="var(--line)" />
      <rect x="22" y="34" width="46" height="22" rx="3" fill="#dfe9f7" /><rect x="22" y="40" width="46" height="4" fill="#5b8fd6" /><rect x="22" y="49" width="46" height="3" fill="#5b8fd6" />
      <rect x="30" y="22" width="30" height="13" rx="2" fill="#eef3fb" /><rect x="30" y="27" width="30" height="3" fill="#5b8fd6" />
      <rect x="44" y="12" width="2.4" height="10" fill="#e06c6c" /><path d="M45.2 5c2 3 2 5 0 6.5-2-1.5-2-3.5 0-6.5z" fill="#f5b041" />
      <circle cx="68" cy="20" r="6" fill="none" stroke="var(--line)" /><circle cx="20" cy="24" r="4" fill="none" stroke="var(--line)" />
    </svg>
  );
}

/* ───────── Feed posts ───────── */
export function PostList({ posts, empty }: { posts: FeedPost[]; empty: string }) {
  if (!posts.length) return <div className="card feed-empty"><span>💬</span>{empty}</div>;
  return <>{posts.map((p) => <PostCard key={p.id} p={p} />)}</>;
}

function PostCard({ p }: { p: FeedPost }) {
  const [menu, setMenu] = useState(false);
  const [ck, setCk] = useState(0);
  const [showC, setShowC] = useState(p.comments.length > 0 && p.comments.length <= 2);
  const [busy, start] = useTransition();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menu]);
  const [cState, cAction, cPending] = useFormAction<FState>(async (prev, fd) => { const r = await addComment(prev, fd); if (r?.error) toast(r.error, "err"); else setCk((k) => k + 1); return r; }, undefined);
  const badge = BADGES.find((b) => b.key === p.badge);
  const verb = p.kind === "praise" ? <>praised {p.to?.map((x, i) => <span key={x.id}>{i ? (i === p.to!.length - 1 ? " and " : ", ") : ""}<Link href={`/people/${x.id}`}>{x.name}</Link></span>)}</> : p.kind === "poll" ? "created a poll" : "created a post";
  const total = p.options?.reduce((s, o) => s + o.votes, 0) ?? 0;
  const showResults = p.myVote != null || p.closed;
  return (
    <article className="card post">
      <header>
        <span className="avatar lg">{initials(p.author.name)}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="who"><Link href={`/people/${p.author.id}`}>{p.author.name}</Link> <span className="muted">{verb}</span></div>
          <small className="muted">{ago(p.at)}{p.dept ? ` · ${p.dept}` : ""}</small>
        </div>
        {p.canDelete ? (
          <div ref={ref} style={{ position: "relative" }}>
            <button type="button" className="dots" aria-label="Post actions" aria-expanded={menu} onClick={() => setMenu(!menu)}><I.dots /></button>
            <div className={`menu ${menu ? "show" : ""}`}><button type="button" className="danger" disabled={busy} onClick={() => start(async () => { setMenu(false); const fd = new FormData(); fd.set("id", String(p.id)); fx(await deletePost(fd)); })}>Delete post</button></div>
          </div>
        ) : null}
      </header>
      {p.kind === "praise" && badge ? (
        <div className="praise-card" style={{ ["--bc" as string]: badge.color }}>
          <div className="pb-emoji">{badge.emoji}</div>
          <div><b>{badge.label}</b><div className="pb-to">{p.to?.map((x) => x.name).join(", ")}</div></div>
          <div className="pb-avs">{p.to?.slice(0, 4).map((x) => <span key={x.id} className="avatar">{initials(x.name)}</span>)}</div>
        </div>
      ) : null}
      <div className="post-body">{p.body}</div>
      {p.kind === "poll" && p.options ? (
        <div className="poll">
          {p.options.map((o, i) => {
            const pct = total ? Math.round((o.votes / total) * 100) : 0;
            return showResults ? (
              <div key={i} className={`popt res ${p.myVote === i ? "mine" : ""}`}><i style={{ width: `${pct}%` }} /><span>{o.label}{p.myVote === i ? " ✓" : ""}</span><b>{pct}%</b></div>
            ) : (
              <button key={i} type="button" className="popt" disabled={busy} onClick={() => start(async () => { const fd = new FormData(); fd.set("id", String(p.id)); fd.set("option", String(i)); fx(await vote(fd)); })}>{o.label}</button>
            );
          })}
          <small className="muted">{total} vote{total === 1 ? "" : "s"} · {p.closed ? "Poll closed" : `Closes ${fD(p.closesOn!)}`}</small>
        </div>
      ) : null}
      <footer>
        <button type="button" className={p.liked ? "on" : ""} disabled={busy} onClick={() => start(async () => { const fd = new FormData(); fd.set("id", String(p.id)); await toggleLike(fd); })}>
          {p.liked ? "♥" : "♡"} {p.likes ? p.likes : ""} Like{p.likes === 1 || !p.likes ? "" : "s"}
        </button>
        <button type="button" onClick={() => setShowC(!showC)}>💬 {p.comments.length ? p.comments.length : ""} Comment{p.comments.length === 1 || !p.comments.length ? "" : "s"}</button>
      </footer>
      {showC ? (
        <div className="comments">
          {p.comments.map((c) => (
            <div key={c.id} className="cm"><span className="avatar sm">{initials(c.name)}</span><div><b>{c.name}</b> <small className="muted">{ago(c.at)}</small><p>{c.body}</p></div></div>
          ))}
          <form onSubmit={cAction} className="cm-new" key={ck}>
            <input type="hidden" name="id" value={p.id} />
            <input className="inp" name="body" placeholder="Write a comment…" aria-label="Write a comment" maxLength={1000} required />
            <button className="btn pri sm" disabled={cPending}>{cPending ? "…" : "Send"}</button>
          </form>
          {cState?.error ? <span className="er small">{cState.error}</span> : null}
        </div>
      ) : null}
    </article>
  );
}
