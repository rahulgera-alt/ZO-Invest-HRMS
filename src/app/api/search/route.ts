import { getViewer } from "@/lib/auth/current";
import { listPeople } from "@/lib/people";

/** Top-bar search: people the viewer may see (same rules as the directory). */
export async function GET(req: Request) {
  const v = await getViewer();
  if (!v) return new Response("Unauthorized", { status: 401 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 1) return Response.json({ people: [] });
  const people = (await listPeople(v, { q })).slice(0, 8)
    .map((p) => ({ id: p.id, name: p.name, code: p.code, title: p.designation, dept: p.department }));
  return Response.json({ people }, { headers: { "Cache-Control": "no-store" } });
}
