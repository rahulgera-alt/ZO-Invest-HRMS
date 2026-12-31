import { Router } from "express";
import { login, requestOtp, verifyOtp } from "../../controllers/auth/authController";
import { publicApplyCareer, publicListCareers } from "../../controllers/lifecycle/applicationsController";
import { publicGetPortal, publicRespondOffer, publicUploadCandidateDoc } from "../../controllers/lifecycle/candidatePortalController";
import { publicUploadResume } from "../../controllers/org/fileController";
import { apiLimiter, authLimiter } from "../../middlewares/rateLimit";
import { upload } from "./upload";

const router = Router();

router.post("/auth/login", authLimiter, login);
router.post("/auth/otp/request", authLimiter, requestOtp);
router.post("/auth/otp/verify", authLimiter, verifyOtp);

// Public candidate preboarding portal (/join/[token])
router.get("/public/join/:token", apiLimiter, publicGetPortal);
router.post("/public/join/:token/respond", apiLimiter, publicRespondOffer);
router.post("/public/join/:token/docs/:index", apiLimiter, upload.single("file"), publicUploadCandidateDoc);

// Public careers board (/careers)
router.get("/public/careers", apiLimiter, publicListCareers);
router.post("/public/careers/resume", apiLimiter, upload.single("file"), publicUploadResume);
router.post("/public/careers/:id/apply", apiLimiter, upload.single("file"), publicApplyCareer);

export default router;
