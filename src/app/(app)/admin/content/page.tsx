import { requirePeopleAdmin } from "@/lib/auth/current";
import { getContentState, getCoreState } from "@/lib/api-store";
import { quickLinksFor } from "@/lib/feed";
import { fD } from "@/lib/fmt";
import { QuickLinksAdmin, DocumentsAdmin } from "@/components/content-admin";

export const metadata = { title: "Home & documents" };

export default async function ContentAdmin() {
  await requirePeopleAdmin();
  const [links, { documents }, { employees }] = await Promise.all([
    quickLinksFor(true),
    getContentState(),
    getCoreState(),
  ]);
  const active = employees.filter((e) => e.status !== "exited");
  const activeIds = new Set(active.map((e) => e.id));
  const sorted = [...documents].sort((a, b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title));
  return (
    <>
      <div className="sec-title" style={{ marginTop: 0 }}>Home &amp; documents <small>Quick links on everyone&apos;s Home page, and the policies under Org → Documents</small></div>
      <QuickLinksAdmin links={links} />
      <div style={{ height: 20 }} />
      <DocumentsAdmin headcount={active.length} docs={sorted.map((d) => ({
        id: d.id, title: d.title, category: d.category, description: d.description, url: `/api/files/${d.fileId}`, requiresAck: !!d.requiresAck,
        active: !!d.active, acks: d.acks.filter((a) => activeIds.has(a.employeeId)).length, updated: fD(d.updatedAt.toISOString().slice(0, 10)),
      }))} />
    </>
  );
}
