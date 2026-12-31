import { Router } from "express";
import {
  acknowledgePolicyDocument,
  commentOnPost,
  createPolicyDocument,
  createPost,
  createQuickLink,
  deletePost,
  deleteQuickLink,
  downloadPolicyDocument,
  downloadQuickLinkFile,
  listFormResponses,
  listPolicyDocuments,
  listPosts,
  listQuickLinks,
  resolveFormResponse,
  submitFormResponse,
  togglePostLike,
  updatePolicyDocument,
  updateQuickLink,
  voteOnPoll,
} from "../../controllers/workspace/contentController";
import {
  closeInboxByKey,
  closeInboxItem,
  createActivity,
  createInboxItem,
  createNotifications,
  listActivity,
  listInbox,
  listNotifications,
  markNotificationsRead,
  reassignInbox,
  reopenInboxByKey,
} from "../../controllers/workspace/inboxController";
import { requireRoles } from "../../middlewares/authMiddleware";
import { upload } from "./upload";

const router = Router();

// Inbox, Notifications & Activity
router.get("/inbox", listInbox);
router.post("/inbox", createInboxItem);
router.post("/inbox/close-key", closeInboxByKey);
router.post("/inbox/reopen-key", reopenInboxByKey);
router.post("/inbox/reassign", requireRoles("admin", "hr"), reassignInbox);
router.patch("/inbox/:id", closeInboxItem);
router.get("/notifications", listNotifications);
router.post("/notifications", createNotifications);
router.post("/notifications/read", markNotificationsRead);
router.get("/activity", listActivity);
router.get("/activity/:ref", listActivity);
router.post("/activity", createActivity);

// Home Feed, Quick Links, Policy Docs & Forms
router.get("/content/quick-links", listQuickLinks);
router.post("/content/quick-links", requireRoles("admin", "hr"), upload.single("file"), createQuickLink);
router.patch("/content/quick-links/:id", requireRoles("admin", "hr"), updateQuickLink);
router.delete("/content/quick-links/:id", requireRoles("admin", "hr"), deleteQuickLink);
router.get("/content/quick-links/:id/file", downloadQuickLinkFile);
router.get("/content/posts", listPosts);
router.post("/content/posts", createPost);
router.post("/content/posts/:id/like", togglePostLike);
router.post("/content/posts/:id/comments", commentOnPost);
router.post("/content/posts/:id/vote", voteOnPoll);
router.delete("/content/posts/:id", deletePost);
router.get("/content/documents", listPolicyDocuments);
router.post("/content/documents", requireRoles("admin", "hr"), upload.single("file"), createPolicyDocument);
router.patch("/content/documents/:id", requireRoles("admin", "hr"), updatePolicyDocument);
router.post("/content/documents/:id/ack", acknowledgePolicyDocument);
router.get("/content/documents/:id/file", downloadPolicyDocument);
router.post("/forms/:form", upload.single("file"), submitFormResponse);
router.get("/forms", requireRoles("admin", "hr"), listFormResponses);
router.patch("/forms/:id", requireRoles("admin", "hr"), resolveFormResponse);

export default router;
