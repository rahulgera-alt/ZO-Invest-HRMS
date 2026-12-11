import Link from "next/link";
import { requireViewer } from "@/lib/auth/current";
import { isPreviewing } from "@/lib/target";
import { listPeople, lookups } from "@/lib/people";
import { PersonLink, StatusTag, fmtDate } from "@/components/ui";

export const metadata = { title: "Employee directory" };

type SP = { q?: string; dept?: string; loc?: string; status?: string };

export default async function OrgPage({ searchParams }: { searchParams: Promise<SP> }) {
  const v = await requireViewer();
  const admin = v.isPeopleAdmin && !(await isPreviewing(v));
  const sp = await searchParams;
  const [people, lk] = await Promise.all([
    listPeople(v, { q: sp.q, departmentId: Number(sp.dept) || undefined, locationId: Number(sp.loc) || undefined, status: sp.status }),
    lookups(),
  ]);
  const exportQs = new URLSearchParams(Object.entries(sp).filter(([, x]) => x) as [string, string][]).toString();

  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Employee directory <small>{people.length} {people.length === 1 ? "person" : "people"}</small>
        <span className="right">{admin ? <><Link href="/admin/people/new" className="btn pri">Add employee</Link><a href={`/api/export/people${exportQs ? `?${exportQs}` : ""}`} className="btn out">Export CSV</a></> : null}</span></div>

      <form className="card card-b" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 16 }}>
        <div className="field" style={{ flex: "2 1 220px" }}>
          <label htmlFor="q">Search</label>
          <input className="inp" id="q" name="q" defaultValue={sp.q} placeholder="Name, code, email or title" />
        </div>
        <div className="field" style={{ flex: "1 1 150px" }}>
          <label htmlFor="dept">Department</label>
          <select className="inp" id="dept" name="dept" defaultValue={sp.dept ?? ""}>
            <option value="">All</option>
            {lk.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: "1 1 150px" }}>
          <label htmlFor="loc">Location</label>
          <select className="inp" id="loc" name="loc" defaultValue={sp.loc ?? ""}>
            <option value="">All</option>
            {lk.locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </div>
        {admin ? (
          <div className="field" style={{ flex: "1 1 150px" }}>
            <label htmlFor="status">Status</label>
            <select className="inp" id="status" name="status" defaultValue={sp.status ?? ""}>
              <option value="">Current employees</option>
              <option value="active">Active</option>
              <option value="probation">Probation</option>
              <option value="onboarding">Onboarding</option>
              <option value="notice">Notice period</option>
              <option value="exited">Exited</option>
            </select>
          </div>
        ) : null}
        <button className="btn pri">Apply</button>
        {Object.values(sp).some(Boolean) ? <Link href="/org" className="btn out">Clear</Link> : null}
      </form>

      <div className="card scroll-x">
        {people.length ? (
          <table className="grid">
            <thead><tr><th>Employee</th><th className="hide-sm">Code</th><th className="hide-sm">Department</th><th className="hide-sm">Reports to</th><th className="hide-sm">Joined</th><th>Status</th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td><PersonLink id={p.id} name={p.name} sub={p.designation || p.email} /></td>
                  <td className="hide-sm muted">{p.code}</td>
                  <td className="hide-sm">{p.department ?? "—"}<div className="muted small">{p.location}</div></td>
                  <td className="hide-sm">{p.managerId ? <Link href={`/people/${p.managerId}`}>{p.managerName}</Link> : <span className="faint">—</span>}</td>
                  <td className="hide-sm">{fmtDate(p.dateOfJoining)}</td>
                  <td><StatusTag status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="empty">No one matches those filters.</div>}
      </div>
    </>
  );
}
