import "server-only";
import { backendJson } from "@/lib/backend";
import { getCoreState } from "@/lib/api-store";
import { fromDMY, normTime } from "@/lib/dates";

export type CosecRow = { userId: string; userName: string; date: string; punches: string[] };

export function parseCosecDaily(text: string): CosecRow[] {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter((l) => l && l !== "<EOT>");
  if (lines.length < 2) return [];
  const head = lines[0].split("|").map((h) => h.trim().toLowerCase().replace(/\s+/g, ""));
  const iUser = head.indexOf("userid"), iName = head.indexOf("username"), iDate = head.indexOf("processdate");
  const punchCols = head.map((h, i) => (/^punch\d+$/.test(h) ? i : -1)).filter((i) => i >= 0);
  if (iUser < 0 || iDate < 0) throw new Error("COSEC response is missing UserID or ProcessDate columns.");
  const out: CosecRow[] = [];
  for (const line of lines.slice(1)) {
    const c = line.split("|");
    const date = fromDMY((c[iDate] || "").trim());
    if (!date) continue;
    const punches = punchCols.map((i) => normTime((c[i] || "").trim().split(" ").at(-1))).filter((x): x is string => !!x);
    out.push({ userId: (c[iUser] || "").trim(), userName: iName >= 0 ? (c[iName] || "").trim() : "", date, punches });
  }
  return out;
}

export async function applyCosecRows(rows: CosecRow[]) {
  const { employees } = await getCoreState();
  const byBio = new Map(employees.filter((e) => e.biometricId).map((e) => [e.biometricId!, e]));
  const byName = new Map(employees.map((e) => [e.displayName.toLowerCase(), e]));
  const stats = { received: rows.length, written: 0, skippedLocked: 0, unmatched: [] as string[] };
  for (const r of rows) {
    const emp = byBio.get(r.userId) ?? (r.userName ? byName.get(r.userName.toLowerCase()) : undefined);
    if (!emp) { if (!stats.unmatched.includes(r.userName || r.userId)) stats.unmatched.push(r.userName || r.userId); continue; }
    if (!r.punches.length) continue;
    const sorted = [...r.punches].sort();
    await backendJson("PUT", "/api/hrms/attendance/days", {
      employeeId: emp.id, date: r.date, firstIn: sorted[0], lastOut: sorted.length > 1 ? sorted.at(-1) : null,
      punches: sorted.map((p, i) => [p, i % 2 === 0 ? "IN" : "OUT", "COSEC"]), remark: sorted.length > 1 ? "Present" : "Missing OUT", source: "cosec",
    });
    stats.written++;
  }
  return stats;
}
