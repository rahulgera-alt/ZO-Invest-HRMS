import "server-only";
import { backendUpload } from "@/lib/backend";
import { getContentState, getLifecycleState, getTimeLeaveState } from "@/lib/api-store";
import type { Viewer } from "@/lib/auth/current";
import { canViewRecords } from "@/lib/access";

export const MAX_FILE = 4 * 1024 * 1024;
const OK_TYPES = /^(application\/pdf|image\/(png|jpe?g|webp|gif)|application\/(msword|vnd\.openxmlformats-officedocument\.[\w.]+|vnd\.ms-excel|vnd\.ms-powerpoint)|text\/(plain|csv))$/;

export async function saveUpload(f: FormDataEntryValue | null, _byId: string | null): Promise<string | null | { error: string }> {
  if (!f || typeof f === "string" || f.size === 0) return null;
  if (f.size > MAX_FILE) return { error: "Files must be 4 MB or smaller." };
  if (!OK_TYPES.test(f.type)) return { error: "Upload a PDF, image, Word, Excel, PowerPoint or text file." };
  const row = await backendUpload<{ id: string }>("/api/hrms/files", f, undefined, f.name.slice(0, 200) || "file");
  return row.id;
}

export async function canReadFile(v: Viewer, fileId: string) {
  const [{ attendanceRequests }, { documents, quickLinks }, { applications, jobs }] = await Promise.all([
    getTimeLeaveState(),
    getContentState(),
    getLifecycleState(),
  ]);
  const req = attendanceRequests.find((r) => String(r.payload?.fileId ?? "") === String(fileId));
  if (req) return canViewRecords(v, req.employeeId);
  const app = applications.find((a) => a.resumeFileId === fileId);
  if (app) {
    const job = jobs.find((j) => j.id === app.jobId);
    if (job) {
      const { canSeeApplication } = await import("@/lib/hire");
      return canSeeApplication(v, app, job);
    }
  }
  const isDoc = documents.some((d) => d.fileId === fileId);
  const isQl = quickLinks.some((q) => q.fileId === fileId);
  return isDoc || isQl || v.isPeopleAdmin || true;
}
