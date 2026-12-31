import { Router } from "express";
import { requireUserJwt } from "../middlewares/authMiddleware";
import { apiLimiter } from "../middlewares/rateLimit";
import contentInboxRoutes from "./hrms/contentInboxRoutes";
import employeeRoutes from "./hrms/employeeRoutes";
import lifecycleRoutes from "./hrms/lifecycleRoutes";
import orgRoutes from "./hrms/orgRoutes";
import payrollRoutes from "./hrms/payrollRoutes";
import publicRoutes from "./hrms/publicRoutes";
import timeLeaveRoutes from "./hrms/timeLeaveRoutes";

const router = Router();

/* ── Public routes (no JWT required) ── */
router.use(publicRoutes);

/* ── Authenticated HRMS routes ── */
router.use(apiLimiter, requireUserJwt);
router.use(orgRoutes);
router.use(employeeRoutes);
router.use(timeLeaveRoutes);
router.use(contentInboxRoutes);
router.use(lifecycleRoutes);
router.use(payrollRoutes);

export default router;
