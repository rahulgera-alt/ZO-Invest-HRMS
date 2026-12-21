import Link from "next/link";
import { listCandidates } from "@/lib/onboarding";
import { STAGE } from "@/lib/onboarding-rules";
import { QuerySelect } from "@/components/time/dash-filters";
import { BgvButton } from "@/components/hire/hire-ui";
import { BGV_LABEL } from "@/lib/hire-rules";

export const metadata = { title: "Onboarding · Background verification" };
const ist = (s?: string) => (s ? new Date(s).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }) : "—");

/** Background checks for candidates in preboarding and recent hires. */
export default async function Bgv({ searchParams }: { searchParams: Promise<{ st?: string }> }) {
  const sp = await searchParams;
  const rows = (await listCandidates()).filter(({ c }) => c.stage !== "archived" && c.stage !== "offer_declined");
  const st = (x: (typeof rows)[number]) => x.c.bgv?.status ?? "not_started";
  const list = rows.filter((x) => !sp.st || st(x) === sp.st);
  return (
    <>
      <div className="ta-head"><h2>Background verification</h2>
        <div className="ta-head-r"><QuerySelect name="st" label="Status" allLabel="Any status" options={Object.entries(BGV_LABEL).map(([value, [label]]) => ({ value, label }))} /></div></div>
      <div className="ex-kpis">{Object.entries(BGV_LABEL).map(([k, [l]]) => <Link key={k} href={`/org/onboarding/bgv?st=${k}`} className="card ex-kpi"><span>{l}</span><b style={k === "discrepancy" && rows.some((x) => st(x) === k) ? { color: "var(--bad)" } : undefined}>{rows.filter((x) => st(x) === k).length}</b></Link>)}</div>
      <section className="card scroll-x" style={{ marginTop: 16 }}><table className="grid"><thead><tr><th>Candidate</th><th>Job</th><th>Stage</th><th>Verification</th><th>Agency</th><th>Note</th><th>Updated</th><th /></tr></thead><tbody>
        {list.map(({ c, dept }) => (
          <tr key={c.id}><td><Link href={`/org/onboarding/candidates/${c.id}`}><b>{c.firstName} {c.lastName}</b></Link><div className="muted small">{c.email}</div></td><td>{c.designation ?? "—"}<div className="muted small">{dept ?? ""}</div></td>
            <td><span className={`pill ${STAGE[c.stage][1]}`}>{STAGE[c.stage][0]}</span></td><td><span className={`pill ${BGV_LABEL[c.bgv?.status ?? "not_started"][1]}`}>{BGV_LABEL[c.bgv?.status ?? "not_started"][0]}</span></td>
            <td>{c.bgv?.agency ?? "—"}</td><td className="small">{c.bgv?.note ?? "—"}</td><td>{ist(c.bgv?.updatedAt)}</td><td><BgvButton candidateId={c.id} value={c.bgv} /></td></tr>
        ))}
        {!list.length ? <tr><td colSpan={8} className="empty">No candidates here.</td></tr> : null}
      </tbody></table></section>
    </>
  );
}
