const TZ = "Asia/Kolkata";
const pad = (n: number) => String(n).padStart(2, "0");

export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function nowTimeIST(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date());
}

export function parseYMD(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function dowOf(s: string): number {
  return parseYMD(s).getUTCDay();
}

export function addDays(s: string, n: number): string {
  const d = parseYMD(s);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function fromDMY(s: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  return m ? ymd(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

export function normTime(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  return m ? `${pad(Number(m[1]))}:${m[2]}:${m[3] ?? "00"}` : null;
}

export function timeToMinutes(t?: string): number | null {
  if (!t) return null;
  const m = /^(\d{2}):(\d{2})/.exec(t);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export type Session = "First Half" | "Second Half";
export interface LeaveDayItem {
  date: string;
  portion: number;
  half: "" | Session;
  off: "" | "Weekly off" | "Holiday";
}

export function computeLeaveDates(
  from: string,
  to: string,
  fromS: Session,
  toS: Session,
  holidays: Set<string>,
  weeklyOffs: number[],
  sandwich = true
): LeaveDayItem[] {
  if (!from || !to || to < from) throw new Error("End date must be on or after start date.");
  if (from === to && fromS === "Second Half" && toS === "First Half") throw new Error("Invalid half-day selection.");
  const out: LeaveDayItem[] = [];
  for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) {
    const off: LeaveDayItem["off"] = weeklyOffs.includes(dowOf(d)) ? "Weekly off" : holidays.has(d) ? "Holiday" : "";
    let portion = 1;
    let half: LeaveDayItem["half"] = "";
    if (from === to) {
      if (fromS === "First Half" && toS === "First Half") {
        portion = 0.5;
        half = "First Half";
      } else if (fromS === "Second Half" && toS === "Second Half") {
        portion = 0.5;
        half = "Second Half";
      }
    } else if (d === from && fromS === "Second Half") {
      portion = 0.5;
      half = "Second Half";
    } else if (d === to && toS === "First Half") {
      portion = 0.5;
      half = "First Half";
    }
    if (off && !sandwich) portion = 0;
    out.push({ date: d, portion, half, off });
  }
  return out;
}

export const totalLeaveDays = (days: LeaveDayItem[]) => Math.round(days.reduce((s, d) => s + d.portion, 0) * 100) / 100;
