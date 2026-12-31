import { Router } from "express";
import {
  createPayBatch,
  createPayBatchPayment,
  createPayCycle,
  createPayGroup,
  createSalaryComponent,
  createSalaryStructure,
  upsertPayRegister,
} from "../../controllers/payroll/payrollController";
import { requireRoles } from "../../middlewares/authMiddleware";

const router = Router();

router.post("/payroll/salary-components", requireRoles("admin", "hr"), createSalaryComponent);
router.post("/payroll/salary-structures", requireRoles("admin", "hr"), createSalaryStructure);
router.post("/payroll/pay-groups", requireRoles("admin", "hr"), createPayGroup);
router.post("/payroll/pay-cycles", requireRoles("admin", "hr"), createPayCycle);
router.put("/payroll/pay-register", requireRoles("admin", "hr"), upsertPayRegister);
router.post("/payroll/pay-batches", requireRoles("admin", "hr"), createPayBatch);
router.post("/payroll/pay-batch-payments", requireRoles("admin", "hr"), createPayBatchPayment);

export default router;
