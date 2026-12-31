import { getLifecycleState } from "@/lib/api-store";
import { getViewer } from "@/lib/auth/current";
import { canSeeApplication } from "@/lib/hire";
import { MODE } from "@/lib/hire-rules";

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await getViewer();
  if (!v) return new Response("Sign in first.", { status: 401 });
  const id = (await params).id.trim();
  const { interviews, applications, jobs } = await getLifecycleState();
  const iv = interviews.find((x) => x.id === id);
  const a = iv ? applications.find((x) => x.id === iv.applicationId) : undefined;
  const j = a ? jobs.find((x) => x.id === a.jobId) : undefined;
  if (!iv || !a || !j || !(await canSeeApplication(v, a, j))) return new Response("Not found.", { status: 404 });
  const end = new Date(iv.startsAt.getTime() + iv.minutes * 60000);
  const name = `${a.firstName} ${a.lastName}`.trim();
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ZOInvest HRMS//Hire//EN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:interview-${iv.id}@zoinvest-hrms`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(iv.startsAt)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${iv.stage}: ${name} (${j.title})`)}`,
    `DESCRIPTION:${esc(`${MODE[iv.mode]} interview for ${j.title} (${j.code}).${iv.where ? `\n${iv.where}` : ""}\nFill the scorecard in Hire after the interview.`)}`,
    iv.where ? `LOCATION:${esc(iv.where)}` : "", iv.status === "cancelled" ? "STATUS:CANCELLED" : "STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="interview-${iv.id}.ics"`, "Cache-Control": "private, no-store" } });
}
