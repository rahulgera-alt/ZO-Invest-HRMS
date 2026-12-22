import Link from "next/link";
import { requireViewer } from "@/lib/auth/current";
import { canSeeJob, getHireSettings, isHireAdmin, listApplications, listJobs } from "@/lib/hire";
import { ARCHIVED, HIRED, PREBOARDING } from "@/lib/hire-rules";
import { fD } from "@/lib/fmt";
import { QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { CandidateList } from "@/components/hire/hire-ui";
import { ArchivedList } from "@/components/hire/job-ui";
import { Art, Head, HireEmpty, SideList } from "@/components/hire/parts";

export const metadata = { title: "Hire · Candidates" };

const TABS = ["my", "all", "pool", "archived", "duplicates"] as const;
type SP = { tab?: string; job?: string; stage?: string; source?: string; reason?: string; owner?: string; pool?: string; company?: string; tag?: string; from?: string; to?: string; notice?: string; active?: string; q?: string; review?: string };
const iso = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Keka's Candidates: My, All (left-hand filters), Talent Pool, Archived (rollback) and Duplicates. */
export default async function Candidates({ searchParams }: { searchParams: Promise<SP> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const admin = isHireAdmin(v);
  const [jobs, every, s] = await Promise.all([listJobs(), listApplications(), getHireSettings()]);
  const visible = jobs.filter((j) => canSeeJob(v, j.j));
  const byId = new Map(visible.map((j) => [j.j.id, j.j]));
  const apps = every.filter(({ a }) => byId.has(a.jobId));
  const tab = TABS.find((k) => k === sp.tab) ?? "my";
  const q = (sp.q ?? "").trim().toLowerCase();
  type A = (typeof apps)[number];
  const text = ({ a }: A) => !q || `${a.firstName} ${a.lastName} ${a.email} ${a.phone ?? ""}`.toLowerCase().includes(q);
  const live = ({ a }: A) => ![ARCHIVED, HIRED].includes(a.stage);
  const row = ({ a, job }: A) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, email: a.email, job, stage: a.stage, source: a.source, since: fD(iso(a.stageAt)), pool: !!a.talentPool, reason: a.archiveReason });
  const table = (list: A[]) => <CandidateList showJob reasons={s.archiveReasons} rows={list.map(row)} />;

  if (tab === "my") {
    const active = visible.filter((j) => ["open", "on_hold"].includes(j.j.status) && (!admin || j.j.recruiterId === v.id || j.j.hiringManagerId === v.id || j.j.team.includes(v.id)));
    const ids = new Set(active.map((j) => j.j.id));
    const list = apps.filter((x) => live(x) && (x.a.ownerId === v.id || ids.has(x.a.jobId)) && (!sp.job || String(x.a.jobId) === sp.job) && text(x));
    return (
      <>
        <Head title="My candidates" sub="You can access active candidates across all your jobs from here">{admin ? <Link className="btn pri" href="/hire/candidates/new">+ Add Candidate</Link> : null}</Head>
        <div className="kq-split">
          <SideList label="My candidates" groups={[
            { items: [{ href: "/hire/candidates?tab=my", label: "My candidates", on: !sp.job }, { href: "/hire/interviews", label: "Upcoming interviews" }, { href: "/hire/interviews#pending", label: "Pending feedback" }] },
            { title: "Your active jobs", items: active.map((j) => ({ href: `/hire/candidates?tab=my&job=${j.j.id}`, label: `${j.j.title} (${j.active})`, on: sp.job === String(j.j.id) })) },
          ]} />
          <div>{list.length ? table(list) : <section className="card">{active.length ? <HireEmpty title="No candidates here" sub="There are no active candidates in your jobs" /> : <HireEmpty title="You are not a recruiter for any job" sub="Please add yourself as a recruiter to any job to see the data here" />}</section>}</div>
        </div>
      </>
    );
  }

  if (tab === "all") {
    const owners = [...new Map(jobs.filter((j) => j.j.recruiterId && j.rec).map((j) => [String(j.j.recruiterId), j.rec!])).entries()];
    const stages = [...new Set([...visible.flatMap((j) => j.j.stages), PREBOARDING, HIRED, ARCHIVED])];
    const tags = [...new Set(apps.flatMap(({ a }) => a.tags))].sort();
    const picked = (["job", "stage", "source", "reason", "owner", "pool", "company", "tag", "from", "to", "notice", "q", "review"] as const).some((k) => sp[k]);
    const applied = picked || sp.active !== undefined;
    const list = apps.filter((x) => { const { a } = x; return text(x) && (sp.active !== "1" || (live(x) && ["open", "on_hold"].includes(byId.get(a.jobId)!.status)))
      && (!sp.job || String(a.jobId) === sp.job) && (!sp.stage || a.stage === sp.stage) && (!sp.source || a.source === sp.source) && (!sp.reason || a.archiveReason === sp.reason)
      && (!sp.owner || String(a.ownerId) === sp.owner) && (!sp.pool || !!a.talentPool) && (!sp.company || (a.currentCompany ?? "").toLowerCase().includes(sp.company.trim().toLowerCase())) && (!sp.tag || a.tags.includes(sp.tag))
      && (!sp.from || iso(a.createdAt) >= sp.from) && (!sp.to || iso(a.createdAt) <= sp.to) && (!sp.notice || (a.noticeDays != null && a.noticeDays <= Number(sp.notice)))
      && (!sp.review || a.stage === byId.get(a.jobId)?.stages[0]); });
    const F = (name: keyof SP, label: string, opts: (string | [string, string])[]) => <details key={name} open={!!sp[name]}><summary>{label}<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m6 9 6 6 6-6" /></svg></summary><select className="inp" name={name} aria-label={label} defaultValue={sp[name] ?? ""}><option value="">Any</option>{opts.map((o) => (typeof o === "string" ? <option key={o}>{o}</option> : <option key={o[0]} value={o[0]}>{o[1]}</option>))}</select></details>;
    const D = (label: string, on: boolean, body: React.ReactNode) => <details open={on}><summary>{label}<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m6 9 6 6 6-6" /></svg></summary>{body}</details>;
    return (
      <>
        <Head title="All candidates" sub="You can view all the candidates who are currently part of job, talent pool or are archived." />
        <form className="kq-split kq-adv" action="/hire/candidates" key={JSON.stringify(sp)}>
          <input type="hidden" name="tab" value="all" />
          <aside className="kq-side"><div className="card kq-fl"><h4>Filters</h4>
            <label className="kq-tog2"><input type="checkbox" name="active" value="1" defaultChecked={!applied || sp.active === "1"} />Active candidates only</label><p>Shows the list of active candidates who are part of active jobs</p>
            {F("job", "Job Title", visible.map((j) => [String(j.j.id), j.j.title]))}{F("stage", "Candidate Stage", stages)}{F("reason", "Archived Reasons", s.archiveReasons)}{F("pool", "Talent Pool", [["1", "In the talent pool"]])}{F("source", "Source", s.sources)}{F("owner", "Profile Owner", owners)}
            {D("Application Date", !!(sp.from || sp.to), <><input className="inp" type="date" name="from" aria-label="Applied from" defaultValue={sp.from} /><input className="inp" type="date" name="to" aria-label="Applied to" defaultValue={sp.to} /></>)}
            {D("Previous Company", !!sp.company, <input className="inp" name="company" aria-label="Company" placeholder="Company name" defaultValue={sp.company} />)}
            {D("Available To Join (in days)", !!sp.notice, <input className="inp" type="number" min={0} name="notice" aria-label="Notice period up to, in days" placeholder="Up to, in days" defaultValue={sp.notice} />)}
            {F("tag", "Tags", tags)}
            <div className="kq-ap"><button className="btn pri sm">Apply</button>{applied ? <Link className="btn out sm" href="/hire/candidates?tab=all">Clear</Link> : null}</div></div></aside>
          <div>
            <div className="card kq-sb"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.500-3.500" /></svg><input name="q" type="search" defaultValue={sp.q} placeholder="Search candidate by name, email or phone number" aria-label="Search candidate by name, email or phone number" /></div>
            {applied ? <><p className="muted" style={{ margin: "0 0 10px" }}>{list.length} candidate{list.length === 1 ? "" : "s"} found</p>{table(list)}</> : <section className="card kq-start"><div><h3>Search with advanced filters</h3><p>You can now find right candidates for all your needs</p><div><span>To get started,</span><b>Expand &amp; Apply filter from the left</b><i aria-hidden /></div></div><Art name="search" size={190} /></section>}
          </div>
        </form>
      </>
    );
  }

  if (tab === "pool") {
    const list = apps.filter((x) => x.a.talentPool && text(x));
    return (
      <div className="kq-split">
        <SideList label="Talent pools" groups={[{ title: "Your pools", items: [{ href: "/hire/candidates?tab=pool", label: `Talent Pool (${list.length})`, on: true }] }]} />
        <div>{list.length ? table(list) : <section className="card"><HireEmpty art="box" title="Manage the data of potential candidates who are not currently part of the active job" sub="Use “Add to Talent Pool” on a candidate to save them here and move them to a job quickly" /></section>}</div>
      </div>
    );
  }

  if (tab === "archived") {
    const list = apps.filter((x) => { const { a } = x; return a.stage === ARCHIVED && text(x) && (!sp.job || String(a.jobId) === sp.job) && (!sp.reason || a.archiveReason === sp.reason) && (!sp.source || a.source === sp.source) && (!sp.tag || a.tags.includes(sp.tag)); });
    const arch = apps.filter(({ a }) => a.stage === ARCHIVED);
    return (
      <>
        <Head title="Archived candidates" sub="These are the candidates who are archived from all jobs" />
        <div className="card kq-filters"><div className="kq-sel">
          <QuerySelect name="job" label="Archived From" allLabel="Archived From" options={[...new Map(arch.map((x) => [String(x.a.jobId), x.job])).entries()].map(([value, label]) => ({ value, label }))} />
          <QuerySelect name="reason" label="Archive Reason" allLabel="Archive Reason" options={s.archiveReasons.map((x) => ({ value: x, label: x }))} />
          <QuerySelect name="source" label="Source" allLabel="Source" options={s.sources.map((x) => ({ value: x, label: x }))} />
          <QuerySelect name="tag" label="Tags" allLabel="Tags" options={[...new Set(arch.flatMap(({ a }) => a.tags))].map((x) => ({ value: x, label: x }))} />
        </div><QuerySearch placeholder="Search" />
          <ArchivedList rows={list.map(({ a, job }) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, email: a.email, phone: a.phone ?? "", job, reason: a.archiveReason ?? "—", at: fD(iso(a.stageAt)), pool: !!a.talentPool }))} /></div>
      </>
    );
  }

  const key = (e: string, p: string | null) => [e.toLowerCase(), (p ?? "").replace(/\D/g, "").slice(-10)].filter((k) => k.length >= 5);
  const seen = new Map<string, number>();
  for (const { a } of every) for (const k of key(a.email, a.phone)) seen.set(k, (seen.get(k) ?? 0) + 1);
  const dups = apps.filter((x) => key(x.a.email, x.a.phone).some((k) => (seen.get(k) ?? 0) > 1) && text(x));
  return (
    <>
      <Head title="Duplicate Profiles" sub="The same email or phone in more than one application. Keep one and archive the other as “Duplicate profile”." />
      {dups.length ? table(dups) : <section className="card"><HireEmpty art="star" title="There are no duplicate profiles at the moment" /></section>}
    </>
  );
}
