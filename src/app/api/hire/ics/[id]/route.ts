import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { getViewer } from "@/lib/auth/current";
import { canSeeApplication } from "@/lib/hire";
import { MODE } from "@/lib/hire-rules";

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Calendar invite (.ics) for one interview: works with Google Calendar, Outlook and Apple Calendar. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await getViewer();
  if (!v) return new Response("Sign in first.", { status: 401 });
  const db = await getDb();
  const [r] = await db.select({ iv: t.interviews, a: t.applications, j: t.jobs }).from(t.interviews)
    .innerJoin(t.applications, eq(t.interviews.applicationId, t.applications.id)).innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id))
    .where(eq(t.interviews.id, Number((await params).id)));
  if (!r || !(await canSeeApplication(v, r.a, r.j))) return new Response("Not found.", { status: 404 });
  const end = new Date(r.iv.startsAt.getTime() + r.iv.minutes * 60000);
  const name = `${r.a.firstName} ${r.a.lastName}`.trim();
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ZOInvest HRMS//Hire//EN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:interview-${r.iv.id}@zoinvest-hrms`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(r.iv.startsAt)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${r.iv.stage}: ${name} (${r.j.title})`)}`,
    `DESCRIPTION:${esc(`${MODE[r.iv.mode]} interview for ${r.j.title} (${r.j.code}).${r.iv.where ? `\n${r.iv.where}` : ""}\nFill the scorecard in Hire after the interview.`)}`,
    r.iv.where ? `LOCATION:${esc(r.iv.where)}` : "", r.iv.status === "cancelled" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="interview-${r.iv.id}.ics"`, "Cache-Control": "private, no-store" } });
}
