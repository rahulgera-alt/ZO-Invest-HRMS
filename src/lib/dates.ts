/** Date helpers. All HR dates are plain "yyyy-MM-dd" strings in India time (Asia/Kolkata). Safe on client and server. */

export const TZ = "Asia/Kolkata";
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function nowTimeIST(): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date());
}
export function parseYMD(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
export function dowOf(s: string) {
  return parseYMD(s).getUTCDay();
}
export function addDays(s: string, n: number) {
  const d = parseYMD(s);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function daysInMonth(y: number, m: number) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function monthStart(key: string) {
  return `${key}-01`;
}
export function monthEnd(key: string) {
  const [y, m] = key.split("-").map(Number);
  return ymd(y, m, daysInMonth(y, m));
}
export function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
/** Month keys (yyyy-MM) from `from` to `to`, inclusive, oldest first. */
export function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (let i = 0; i < 240; i++) {
    const k = `${y}-${pad(m)}`;
    if (k > end) break;
    out.push(k);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}
export function secs(t: string | null | undefined) {
  if (!t) return null;
  const [h, m, s] = t.split(":").map(Number);
  return (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
}
export function hm(min: number | null | undefined) {
  if (min == null) return "—";
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
}
export function hhmm(t: string | null | undefined) {
  return t ? t.slice(0, 5) : "—";
}
export function fmtDay(s: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "2-digit", month: "short" }) {
  return parseYMD(s).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });
}
/** "08-Jun-2026" → "2026-06-08" */
export function fromDMonY(s: string) {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const mi = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
  return mi < 0 ? null : ymd(Number(m[3]), mi + 1, Number(m[1]));
}
/** "25/12/2026" → "2026-12-25" */
export function fromDMY(s: string) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  return m ? ymd(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}
export function normTime(s: string | null | undefined) {
  if (!s) return null;
  const m = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(s);
  return m ? `${pad(Number(m[1]))}:${m[2]}:${m[3] ?? "00"}` : null;
}
