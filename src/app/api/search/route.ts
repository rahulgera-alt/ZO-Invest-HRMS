import { getViewer } from "@/lib/auth/current";
import { listPeople } from "@/lib/people";

/**
 * Top-bar search: everyone the viewer may see in the directory (same rules), in one small list.
 * The box loads this once when you click into it and filters on your device, so typing is instant.
 */
export async function GET() {
  const v = await getViewer();
  if (!v) return Response.json({ error: "signed-out" }, { status: 401 });
  const people = (await listPeople(v)).slice(0, 2000)
    .map((p) => ({ id: p.id, name: p.name, code: p.code, title: p.designation, dept: p.department, email: p.email, loc: p.location,
      // Mobile follows the profile rules: only HR/admin, the person themself and their manager see it.
      phone: "phone" in p ? p.phone : null }));
  return Response.json({ people }, { headers: { "Cache-Control": "private, no-store" } });
}
