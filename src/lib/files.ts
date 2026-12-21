import "server-only";
import { eq, sql } from "drizzle-orm";
import { getDb, t } from "@/db";
import type { Viewer } from "@/lib/auth/current";
import { canViewRecords } from "@/lib/access";

export const MAX_FILE = 4 * 1024 * 1024;
const OK_TYPES = /^(application\/pdf|image\/(png|jpe?g|webp|gif)|application\/(msword|vnd\.openxmlformats-officedocument\.[\w.]+|vnd\.ms-excel|vnd\.ms-powerpoint)|text\/(plain|csv))$/;

/** Validate and store one uploaded file. Returns the file id, null for "no file", or an error string. */
export async function saveUpload(f: FormDataEntryValue | null, byId: number | null): Promise<number | null | { error: string }> {
  if (!f || typeof f === "string" || f.size === 0) return null;
  if (f.size > MAX_FILE) return { error: "Files must be 4 MB or smaller." };
  if (!OK_TYPES.test(f.type)) return { error: "Upload a PDF, image, Word, Excel, PowerPoint or text file." };
  const db = await getDb();
  const data = Buffer.from(await f.arrayBuffer()).toString("base64");
  const [row] = await db.insert(t.files).values({ name: f.name.slice(0, 200) || "file", mime: f.type, size: f.size, data, uploadedById: byId }).returning({ id: t.files.id });
  return row.id;
}

/** Receipts are private to the claimant, their manager and HR; documents and quick-link files are for everyone signed in. */
export async function canReadFile(v: Viewer, fileId: number) {
  const db = await getDb();
  const [claim] = await db.select({ emp: t.expenseClaims.employeeId }).from(t.expenseClaims).where(eq(t.expenseClaims.receiptFileId, fileId)).limit(1);
  if (claim) return canViewRecords(v, claim.emp);
  // Attachments on WFH / on duty requests: the employee, their manager and HR.
  const [req] = await db.select({ emp: t.attendanceRequests.employeeId }).from(t.attendanceRequests).where(sql`${t.attendanceRequests.payload}->>'fileId' = ${String(fileId)}`).limit(1);
  if (req) return canViewRecords(v, req.emp);
  // Resumes in Hire: HR, the job's hiring team and the candidate's interviewers.
  const [res] = await db.select({ a: t.applications, j: t.jobs }).from(t.applications).innerJoin(t.jobs, eq(t.applications.jobId, t.jobs.id)).where(eq(t.applications.resumeFileId, fileId)).limit(1);
  if (res) {
    const { canSeeApplication } = await import("@/lib/hire");
    return canSeeApplication(v, res.a, res.j);
  }
  const [f] = await db.select({ by: t.files.uploadedById }).from(t.files).where(eq(t.files.id, fileId));
  if (!f) return false;
  const [doc] = await db.select({ id: t.documents.id }).from(t.documents).where(eq(t.documents.fileId, fileId)).limit(1);
  const [ql] = await db.select({ id: t.quickLinks.id }).from(t.quickLinks).where(eq(t.quickLinks.fileId, fileId)).limit(1);
  return !!doc || !!ql || f.by === v.id || v.isPeopleAdmin;
}
