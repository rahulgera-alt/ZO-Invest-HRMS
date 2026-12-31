import { Router } from "express";
import {
  createEmployee,
  getEmployee,
  listEmployees,
  updateEmployee,
} from "../../controllers/org/employeeController";
import {
  uploadForm16,
  uploadHrisDocument,
  upsertFinancialDetails,
  upsertFnf,
  upsertSalary,
} from "../../controllers/org/employeePayrollController";
import { requireRoles } from "../../middlewares/authMiddleware";
import { upload } from "./upload";

const router = Router();

router.get("/employees", listEmployees);
router.get("/employees/:id", getEmployee);
router.post("/employees", requireRoles("admin", "hr"), createEmployee);
router.patch("/employees/:id", updateEmployee);
router.put("/employees/:id/financial-details", requireRoles("admin", "hr"), upsertFinancialDetails);
router.put("/employees/:id/salary", requireRoles("admin", "hr"), upsertSalary);
router.put("/employees/:id/fnf", requireRoles("admin", "hr"), upsertFnf);
router.post("/employees/:id/form16", requireRoles("admin", "hr"), upload.single("file"), uploadForm16);
router.post("/employees/:id/documents", requireRoles("admin", "hr"), upload.single("file"), uploadHrisDocument);

export default router;
