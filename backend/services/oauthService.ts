import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { ApiClient, type IApiClient } from "../models/ApiClient";
import { ApiError } from "../utils/ApiError";
import { randomToken, sha256Hex } from "../utils/crypto";

export interface OAuthTokenClaims {
  typ: "oauth";
  clientId: string;
  name: string;
  scope: string;
}

export async function createApiClient(params: {
  name: string;
  clientId?: string;
  clientSecret?: string;
  apiKey?: string;
  scopes?: string[];
}): Promise<{ client: IApiClient; clientId: string; clientSecret: string; apiKey: string }> {
  const clientId = params.clientId?.trim() || `zoi_${randomToken(12)}`;
  const clientSecret = params.clientSecret?.trim() || randomToken(24);
  const apiKey = params.apiKey?.trim() || randomToken(32);

  const clientSecretHash = await bcrypt.hash(clientSecret, 10);
  const apiKeyHash = sha256Hex(apiKey);

  const client = await ApiClient.findOneAndUpdate(
    { clientId },
    {
      name: params.name,
      clientId,
      clientSecretHash,
      apiKeyHash,
      scopes: params.scopes?.length ? params.scopes : ["kekaapi"],
      active: true,
    },
    { upsert: true, returnDocument: "after" }
  );

  return { client, clientId, clientSecret, apiKey };
}

export async function issueKekaOAuthToken(params: {
  grantType: string;
  scope?: string;
  clientId: string;
  clientSecret: string;
  apiKey: string;
}) {
  if (params.grantType !== "kekaapi") {
    throw new ApiError(400, "unsupported_grant_type: expected grant_type=kekaapi", "UNSUPPORTED_GRANT_TYPE");
  }
  const client = await ApiClient.findOne({ clientId: params.clientId.trim(), active: true });
  if (!client) {
    throw new ApiError(401, "invalid_client", "INVALID_CLIENT");
  }
  const secretOk = await bcrypt.compare(params.clientSecret, client.clientSecretHash);
  const apiKeyOk = sha256Hex(params.apiKey.trim()) === client.apiKeyHash;
  if (!secretOk || !apiKeyOk) {
    throw new ApiError(401, "invalid_client", "INVALID_CLIENT");
  }

  const scope = params.scope?.trim() || "kekaapi";
  const claims: OAuthTokenClaims = {
    typ: "oauth",
    clientId: client.clientId,
    name: client.name,
    scope,
  };

  const accessToken = jwt.sign(claims, env.oauthJwtSecret, {
    algorithm: "HS256",
    expiresIn: env.oauthTokenTtlSeconds,
  });

  client.lastUsedAt = new Date();
  await client.save();

  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: env.oauthTokenTtlSeconds,
    scope,
  };
}
