import { Router } from "express";
import { createApiClientHandler, createUser, getViewer, listApiClients, me } from "../../controllers/auth/authController";
import { changeOwnPassword, setUserPasswordAdmin } from "../../controllers/auth/passwordController";
import { createAuditLog, listAuditLogs } from "../../controllers/org/auditController";
import { downloadFile, getFileMeta, uploadFile } from "../../controllers/org/fileController";
import {
  createDepartment,
  createDocumentType,
  createExitReason,
  createLocation,
  createNoticePeriod,
  getLookups,
} from "../../controllers/org/lookupController";
import {
  addEmployeeFull,
  exportAttendanceCsv,
  exportPeopleCsv,
  globalSearch,
  orgDashboard,
  orgTree,
} from "../../controllers/org/orgController";
import { getAllSettings, putSetting } from "../../controllers/org/settingsController";
import { testMail } from "../../controllers/org/systemController";
import { createLeaveType } from "../../controllers/time/leaveTypeController";
import { requireRoles } from "../../middlewares/authMiddleware";
import { upload } from "./upload";

const router = Router();

// Auth & API clients
router.get("/auth/me", me);
router.get("/auth/viewer", getViewer);
router.post("/auth/password/change", changeOwnPassword);
router.post("/auth/password/set", requireRoles("admin", "hr"), setUserPasswordAdmin);
router.post("/auth/users", requireRoles("admin", "hr"), createUser);
router.post("/auth/api-clients", requireRoles("admin"), createApiClientHandler);
router.get("/auth/api-clients", requireRoles("admin"), listApiClients);
router.post("/mail/test", requireRoles("admin"), testMail);

// Settings & Files
router.get("/settings", getAllSettings);
router.put("/settings/:key", requireRoles("admin", "hr"), putSetting);
router.post("/files", upload.single("file"), uploadFile);
router.get("/files/:id/meta", getFileMeta);
router.get("/files/:id", downloadFile);

// Org, Search & Exports
router.get("/org/dashboard", requireRoles("admin", "hr"), orgDashboard);
router.get("/org/tree", orgTree);
router.get("/search", globalSearch);
router.post("/org/add-employee", requireRoles("admin", "hr"), addEmployeeFull);
router.get("/export/people", requireRoles("admin", "hr"), exportPeopleCsv);
router.get("/export/attendance", requireRoles("admin", "hr"), exportAttendanceCsv);

// Lookups
router.get("/lookups", getLookups);
router.post("/lookups/departments", requireRoles("admin", "hr"), createDepartment);
router.post("/lookups/locations", requireRoles("admin", "hr"), createLocation);
router.post("/lookups/notice-periods", requireRoles("admin", "hr"), createNoticePeriod);
router.post("/lookups/exit-reasons", requireRoles("admin", "hr"), createExitReason);
router.post("/lookups/leave-types", requireRoles("admin", "hr"), createLeaveType);
router.post("/lookups/document-types", requireRoles("admin", "hr"), createDocumentType);

// Audit
router.get("/audit-logs", requireRoles("admin", "hr"), listAuditLogs);
router.post("/audit-logs", createAuditLog);

export default router;
