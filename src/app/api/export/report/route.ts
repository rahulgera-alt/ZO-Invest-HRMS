import { getViewer } from "@/lib/auth/current";
import { audit } from "@/lib/audit";
import { range } from "@/lib/time-dash";
import { reportByKey, toCsv } from "@/lib/reports";

/** Download any Time Attend report as CSV (opens in Excel / Google Sheets). HR/admin only. */
export async function GET(req: Request) {
  const v = await getViewer();
  if (!v?.isPeopleAdmin) return new Response("Forbidden", { status: 403 });
  const sp = new URL(req.url).searchParams;
  const rep = reportByKey(sp.get("key") ?? "");
  if (!rep) return new Response("Unknown report", { status: 404 });
  const { from, to } = range(sp.get("from") ?? undefined, sp.get("to") ?? undefined, 366);
  const table = await rep.run(from, to);
  await audit({ actorId: v.id, actorLabel: v.name }, "EXPORT", "report", rep.key, `Downloaded ${rep.name}${rep.range ? ` (${from} to ${to})` : ""}`);
  const name = `${rep.key}${rep.range ? `_${from}_${to}` : ""}.csv`;
  return new Response(toCsv(table), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
