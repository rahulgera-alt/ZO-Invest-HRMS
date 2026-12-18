import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import { policyFor } from "@/lib/time-policy";
import { fromDMY, normTime } from "@/lib/dates";

/**
 * Parses COSEC Web API v2 "attendance-daily" output (pipe-delimited, header row, ends with <EOT>):
 *   UserID|UserName|ProcessDate|Punch1|Punch2|...|WorkTime
 * Punch values look like "02/01/2018 22:23:38". Header names are matched case-insensitively.
 */
export type CosecRow = { userId: string; userName: string; date: string; punches: string[] };

export function parseCosecDaily(text: string): CosecRow[] {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter((l) => l && l !== "<EOT>");
  if (lines.length < 2) return [];
  const head = lines[0].split("|").map((h) => h.trim().toLowerCase().replace(/\s+/g, ""));
  const col = (n: string) => head.indexOf(n);
  const iUser = col("userid"), iName = col("username"), iDate = col("processdate");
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

/**
 * Writes COSEC rows into attendance_days.
 * - Matches employees by biometricId, then by exact display name (and remembers the id for next time).
 * - Never touches days an admin regularized (locked) and keeps WFH/leave remarks.
 * - Punch1 = first in, last punch = last out; punches alternate IN/OUT.
 */
export async function applyCosecRows(rows: CosecRow[]) {
  const db = await getDb();
  const emps = await db.select().from(t.employees);
  const byBio = new Map(emps.filter((e) => e.biometricId).map((e) => [e.biometricId!, e]));
  const byName = new Map(emps.map((e) => [e.displayName.toLowerCase(), e]));
  const stats = { received: rows.length, written: 0, skippedLocked: 0, unmatched: [] as string[] };

  for (const r of rows) {
    let emp = byBio.get(r.userId);
    if (!emp && r.userName) {
      emp = byName.get(r.userName.toLowerCase());
      if (emp && !emp.biometricId && r.userId) {
        await db.update(t.employees).set({ biometricId: r.userId }).where(eq(t.employees.id, emp.id));
        byBio.set(r.userId, emp);
      }
    }
    if (!emp) { if (!stats.unmatched.includes(r.userName || r.userId)) stats.unmatched.push(r.userName || r.userId); continue; }
    if (emp.dateOfJoining && r.date < emp.dateOfJoining) continue;
    if (!r.punches.length) continue;
    if (!(await policyFor(emp.id)).biometric) continue; // this person isn't tracked by the device

    const sorted = [...r.punches].sort();
    const punches = sorted.map((p, i) => [p, i % 2 === 0 ? "IN" : "OUT", "COSEC"] as [string, "IN" | "OUT", string]);
    const firstIn = sorted[0];
    const lastOut = sorted.length > 1 ? sorted.at(-1)! : null;

    const [cur] = await db.select().from(t.attendanceDays).where(and(eq(t.attendanceDays.employeeId, emp.id), eq(t.attendanceDays.date, r.date)));
    if (cur?.locked) { stats.skippedLocked++; continue; }
    const webPunches = (cur?.punches ?? []).filter((p) => p[2] === "Web" || p[2] === "Remote");
    const allPunches = [...punches, ...webPunches];
    const keepRemark = cur?.remark && !/^(present|missing in|missing out|cosec issue)$/i.test(cur.remark) ? cur.remark : null;
    const remark = keepRemark ?? (lastOut ? "Present" : "Missing OUT");
    if (cur) {
      await db.update(t.attendanceDays).set({ firstIn, lastOut, punches: allPunches, remark, source: "cosec", updatedAt: new Date() }).where(eq(t.attendanceDays.id, cur.id));
    } else {
      await db.insert(t.attendanceDays).values({ employeeId: emp.id, date: r.date, firstIn, lastOut, punches: allPunches, remark, source: "cosec" });
    }
    stats.written++;
  }

  await db.insert(t.settings).values({ key: "cosec_last_sync", value: { at: new Date().toISOString(), ...stats } })
    .onConflictDoUpdate({ target: t.settings.key, set: { value: sql`excluded.value`, updatedAt: new Date() } });
  return stats;
}
