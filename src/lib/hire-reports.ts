import "server-only";
import { asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, t } from "@/db";
import { listApplications, listJobs } from "@/lib/hire";
import { ARCHIVED, HIRED, inr, JOB_STATUS, MODE, RECO, REQ_STATUS, VISIBILITY } from "@/lib/hire-rules";
import { STAGE } from "@/lib/onboarding-rules";
import { fD } from "@/lib/fmt";
import type { ReportDef } from "@/lib/reports";

const day = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "");
const inRange = (d: Date | null | undefined, from: string, to: string) => { const x = day(d); return !!x && x >= from && x <= to; };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "");

/** Keka's Hire reports: pipeline, sources, archive reasons, offers, time to hire, interviews, requisitions. */
export const HIRE_REPORTS: ReportDef[] = [
  {
    key: "hire-pipeline", name: "Job pipeline", category: "Hiring Reports", range: false,
    desc: "Every job with openings, hires, active candidates and how many sit in each stage.",
    run: async () => {
      const jobs = await listJobs();
      return { headers: ["Job ID", "Job", "Department", "Location", "Status", "Visibility", "Openings", "Hired", "Active candidates", "Archived", "Target date", "Stage breakdown"],
        rows: jobs.map((j) => [j.j.code, j.j.title, j.dept ?? "", j.loc ?? "", JOB_STATUS[j.j.status][0], VISIBILITY[j.j.visibility][0], j.j.openings, j.hired, j.active, j.archived,
          j.j.targetDate ? fD(j.j.targetDate) : "", Object.entries(j.byStage).filter(([s]) => s !== ARCHIVED && s !== HIRED).map(([s, n]) => `${s}: ${n}`).join("; ")]) };
    },
  },
  {
    key: "hire-candidates", name: "Candidates added", category: "Hiring Reports", range: true,
    desc: "Candidates added in the period with job, source, current stage and archive reason.",
    run: async (from, to) => {
      const apps = (await listApplications()).filter((x) => inRange(x.a.createdAt, from, to));
      return { headers: ["Candidate", "Email", "Phone", "Job ID", "Job", "Source", "Referred by", "Stage", "In stage since", "Archive reason", "Talent pool", "Added on"],
        rows: apps.map(({ a, job, jobCode, ref }) => [`${a.firstName} ${a.lastName}`.trim(), a.email, a.phone ?? "", jobCode, job, a.source, ref ?? "", a.stage, fD(day(a.stageAt)), a.archiveReason ?? "", a.talentPool ? "Yes" : "No", fD(day(a.createdAt))]) };
    },
  },
  {
    key: "hire-sources", name: "Source efficiency", category: "Hiring Reports", range: true,
    desc: "For candidates added in the period: how many each source brought, interviewed and hired.",
    run: async (from, to) => {
      const db = await getDb();
      const [apps, ivs] = await Promise.all([listApplications(), db.select({ a: t.interviews.applicationId }).from(t.interviews)]);
      const seen = new Set(ivs.map((x) => x.a));
      const m = new Map<string, number[]>();
      for (const { a } of apps.filter((x) => inRange(x.a.createdAt, from, to))) {
        const r = m.get(a.source) ?? [0, 0, 0, 0, 0];
        r[0]++; if (seen.has(a.id)) r[1]++; if (a.candidateId) r[2]++; if (a.stage === HIRED) r[3]++; if (a.stage === ARCHIVED) r[4]++;
        m.set(a.source, r);
      }
      return { headers: ["Source", "Candidates", "Interviewed", "Reached preboarding", "Hired", "Archived", "Hire rate"],
        rows: [...m.entries()].sort((a, b) => b[1][0] - a[1][0]).map(([s, r]) => [s, ...r, pct(r[3], r[0])]) };
    },
  },
  {
    key: "hire-archive-reasons", name: "Archive reasons", category: "Hiring Reports", range: true,
    desc: "Why candidates were archived in the period, by reason and job.",
    run: async (from, to) => {
      const apps = (await listApplications()).filter((x) => x.a.stage === ARCHIVED && inRange(x.a.stageAt, from, to));
      const m = new Map<string, number>();
      for (const x of apps) m.set(`${x.a.archiveReason ?? "No reason"}|${x.job}`, (m.get(`${x.a.archiveReason ?? "No reason"}|${x.job}`) ?? 0) + 1);
      return { headers: ["Reason", "Job", "Candidates", "Share"], rows: [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => [...k.split("|"), n, pct(n, apps.length)]) };
    },
  },
  {
    key: "hire-offers", name: "Offers", category: "Hiring Reports", range: true,
    desc: "Offers released in the period from Hire candidates, with CTC, joining date and outcome.",
    run: async (from, to) => {
      const db = await getDb();
      const rows = await db.select({ c: t.candidates, job: t.jobs.title, code: t.jobs.code }).from(t.candidates).innerJoin(t.jobs, eq(t.candidates.jobId, t.jobs.id)).orderBy(asc(t.candidates.offerReleasedAt));
      return { headers: ["Candidate", "Job ID", "Job", "CTC", "Joining date", "Offer released", "Outcome"],
        rows: rows.filter((x) => inRange(x.c.offerReleasedAt, from, to)).map(({ c, job, code }) => [`${c.firstName} ${c.lastName}`.trim(), code, job, inr(c.offer?.ctc), c.offer?.joiningDate ? fD(c.offer.joiningDate) : "", fD(day(c.offerReleasedAt)), STAGE[c.stage][0]]) };
    },
  },
  {
    key: "hire-time-to-hire", name: "Time to hire", category: "Hiring Reports", range: true,
    desc: "People hired in the period: days from being added to being hired, by job and source.",
    run: async (from, to) => {
      const apps = (await listApplications()).filter((x) => x.a.stage === HIRED && inRange(x.a.hiredAt, from, to));
      const rows = apps.map(({ a, job, jobCode }) => [`${a.firstName} ${a.lastName}`.trim(), jobCode, job, a.source, fD(day(a.createdAt)), fD(day(a.hiredAt)), Math.round((a.hiredAt!.getTime() - a.createdAt.getTime()) / 86400000)]);
      const avg = rows.length ? Math.round(rows.reduce((s, r) => s + Number(r[6]), 0) / rows.length) : 0;
      return { headers: ["Candidate", "Job ID", "Job", "Source", "Added on", "Hired on", "Days to hire"], rows: rows.length ? [...rows, ["Average", "", "", "", "", "", avg]] : [] };
    },
  },
  {
    key: "hire-interviews", name: "Interviews and feedback", category: "Hiring Reports", range: true,
    desc: "Interviews held in the period with interviewers, average rating and recommendations.",
    run: async (from, to) => {
      const db = await getDb();
      const [ivs, cards, people] = await Promise.all([
        db.select({ iv: t.interviews, a: t.applications, job: t.jobs.title }).from(t.interviews).innerJoin(t.applications, eq(t.interviews.applicationId, t.applications.id)).innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id)).orderBy(asc(t.interviews.startsAt)),
        db.select().from(t.scorecards), db.select({ id: t.employees.id, name: t.employees.displayName }).from(t.employees),
      ]);
      const nm = new Map(people.map((p) => [p.id, p.name]));
      return { headers: ["Date", "Candidate", "Job", "Round", "Mode", "Interviewers", "Status", "Scorecards", "Average rating", "Recommendations"],
        rows: ivs.filter((x) => inRange(x.iv.startsAt, from, to)).map(({ iv, a, job }) => {
          const cs = cards.filter((c) => c.interviewId === iv.id);
          const all = cs.flatMap((c) => Object.values(c.ratings));
          return [fD(day(iv.startsAt)), `${a.firstName} ${a.lastName}`.trim(), job, iv.stage, MODE[iv.mode], iv.interviewerIds.map((i) => nm.get(i) ?? "").join(", "), iv.status, `${cs.length}/${iv.interviewerIds.length}`,
            all.length ? (all.reduce((s, n) => s + n, 0) / all.length).toFixed(1) : "", cs.map((c) => `${nm.get(c.interviewerId) ?? ""}: ${RECO[c.recommendation][0]}`).join("; ")];
        }) };
    },
  },
  {
    key: "hire-requisitions", name: "Requisitions", category: "Hiring Reports", range: true,
    desc: "Requisitions raised in the period with openings, budget, approval and the job created.",
    run: async (from, to) => {
      const db = await getDb();
      const by = alias(t.employees, "by");
      const rows = await db.select({ r: t.requisitions, dept: t.departments.name, by: by.displayName, code: t.jobs.code }).from(t.requisitions)
        .leftJoin(t.departments, eq(t.requisitions.departmentId, t.departments.id)).leftJoin(by, eq(t.requisitions.requestedById, by.id)).leftJoin(t.jobs, eq(t.jobs.requisitionId, t.requisitions.id)).orderBy(asc(t.requisitions.createdAt));
      return { headers: ["#", "Title", "Department", "Type", "Openings", "Budget min", "Budget max", "Due", "Requested by", "Raised on", "Status", "Job"],
        rows: rows.filter((x) => inRange(x.r.createdAt, from, to)).map(({ r, dept, by: b, code }) => [r.id, r.title, dept ?? "", r.kind === "backfill" ? "Backfill" : "New", r.openings, r.budgetMin ?? "", r.budgetMax ?? "", fD(r.dueDate), b ?? "", fD(day(r.createdAt)), REQ_STATUS[r.status][0], code ?? ""]) };
    },
  },
];
