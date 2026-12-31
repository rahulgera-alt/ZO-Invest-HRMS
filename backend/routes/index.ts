import express, { Router } from "express";
import { connectToken } from "../controllers/keka/oauthController";
import { health } from "../controllers/org/systemController";
import { cosecSync } from "../controllers/time/attendanceController";
import { tokenLimiter } from "../middlewares/rateLimit";
import hrmsRoutes from "./hrmsRoutes";
import kekaRoutes from "./kekaRoutes";

const router = Router();

// Health check
router.get("/health", health);

// Keka-compatible OAuth2 token endpoint (form-urlencoded: grant_type=kekaapi, client_id, client_secret, api_key)
router.post("/connect/token", tokenLimiter, connectToken);

// COSEC biometric push relay (matches Next.js /api/integrations/cosec contract)
router.post("/api/integrations/cosec", express.text({ type: "*/*", limit: "5mb" }), cosecSync);

// Keka v1-compatible REST API (drop-in replacement for zo-alum-demo)
router.use("/api/v1", kekaRoutes);

// Native HRMS REST API (MongoDB UUIDs)
router.use("/api/hrms", hrmsRoutes);

export default router;
