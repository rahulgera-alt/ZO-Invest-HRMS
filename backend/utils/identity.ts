import mongoose from "mongoose";
import { Employee, type IEmployee } from "../models/Employee";
import { StoredFileDoc } from "../models/FileStore";
import type { IStoredFileRef } from "../models/Payroll";
import { ApiError } from "./ApiError";

export interface AuthUserRef {
  id?: string;
  employeeId?: string;
  email?: string;
  role?: string;
  name?: string;
}

export function isAdminOrHr(user?: AuthUserRef): boolean {
  return user?.role === "admin" || user?.role === "hr";
}

export async function findEmployee(id: string): Promise<IEmployee> {
  const trimmed = id.trim();
  const or: Record<string, unknown>[] = [
    { kekaEmployeeId: trimmed },
    { employeeNumber: trimmed.toUpperCase() },
  ];
  if (mongoose.isValidObjectId(trimmed)) or.push({ _id: trimmed });
  const emp = await Employee.findOne({ $or: or });
  if (!emp) throw new ApiError(404, "Employee not found.", "NOT_FOUND");
  return emp;
}

export async function getViewerEmployeeKey(user?: AuthUserRef): Promise<string | null> {
  if (user?.employeeId) {
    const byId = await Employee.findById(user.employeeId).select({ kekaEmployeeId: 1 }).lean();
    if (byId) return byId.kekaEmployeeId;
  }
  if (user?.email) {
    const byEmail = await Employee.findOne({ email: user.email.toLowerCase() }).select({ kekaEmployeeId: 1 }).lean();
    if (byEmail) return byEmail.kekaEmployeeId;
  }
  return null;
}

export async function resolveStoredFile(fileId?: string | null): Promise<IStoredFileRef | undefined> {
  if (!fileId) return undefined;
  const doc = await StoredFileDoc.findOne({ externalId: String(fileId) }).lean();
  if (!doc) throw new ApiError(404, "Referenced file not found.", "FILE_NOT_FOUND");
  return { ...doc.storage, fileId: doc.externalId };
}

/**
 * Returns `null` for HR/admin (unrestricted) or the list of employee UUIDs visible
 * to a regular user/manager (self + active direct reports).
 */
export async function getVisibleEmployeeKeys(user?: AuthUserRef): Promise<{ isAdmin: boolean; me: string | null; keys: string[] | null }> {
  if (isAdminOrHr(user)) return { isAdmin: true, me: await getViewerEmployeeKey(user), keys: null };
  const me = await getViewerEmployeeKey(user);
  if (!me) return { isAdmin: false, me: null, keys: [] };
  const reports = await Employee.find({ "reportsTo.id": me }).select({ kekaEmployeeId: 1 }).lean();
  return { isAdmin: false, me, keys: [me, ...reports.map((r) => r.kekaEmployeeId)] };
}

export function isOnHiringTeam(
  job: { hiringManagerId?: string | null; recruiterId?: string | null; team?: string[] | null } | null | undefined,
  viewerKey: string | null
): boolean {
  if (!job || !viewerKey) return false;
  return job.hiringManagerId === viewerKey || job.recruiterId === viewerKey || (job.team ?? []).includes(viewerKey);
}

export function isSafeInternalLink(link?: string | null): boolean {
  if (!link) return true;
  return link.startsWith("/") && !link.startsWith("//");
}
