import { z } from "zod";
import { StoredFileDoc } from "../../models/FileStore";
import { Candidate } from "../../models/Onboarding";
import { saveFile } from "../../services/storageService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { getOnbSettingsObj } from "./onboardingController";

/** Public candidate portal (/join/[token]) — no sign-in required. */
export const publicGetPortal = asyncHandler(async (req, res) => {
  const token = String(req.params.token);
  const cand = token.length >= 20 ? await Candidate.findOne({ token }) : null;
  if (!cand || ["hired", "archived"].includes(cand.stage)) {
    throw new ApiError(404, "This link no longer works.", "LINK_EXPIRED");
  }
  const s = await getOnbSettingsObj();
  res.json({
    succeeded: true,
    data: {
      firstName: cand.firstName,
      designation: cand.designation,
      stage: cand.stage,
      offer: cand.offer,
      docs: cand.docs.map((d) => ({ name: d.name, required: d.required, status: d.status, fileName: d.file?.fileName, note: d.note })),
      welcome: s.welcome,
    },
  });
});

export const publicRespondOffer = asyncHandler(async (req, res) => {
  const { decision, note } = z.object({ decision: z.enum(["accept", "decline"]), note: z.string().optional() }).parse(req.body ?? {});
  const cand = await Candidate.findOne({ token: String(req.params.token) });
  if (!cand || cand.stage !== "offer_released") throw new ApiError(400, "Offer is not awaiting response.", "INVALID_STATE");
  cand.stage = decision === "accept" ? "offer_accepted" : "offer_declined";
  cand.respondedAt = new Date();
  cand.responseNote = note;
  await cand.save();
  res.json({ succeeded: true, stage: cand.stage });
});

export const publicUploadCandidateDoc = asyncHandler(async (req, res) => {
  const idx = Number(req.params.index);
  if (!req.file) throw new ApiError(400, "Upload a file in the 'file' field.", "MISSING_FILE");
  const cand = await Candidate.findOne({ token: String(req.params.token) });
  if (!cand || ["hired", "archived"].includes(cand.stage) || !cand.docs[idx]) {
    throw new ApiError(404, "Document slot not found.", "NOT_FOUND");
  }
  const file = await saveFile({
    folder: `preboarding/${cand.externalId}`,
    fileName: req.file.originalname || `doc_${idx}.pdf`,
    mimeType: req.file.mimetype || "application/pdf",
    buffer: req.file.buffer,
  });
  const storedDoc = await StoredFileDoc.create({
    name: file.fileName,
    mime: file.mimeType,
    size: file.size,
    storage: file,
  });
  cand.docs[idx].file = { ...file, fileId: storedDoc.externalId };
  cand.docs[idx].uploadedAt = new Date().toISOString();
  cand.docs[idx].status = "uploaded";
  cand.markModified("docs");
  await cand.save();
  res.json({ succeeded: true, status: "uploaded", fileName: file.fileName, fileId: storedDoc.externalId });
});
