import Link from "next/link";
import { requireViewer } from "@/lib/auth/current";
import { listPeople, type PersonCard } from "@/lib/people";
import { Avatar } from "@/components/ui";

export const metadata = { title: "Org chart" };

export default async function TreePage() {
  const v = await requireViewer();
  const people = await listPeople(v);
  const ids = new Set(people.map((p) => p.id));
  const kids = new Map<number | null, PersonCard[]>();
  for (const p of people) {
    const parent = p.managerId && ids.has(p.managerId) ? p.managerId : null;
    kids.set(parent, [...(kids.get(parent) ?? []), p]);
  }

  const Branch = ({ parent, depth }: { parent: number | null; depth: number }) => {
    const list = kids.get(parent);
    if (!list?.length || depth > 20) return null;
    return (
      <ul>
        {list.map((p) => (
          <li key={p.id}>
            <Link href={`/people/${p.id}`} className={`node ${p.id === v.id ? "me" : ""}`}>
              <Avatar name={p.name} size="sm" />
              <span>
                <b style={{ fontWeight: 600, display: "block" }}>{p.name}</b>
                <span className="muted small">{p.designation || p.department || p.code}{kids.get(p.id)?.length ? ` · ${kids.get(p.id)!.length} report${kids.get(p.id)!.length > 1 ? "s" : ""}` : ""}</span>
              </span>
            </Link>
            <Branch parent={p.id} depth={depth + 1} />
          </li>
        ))}
      </ul>
    );
  };

  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Org chart <small>{people.length} people · click anyone to open their profile</small></div>
      <div className="card card-b tree" style={{ overflowX: "auto" }}>
        <Branch parent={null} depth={0} />
      </div>
    </>
  );
}
