/** Display formats used by the Apps Script HRMS (fD, fDshort, fDlong, t12, hms, n2, plural). Safe on client and server. */
export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const DAYL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const pad = (n: number) => (n < 10 ? "0" : "") + n;
const pY = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
/** 05 Dec 2026 */
export const fD = (s: string) => { const d = pY(s); return `${pad(d.getUTCDate())} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
/** Sat, 05 Dec */
export const fDshort = (s: string) => { const d = pY(s); return `${DAYL[d.getUTCDay()].slice(0, 3)}, ${pad(d.getUTCDate())} ${MON[d.getUTCMonth()]}`; };
/** Sat, 05 December, 2026 */
export const fDlong = (s: string) => { const d = pY(s); return `${DAYL[d.getUTCDay()].slice(0, 3)}, ${pad(d.getUTCDate())} ${MONL[d.getUTCMonth()]}, ${d.getUTCFullYear()}`; };
export const dayName = (s: string) => DAYL[pY(s).getUTCDay()];
/** 8h 5m */
export const hmin = (m: number | null | undefined) => (m == null ? "—" : `${Math.floor(m / 60)}h ${m % 60}m`);
/** 1:09:00 */
export const hms = (s: number) => `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
/** 10:04:00 AM */
export const t12 = (t: string | null | undefined) => {
  if (!t) return "—";
  const p = t.split(":").map(Number);
  return `${p[0] % 12 || 12}:${pad(p[1])}:${pad(p[2] || 0)} ${p[0] < 12 ? "AM" : "PM"}`;
};
export const n2 = (n: number) => (Math.round(n * 100) / 100).toString();
export const plural = (n: number, w: string, pl?: string) => `${n} ${n === 1 ? w : pl || w + "s"}`;
export const MONTH_COLORS = ["#9ad8e0", "#9ad8e0", "#d8ccb6", "#d8ccb6", "#f5d67a", "#f5d67a", "#d9a8de", "#d9a8de", "#9fc9ea", "#f2a9a2", "#d8ccb6", "#5f9fd8"];
