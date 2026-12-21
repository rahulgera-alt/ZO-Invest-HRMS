import Link from "next/link";
import { inArray } from "drizzle-orm";
import { t } from "@/db";
import { listExits } from "@/lib/exits";
import { EXIT_STATUS } from "@/lib/exit-rules";
import { fD } from "@/lib/fmt";
import { PersonLink } from "@/components/ui";
import { exitAdmin } from "../shared";

export const metadata = { title: "Exits · Reverted" };

export default async function Reverted() {
  await exitAdmin();
  const rows = await listExits(inArray(t.exits.status, ["retained", "withdrawn"]));
  const ist = (d: Date | null) => d ? d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : null;
  return (
    <>
      <div className="ta-head"><h2>Reverted exits</h2><span className="muted">Resignations withdrawn by the employee, or not accepted and the employee retained.</span></div>
      <section className="card scroll-x">
        <table className="grid"><thead><tr><th>Employee</th><th>Exit type</th><th>Notice date</th><th>Reason</th><th>Outcome</th><th>On</th><th>Note</th><th /></tr></thead>
          <tbody>
            {rows.map(({ x, name, title }) => (
              <tr key={x.id}><td><PersonLink id={x.employeeId} name={name} sub={title} /></td><td>{x.type === "resignation" ? "Resignation" : "Termination"}</td><td>{fD(x.noticeDate)}</td><td>{x.reason}</td>
                <td><span className={`pill ${EXIT_STATUS[x.status][1]}`}>{EXIT_STATUS[x.status][0]}</span></td><td>{ist(x.closedAt) ? fD(ist(x.closedAt)!) : "—"}</td>
                <td style={{ whiteSpace: "normal", maxWidth: 280 }}>{x.reviewNote ?? x.closeNote}</td><td><Link href={`/org/exits/${x.id}`}>Details</Link></td></tr>
            ))}
            {!rows.length ? <tr><td colSpan={8} className="empty">No reverted exits.</td></tr> : null}
          </tbody></table>
      </section>
    </>
  );
}
