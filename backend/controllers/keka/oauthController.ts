import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import { issueKekaOAuthToken } from "../../services/oauthService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";

const tokenBodySchema = z.object({
  grant_type: z.string().min(1),
  scope: z.string().optional(),
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  api_key: z.string().min(1),
});

export const connectToken = asyncHandler(async (req, res) => {
  const parsed = tokenBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      error: "invalid_request",
      error_description: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
    });
    return;
  }
  const input = parsed.data;
  try {
    const result = await issueKekaOAuthToken({
      grantType: input.grant_type,
      scope: input.scope,
      clientId: input.client_id,
      clientSecret: input.client_secret,
      apiKey: input.api_key,
    });

    await AuditLog.create({
      actorType: "api_client",
      actorId: input.client_id,
      actorLabel: input.client_id,
      action: "OAUTH_TOKEN_ISSUED",
      entity: "api_client",
      entityId: input.client_id,
      summary: `Issued Keka-compatible Bearer token (scope=${result.scope})`,
    });

    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ApiError) {
      res.status(err.statusCode).json({
        error: err.code === "UNSUPPORTED_GRANT_TYPE" ? "unsupported_grant_type" : "invalid_client",
        error_description: err.message,
      });
      return;
    }
    throw err;
  }
});
