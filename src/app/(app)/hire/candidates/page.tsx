import Link from "next/link";
import { requireViewer } from "@/lib/auth/current";
import { canSeeJob, getHireSettings, isHireAdmin, listApplications, listJobs } from "@/lib/hire";
import { ARCHIVED, HIRED, PREBOARDING } from "@/lib/hire-rules";
import { fD } from "@/lib/fmt";
import { QuerySearch, QuerySelect } from "@/components/time/dash-filters";
import { CandidateList } from "@/components/hire/hire-ui";

export const metadata = { title: "Hire · Candidates" };

const TABS = [["my", "My candidates"], ["all", "All candidates"], ["pool", "Talent Pool"], ["archived", "Archived"], ["duplicates", "Duplicates"]] as const;
type SP = { tab?: string; job?: string; stage?: string; source?: string; q?: string; review?: string };

export default async function Candidates({ searchParams }: { searchParams: Promise<SP> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const [jobs, apps, s] = await Promise.all([listJobs(), listApplications(), getHireSettings()]);
  const visible = new Map(jobs.filter((j) => canSeeJob(v, j.j)).map((j) => [j.j.id, j.j]));
  const mineOnly = !isHireAdmin(v);
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? (mineOnly ? "all" : "my");
  const q = (sp.q ?? "").toLowerCase();
  const key = (e: string, p: string | null) => [e.toLowerCase(), (p ?? "").replace(/\D/g, "").slice(-10)];
  const seen = new Map<string, number>();
  for (const { a } of apps) for (const k of key(a.email, a.phone)) if (k && k.length >= 5) seen.set(k, (seen.get(k) ?? 0) + 1);
  const isDup = (a: { email: string; phone: string | null }) => key(a.email, a.phone).some((k) => k.length >= 5 && (seen.get(k) ?? 0) > 1);
  const rows = apps.filter(({ a }) => visible.has(a.jobId)
    && (tab === "my" ? a.ownerId === v.id && ![ARCHIVED, HIRED].includes(a.stage)
      : tab === "pool" ? !!a.talentPool : tab === "archived" ? a.stage === ARCHIVED : tab === "duplicates" ? isDup(a) : true)
    && (!sp.job || String(a.jobId) === sp.job) && (!sp.stage || a.stage === sp.stage) && (!sp.source || a.source === sp.source)
    && (!sp.review || a.stage === visible.get(a.jobId)?.stages[0])
    && (!q || `${a.firstName} ${a.lastName} ${a.email} ${a.phone ?? ""}`.toLowerCase().includes(q)));
  const stages = [...new Set([...jobs.flatMap((j) => j.j.stages), PREBOARDING, HIRED, ARCHIVED])];
  return (
    <>
      <div className="ta-sub">{TABS.map(([k, l]) => <Link key={k} href={`/hire/candidates?tab=${k}`} className={k === tab ? "on" : ""}>{l}</Link>)}</div>
      <div className="ta-head"><h2>{TABS.find(([k]) => k === tab)![1]} <span className="muted">({rows.length})</span></h2>
        <div className="ta-head-r">
          <QuerySelect name="job" label="Job" allLabel="All jobs" options={[...visible.values()].map((j) => ({ value: String(j.id), label: j.title }))} />
          <QuerySelect name="stage" label="Stage" allLabel="Any stage" options={stages.map((x) => ({ value: x, label: x }))} />
          <QuerySelect name="source" label="Source" allLabel="Any source" options={s.sources.map((x) => ({ value: x, label: x }))} />
          <QuerySearch placeholder="Name, email or phone" />
        </div></div>
      {tab === "duplicates" ? <p className="muted small">Same email or phone in more than one application. Open each to decide which to keep and archive the other with “Duplicate profile”.</p> : null}
      <CandidateList showJob reasons={s.archiveReasons} rows={rows.map(({ a, job }) => ({ id: a.id, name: `${a.firstName} ${a.lastName}`, email: a.email, job, stage: a.stage, source: a.source, since: fD(a.stageAt.toISOString().slice(0, 10)), pool: !!a.talentPool, reason: a.archiveReason }))} />
    </>
  );
}
