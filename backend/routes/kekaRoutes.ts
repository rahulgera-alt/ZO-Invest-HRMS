import { Router } from "express";
import {
  downloadSignedFile,
  getKekaDocumentAttachment,
  listKekaDocumentTypes,
  listKekaEmployeeDocuments,
  listKekaEmployeeDocumentsByType,
  listKekaEmployees,
  listKekaExitReasons,
  listKekaNoticePeriods,
} from "../controllers/keka/hrisController";
import {
  getKekaEmployeeForm16,
  listKekaFinancialDetails,
  listKekaFnf,
  listKekaPayBatchPaymentsFlat,
  listKekaPayBatchPaymentsNested,
  listKekaPayBatches,
  listKekaPayCycles,
  listKekaPayGroups,
  listKekaPayRegister,
  listKekaSalaries,
  listKekaSalaryComponents,
  listKekaSalaryStructures,
} from "../controllers/keka/payrollController";
import { listKekaLeaveBalances, listKekaLeaveRequests, listKekaLeaveTypes } from "../controllers/keka/timeController";
import { requireOAuthBearer } from "../middlewares/authMiddleware";
import { apiLimiter } from "../middlewares/rateLimit";

const router = Router();

// Short-lived HMAC-signed file download route (no Bearer header required; supports ?token= so ZO Alum omits Authorization).
router.get("/files/signed", downloadSignedFile);
router.get("/files/signed/:token", downloadSignedFile);

// Everything else under /api/v1 requires a Keka-compatible OAuth Bearer token from POST /connect/token.
router.use(apiLimiter, requireOAuthBearer);

// HRIS
router.get("/hris/employees", listKekaEmployees);
router.get("/hris/noticeperiods", listKekaNoticePeriods);
router.get("/hris/exitreasons", listKekaExitReasons);
router.get("/hris/documents/types", listKekaDocumentTypes);
router.get("/hris/employees/:kekaEmployeeId/documenttypes/:documentTypeId/documents", listKekaEmployeeDocumentsByType);
router.get("/hris/employees/:kekaEmployeeId/documents", listKekaEmployeeDocuments);
router.get("/hris/employees/:kekaEmployeeId/documents/:kekaDocumentId/attachment/:kekaAttachmentId", getKekaDocumentAttachment);

// Payroll
router.get("/payroll/employees/financialdetails", listKekaFinancialDetails);
router.get("/payroll/salarycomponents", listKekaSalaryComponents);
router.get("/payroll/salarystructures", listKekaSalaryStructures);
router.get("/payroll/salaries", listKekaSalaries);
router.get("/payroll/paygroups", listKekaPayGroups);
router.get("/payroll/paygroups/:payGroupId/paycycles", listKekaPayCycles);
router.get("/payroll/paygroups/:payGroupId/paycycles/:payCycleId/payregister", listKekaPayRegister);
router.get("/payroll/paygroups/:payGroupId/paycycles/:payCycleId/paybatches", listKekaPayBatches);
router.get("/payroll/paygroups/paycycles/paybatches/payments", listKekaPayBatchPaymentsFlat);
router.get("/payroll/paygroups/:payGroupId/paycycles/:payCycleId/paybatches/:payBatchId/payments", listKekaPayBatchPaymentsNested);
router.get("/payroll/employees/fnf", listKekaFnf);
router.get("/payroll/employees/:kekaEmployeeId/form16", getKekaEmployeeForm16);

// Time
router.get("/time/leavetypes", listKekaLeaveTypes);
router.get("/time/leavebalance", listKekaLeaveBalances);
router.get("/time/leaverequests", listKekaLeaveRequests);

export default router;
