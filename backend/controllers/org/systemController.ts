import { z } from "zod";
import { isDatabaseReady } from "../../config/database";
import { env } from "../../config/env";
import { sendMail, verifySmtpConnection } from "../../mail/mailer";
import { notificationEmailTemplate } from "../../mail/templates";
import { asyncHandler } from "../../utils/asyncHandler";

const mailTestSchema = z.object({
  to: z.string().email(),
  subject: z.string().default("ZOInvest HRMS SMTP test"),
  message: z.string().default("Your SMTP configuration is working."),
});

export const health = asyncHandler(async (_req, res) => {
  res.json({
    ok: isDatabaseReady(),
    service: "zoinvest-hrms-backend",
    database: isDatabaseReady() ? "connected" : "disconnected",
    storageDriver: env.storageDriver,
    backblazeConfigured: env.backblaze.configured,
    smtpConfigured: Boolean(env.smtp.host),
  });
});

export const testMail = asyncHandler(async (req, res) => {
  const input = mailTestSchema.parse(req.body ?? {});
  const check = await verifySmtpConnection();
  const result = await sendMail({
    to: input.to,
    ...notificationEmailTemplate(input.subject, input.message),
  });
  res.json({ succeeded: true, smtpCheck: check, result });
});
