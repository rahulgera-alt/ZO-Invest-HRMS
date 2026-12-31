import { getCoreState } from "@/lib/api-store";
import { getViewer } from "@/lib/auth/current";
import { buildDays, KIND_LABEL } from "@/lib/attendance";
import { audit } from "@/lib/audit";
import { hm, monthEnd, monthStart, todayIST } from "@/lib/dates";

const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const v = await getViewer();
  if (!v?.isPeopleAdmin) return new Response("Forbidden", { status: 403 });
  const m = new URL(req.url).searchParams.get("m") ?? todayIST().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m)) return new Response("Bad month", { status: 400 });
  const { employees } = await getCoreState();
  const people = employees.filter((e) => e.status !== "exited").sort((a, b) => a.code.localeCompare(b.code));
  const today = todayIST();
  const end = monthEnd(m) > today ? today : monthEnd(m);
  const lines = [["Code", "Name", "Date", "Day", "Status", "In", "Out", "Hours", "Late (min)", "Leave", "Remark", "Source"].join(",")];
  for (const p of people) {
    const start = p.dateOfJoining && p.dateOfJoining > monthStart(m) ? p.dateOfJoining : monthStart(m);
    if (start > end) continue;
    const rows = (await buildDays(p.id, start, end)).reverse();
    for (const r of rows) {
      lines.push([p.code, p.displayName, r.date, r.dow, KIND_LABEL[r.kind], r.firstIn ?? "", r.lastOut ?? "", r.grossMin ? hm(r.grossMin) : "", r.lateMin || "",
        r.leave ? `${r.leave.code} ${r.leave.portion}` : "", r.remark, r.source].map(cell).join(","));
    }
  }
  await audit({ actorId: v.id, actorLabel: v.name }, "EXPORT", "attendance", m, `Exported attendance for ${m}`);
  return new Response("\uFEFF" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="attendance-${m}.csv"`, "Cache-Control": "no-store" },
  });
}
