import { AttendanceDay } from "../models/Attendance";
import { Employee } from "../models/Employee";
import { Setting } from "../models/Settings";
import { fromDMY, normTime, timeToMinutes } from "../utils/dates";

export interface CosecRow {
  userId: string;
  userName: string;
  date: string;
  punches: string[];
}

export function parseCosecDaily(text: string): CosecRow[] {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && l !== "<EOT>");
  if (lines.length < 2) return [];
  const head = lines[0].split("|").map((h) => h.trim().toLowerCase().replace(/\s+/g, ""));
  const iUser = head.indexOf("userid");
  const iName = head.indexOf("username");
  const iDate = head.indexOf("processdate");
  const punchCols = head.map((h, i) => (/^punch\d+$/.test(h) ? i : -1)).filter((i) => i >= 0);
  if (iUser < 0 || iDate < 0) {
    throw new Error("COSEC response is missing UserID or ProcessDate columns.");
  }
  const out: CosecRow[] = [];
  for (const line of lines.slice(1)) {
    const c = line.split("|");
    const date = fromDMY((c[iDate] || "").trim());
    if (!date) continue;
    const punches = punchCols
      .map((i) => normTime((c[i] || "").trim().split(" ").at(-1)))
      .filter((x): x is string => Boolean(x));
    out.push({
      userId: (c[iUser] || "").trim(),
      userName: iName >= 0 ? (c[iName] || "").trim() : "",
      date,
      punches,
    });
  }
  return out;
}

export async function applyCosecRows(rows: CosecRow[]) {
  const emps = await Employee.find();
  const byBio = new Map(emps.filter((e) => e.cosecUserId).map((e) => [e.cosecUserId!, e]));
  const byName = new Map(emps.map((e) => [e.displayName.toLowerCase(), e]));
  const stats = { received: rows.length, written: 0, skippedLocked: 0, unmatched: [] as string[] };

  for (const r of rows) {
    let emp = byBio.get(r.userId);
    if (!emp && r.userName) {
      emp = byName.get(r.userName.toLowerCase());
      if (emp && !emp.cosecUserId && r.userId) {
        emp.cosecUserId = r.userId;
        await emp.save();
        byBio.set(r.userId, emp);
      }
    }
    if (!emp) {
      const label = r.userName || r.userId;
      if (!stats.unmatched.includes(label)) stats.unmatched.push(label);
      continue;
    }
    if (emp.joiningDate && r.date < emp.joiningDate.slice(0, 10)) continue;
    if (!r.punches.length) continue;

    const sorted = [...r.punches].sort();
    const punches: Array<[string, "IN" | "OUT", string]> = sorted.map((p, i) => [p, i % 2 === 0 ? "IN" : "OUT", "COSEC"]);
    const firstIn = sorted[0];
    const lastOut = sorted.length > 1 ? sorted[sorted.length - 1] : undefined;
    const mIn = timeToMinutes(firstIn);
    const mOut = timeToMinutes(lastOut);
    const workedMinutes = mIn !== null && mOut !== null && mOut > mIn ? mOut - mIn : 0;

    const cur = await AttendanceDay.findOne({ kekaEmployeeId: emp.kekaEmployeeId, date: r.date });
    if (cur?.locked) {
      stats.skippedLocked++;
      continue;
    }
    const webPunches = (cur?.punches ?? []).filter((p) => p[2] === "Web" || p[2] === "Remote");
    const keepRemark = cur?.remark && !/^(present|missing in|missing out|cosec issue)$/i.test(cur.remark) ? cur.remark : undefined;
    const remark = keepRemark ?? (lastOut ? "Present" : "Missing OUT");

    await AttendanceDay.findOneAndUpdate(
      { kekaEmployeeId: emp.kekaEmployeeId, date: r.date },
      {
        $set: {
          employeeNumber: emp.employeeNumber,
          firstIn,
          lastOut,
          punches: [...punches, ...webPunches],
          remark,
          workedMinutes,
          late: mIn !== null && mIn > 10 * 60,
          status: lastOut ? "present" : "half_day",
          source: "cosec",
        },
      },
      { upsert: true }
    );
    stats.written++;
  }

  await Setting.findOneAndUpdate(
    { key: "cosec_last_sync" },
    { key: "cosec_last_sync", value: { at: new Date().toISOString(), ...stats } },
    { upsert: true }
  );
  return stats;
}
