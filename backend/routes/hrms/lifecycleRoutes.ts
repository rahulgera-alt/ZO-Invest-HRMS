import { Router } from "express";
import {
  createApplication,
  createInterview,
  downloadInterviewIcs,
  listApplications,
  listInterviews,
  listScorecards,
  moveApplicationStage,
  patchApplication,
  submitScorecard,
  updateInterviewStatus,
} from "../../controllers/lifecycle/applicationsController";
import {
  finalizeExit,
  getExit,
  getExitSettings,
  initiateExit,
  listExits,
  patchExit,
  reviewExit,
  submitExitSurvey,
  updateExitSettings,
} from "../../controllers/lifecycle/exitsController";
import {
  createExitTask,
  createExitTaskTemplate,
  deleteExitTemplate,
  listExitTasks,
  listExitTaskTemplates,
  updateExitTask,
  upsertExitTemplate,
} from "../../controllers/lifecycle/exitTasksController";
import {
  createJob,
  createRequisition,
  decideRequisition,
  getHireSettings,
  getJob,
  listHireInsights,
  listJobs,
  listRequisitions,
  updateHireSettings,
  updateJob,
} from "../../controllers/lifecycle/hireController";
import {
  archiveCandidate,
  createCandidate,
  getCandidate,
  getOnboardingSettings,
  hireCandidate,
  listCandidates,
  patchCandidate,
  regeneratePortalLink,
  releaseOffer,
  updateCandidateBgv,
  updateOnboardingSettings,
  verifyCandidateDoc,
} from "../../controllers/lifecycle/onboardingController";
import {
  createOnboardingTask,
  createOnboardingTemplate,
  deleteOnboardingTemplate,
  listOnboardingTasks,
  listOnboardingTemplates,
  updateOnboardingTask,
  upsertOnboardingTemplate,
} from "../../controllers/lifecycle/onboardingTasksController";
import { requireRoles } from "../../middlewares/authMiddleware";
import { upload } from "./upload";

const router = Router();

// Exits
router.get("/exits/settings", getExitSettings);
router.put("/exits/settings", requireRoles("admin", "hr"), updateExitSettings);
router.get("/exits/templates", listExitTaskTemplates);
router.post("/exits/templates", requireRoles("admin", "hr"), createExitTaskTemplate);
router.put("/exits/templates/:id", requireRoles("admin", "hr"), upsertExitTemplate);
router.delete("/exits/templates/:id", requireRoles("admin", "hr"), deleteExitTemplate);
router.get("/exits/tasks", listExitTasks);
router.patch("/exits/tasks/:id", updateExitTask);
router.get("/exits", listExits);
router.post("/exits", initiateExit);
router.get("/exits/:id", getExit);
router.patch("/exits/:id", patchExit);
router.post("/exits/:id/tasks", requireRoles("admin", "hr"), createExitTask);
router.post("/exits/:id/review", requireRoles("admin", "hr"), reviewExit);
router.post("/exits/:id/finalize", requireRoles("admin", "hr"), finalizeExit);
router.post("/exits/:id/survey", submitExitSurvey);

// Onboarding
router.get("/onboarding/settings", getOnboardingSettings);
router.put("/onboarding/settings", requireRoles("admin", "hr"), updateOnboardingSettings);
router.get("/onboarding/templates", listOnboardingTemplates);
router.post("/onboarding/templates", requireRoles("admin", "hr"), createOnboardingTemplate);
router.put("/onboarding/templates/:id", requireRoles("admin", "hr"), upsertOnboardingTemplate);
router.delete("/onboarding/templates/:id", requireRoles("admin", "hr"), deleteOnboardingTemplate);
router.get("/onboarding/tasks", listOnboardingTasks);
router.post("/onboarding/tasks", requireRoles("admin", "hr"), createOnboardingTask);
router.patch("/onboarding/tasks/:id", updateOnboardingTask);
router.get("/onboarding/candidates", requireRoles("admin", "hr"), listCandidates);
router.post("/onboarding/candidates", requireRoles("admin", "hr"), createCandidate);
router.get("/onboarding/candidates/:id", requireRoles("admin", "hr"), getCandidate);
router.patch("/onboarding/candidates/:id", requireRoles("admin", "hr"), patchCandidate);
router.post("/onboarding/candidates/:id/portal-link", requireRoles("admin", "hr"), regeneratePortalLink);
router.post("/onboarding/candidates/:id/offer", requireRoles("admin", "hr"), releaseOffer);
router.put("/onboarding/candidates/:id/bgv", requireRoles("admin", "hr"), updateCandidateBgv);
router.patch("/onboarding/candidates/:id/docs/:index", requireRoles("admin", "hr"), verifyCandidateDoc);
router.post("/onboarding/candidates/:id/archive", requireRoles("admin", "hr"), archiveCandidate);
router.post("/onboarding/candidates/:id/hire", requireRoles("admin", "hr"), hireCandidate);

// Hire / ATS
router.get("/hire/settings", getHireSettings);
router.put("/hire/settings", requireRoles("admin", "hr"), updateHireSettings);
router.get("/hire/insights", requireRoles("admin", "hr"), listHireInsights);
router.get("/hire/requisitions", listRequisitions);
router.post("/hire/requisitions", createRequisition);
router.patch("/hire/requisitions/:id", requireRoles("admin", "hr"), decideRequisition);
router.get("/hire/jobs", listJobs);
router.post("/hire/jobs", requireRoles("admin", "hr"), createJob);
router.get("/hire/jobs/:id", getJob);
router.patch("/hire/jobs/:id", requireRoles("admin", "hr"), updateJob);
router.get("/hire/applications", listApplications);
router.post("/hire/applications", upload.single("file"), createApplication);
router.patch("/hire/applications/:id", patchApplication);
router.patch("/hire/applications/:id/stage", requireRoles("admin", "hr"), moveApplicationStage);
router.get("/hire/interviews", listInterviews);
router.post("/hire/interviews", createInterview);
router.patch("/hire/interviews/:id", updateInterviewStatus);
router.get("/hire/interviews/:id/ics", downloadInterviewIcs);
router.get("/hire/scorecards", listScorecards);
router.post("/hire/scorecards", submitScorecard);

export default router;
