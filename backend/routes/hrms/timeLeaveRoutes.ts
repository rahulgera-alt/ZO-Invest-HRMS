import { Router } from "express";
import {
  listAttendance,
  regularizeAttendance,
  upsertAttendance,
  upsertAttendanceDay,
  webClock,
} from "../../controllers/time/attendanceController";
import {
  createAttendanceRequest,
  decideAttendanceRequest,
  listAttendanceRequests,
} from "../../controllers/time/attendanceRequestController";
import {
  applyLeave,
  createLeaveCredit,
  createLeaveRequest,
  decideLeaveAndBalance,
  decideLeaveRequest,
  deleteLeaveCredit,
  listLeaveCredits,
  listLeaveRequestsAdmin,
  listLeaveYearEnd,
  recordLeaveYearEnd,
  runLeaveYearEnd,
  upsertLeaveBalance,
} from "../../controllers/time/leaveController";
import {
  assignLeavePlan,
  deleteLeavePlan,
  listLeavePlans,
  listLeaveTypes,
  upsertLeavePlan,
  upsertLeaveType,
} from "../../controllers/time/leaveTypeController";
import {
  assignTimePolicy,
  deleteHoliday,
  deleteTimePolicy,
  getAttendanceSettings,
  listHolidays,
  listTimePolicies,
  updateAttendanceSettings,
  upsertHoliday,
  upsertTimePolicy,
} from "../../controllers/time/timeConfigController";
import { requireRoles } from "../../middlewares/authMiddleware";

const router = Router();

// Time, Attendance, Policies & Holidays
router.get("/time/settings", getAttendanceSettings);
router.put("/time/settings", requireRoles("admin", "hr"), updateAttendanceSettings);
router.get("/time/holidays", listHolidays);
router.post("/time/holidays", requireRoles("admin", "hr"), upsertHoliday);
router.delete("/time/holidays/:id", requireRoles("admin", "hr"), deleteHoliday);
router.get("/time/policies", listTimePolicies);
router.put("/time/policies", requireRoles("admin", "hr"), upsertTimePolicy);
router.delete("/time/policies/:id", requireRoles("admin", "hr"), deleteTimePolicy);
router.post("/time/policies/assign", requireRoles("admin", "hr"), assignTimePolicy);
router.get("/attendance", listAttendance);
router.put("/attendance", requireRoles("admin", "hr"), upsertAttendance);
router.put("/attendance/days", upsertAttendanceDay);
router.post("/attendance/clock", webClock);
router.post("/attendance/regularize", requireRoles("admin", "hr"), regularizeAttendance);
router.get("/attendance/requests", listAttendanceRequests);
router.post("/attendance/requests", createAttendanceRequest);
router.patch("/attendance/requests/:id", decideAttendanceRequest);

// Leave Types, Plans, Credits, Year-End & Requests
router.get("/leave/types", listLeaveTypes);
router.put("/leave/types", requireRoles("admin", "hr"), upsertLeaveType);
router.get("/leave/plans", listLeavePlans);
router.put("/leave/plans", requireRoles("admin", "hr"), upsertLeavePlan);
router.delete("/leave/plans/:id", requireRoles("admin", "hr"), deleteLeavePlan);
router.post("/leave/plans/assign", requireRoles("admin", "hr"), assignLeavePlan);
router.get("/leave/credits", listLeaveCredits);
router.post("/leave/credits", requireRoles("admin", "hr"), createLeaveCredit);
router.delete("/leave/credits/:id", requireRoles("admin", "hr"), deleteLeaveCredit);
router.put("/leave/balances", requireRoles("admin", "hr"), upsertLeaveBalance);
router.get("/leave/requests", listLeaveRequestsAdmin);
router.post("/leave/requests", createLeaveRequest);
router.post("/leave/apply", applyLeave);
router.patch("/leave/requests/:id", decideLeaveAndBalance);
router.patch("/leave/requests/:id/simple", requireRoles("admin", "hr"), decideLeaveRequest);
router.get("/leave/year-end", listLeaveYearEnd);
router.post("/leave/year-end/record", requireRoles("admin", "hr"), recordLeaveYearEnd);
router.post("/leave/year-end", requireRoles("admin", "hr"), runLeaveYearEnd);

export default router;
