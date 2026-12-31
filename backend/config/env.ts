import dotenv from "dotenv";
import path from "path";
import { z } from "zod";

if (process.env.NODE_ENV !== "test") {
  dotenv.config({ path: path.resolve(process.cwd(), ".env"), quiet: true });
}

const stripQuotes = (s: string) => s.trim().replace(/^["']|["']$/g, "");

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),
    PUBLIC_BASE_URL: z.string().default(""),
    CORS_ORIGIN: z.string().default("http://localhost:3000,http://localhost:5173"),
    FRONTEND_URL: z.string().default("http://localhost:3000"),
    MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/finance_hrms"),

    JWT_ADMIN_SECRET: z.string().default("dev-admin-jwt-secret-change-in-production"),
    JWT_ALUM_SECRET: z.string().default("dev-oauth-jwt-secret-change-in-production"),
    OAUTH_JWT_SECRET: z.string().default(""),
    ADMIN_TOKEN_TTL: z.string().default("8h"),
    ALUM_TOKEN_TTL: z.string().default("8h"),
    OAUTH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(86400),
    SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    IDLE_TIMEOUT_MINUTES: z.coerce.number().int().positive().default(30),

    DOCUMENT_ENCRYPTION_KEY: z.string().default(""),
    TOTP_ENCRYPTION_KEY: z.string().default(""),

    OTP_TTL_MINUTES: z.coerce.number().int().positive().default(10),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    OTP_LOCK_MINUTES: z.coerce.number().int().positive().default(10),
    OTP_DEV_OVERRIDE_EMAIL: z.string().default(""),
    DEMO_MODE: z.string().default("false"),

    STORAGE_DRIVER: z.enum(["backblaze", "local", "gridfs"]).default("local"),
    UPLOAD_DIR: z.string().default("./uploads"),

    BACKBLAZE_KEY_ID: z.string().default(""),
    BACKBLAZE_KEY_NAME: z.string().default(""),
    BACKBLAZE_APPLICATION_KEY: z.string().default(""),
    BACKBLAZE_BUCKET_ID: z.string().default(""),
    BACKBLAZE_BUCKET_NAME: z.string().default(""),

    SMTP_HOST: z.string().default(""),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: z.string().default("true"),
    SMTP_USER: z.string().default(""),
    SMTP_PASS: z.string().default(""),
    MAIL_FROM: z.string().default("ZOInvest HRMS <noreply@winzogames.com>"),
    MAIL_REDIRECT_TO: z.string().default(""),
    FINANCE_INBOX: z.string().default("finance@winzogames.com"),
    FNF_APPROVER_EMAIL: z.string().default(""),

    KEKA_API_BASE_URL: z.string().default(""),
    KEKA_API_KEY: z.string().default(""),
    KEKA_CLIENT_ID: z.string().default(""),
    KEKA_CLIENT_SECRET: z.string().default(""),
    KEKA_TOKEN_URL: z.string().default(""),
    KEKA_WEBHOOK_SECRET: z.string().default(""),
    ZO_ALUM_WEBHOOK_URL: z.string().default(""),
    COSEC_SYNC_SECRET: z.string().default(""),

  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV !== "production") return;
    const isPlaceholder = (s: string) => s.length < 32 || /replace-with|dev-/i.test(s);
    if (isPlaceholder(val.JWT_ADMIN_SECRET)) {
      ctx.addIssue({ code: "custom", path: ["JWT_ADMIN_SECRET"], message: "Production requires a 32+ char JWT_ADMIN_SECRET." });
    }
    const oauthSecret = val.OAUTH_JWT_SECRET || val.JWT_ALUM_SECRET;
    if (isPlaceholder(oauthSecret)) {
      ctx.addIssue({ code: "custom", path: ["OAUTH_JWT_SECRET"], message: "Production requires a 32+ char OAUTH_JWT_SECRET (or JWT_ALUM_SECRET)." });
    }
    if (val.DOCUMENT_ENCRYPTION_KEY.length < 32) {
      ctx.addIssue({ code: "custom", path: ["DOCUMENT_ENCRYPTION_KEY"], message: "Production requires a 32+ char DOCUMENT_ENCRYPTION_KEY." });
    }
    if (val.DEMO_MODE.toLowerCase() === "true") {
      ctx.addIssue({ code: "custom", path: ["DEMO_MODE"], message: "DEMO_MODE must be false in production." });
    }
    if (val.STORAGE_DRIVER === "backblaze" && (!val.BACKBLAZE_KEY_ID || !val.BACKBLAZE_APPLICATION_KEY)) {
      ctx.addIssue({ code: "custom", path: ["BACKBLAZE_KEY_ID"], message: "Configure BACKBLAZE_KEY_ID and BACKBLAZE_APPLICATION_KEY for backblaze storage." });
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(
    `Invalid environment configuration: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`
  );
}

const raw = parsed.data;
const hasBackblazeKeys = Boolean(stripQuotes(raw.BACKBLAZE_KEY_ID) && stripQuotes(raw.BACKBLAZE_APPLICATION_KEY));

export const env = {
  nodeEnv: raw.NODE_ENV,
  isProd: raw.NODE_ENV === "production",
  isTest: raw.NODE_ENV === "test",
  port: raw.PORT,
  trustProxyHops: raw.TRUST_PROXY_HOPS,
  publicBaseUrl: stripQuotes(raw.PUBLIC_BASE_URL) || `http://localhost:${raw.PORT}`,
  corsOrigins: raw.CORS_ORIGIN.split(",").map(stripQuotes).filter(Boolean),
  frontendUrl: stripQuotes(raw.FRONTEND_URL),
  mongodbUri: stripQuotes(raw.MONGODB_URI),

  jwtAdminSecret: stripQuotes(raw.JWT_ADMIN_SECRET),
  oauthJwtSecret: stripQuotes(raw.OAUTH_JWT_SECRET) || stripQuotes(raw.JWT_ALUM_SECRET),
  adminTokenTtl: stripQuotes(raw.ADMIN_TOKEN_TTL),
  oauthTokenTtlSeconds: raw.OAUTH_TOKEN_TTL_SECONDS,
  signedUrlTtlSeconds: raw.SIGNED_URL_TTL_SECONDS,
  idleTimeoutMinutes: raw.IDLE_TIMEOUT_MINUTES,

  documentEncryptionKey: stripQuotes(raw.DOCUMENT_ENCRYPTION_KEY),
  totpEncryptionKey: stripQuotes(raw.TOTP_ENCRYPTION_KEY),

  otpTtlMinutes: raw.OTP_TTL_MINUTES,
  otpMaxAttempts: raw.OTP_MAX_ATTEMPTS,
  otpLockMinutes: raw.OTP_LOCK_MINUTES,
  otpDevOverrideEmail: stripQuotes(raw.OTP_DEV_OVERRIDE_EMAIL).toLowerCase(),
  demoMode: raw.DEMO_MODE.toLowerCase() === "true",

  storageDriver: raw.STORAGE_DRIVER,
  uploadDir: path.resolve(process.cwd(), stripQuotes(raw.UPLOAD_DIR) || "./uploads"),

  backblaze: {
    configured: hasBackblazeKeys,
    keyId: stripQuotes(raw.BACKBLAZE_KEY_ID),
    keyName: stripQuotes(raw.BACKBLAZE_KEY_NAME),
    applicationKey: stripQuotes(raw.BACKBLAZE_APPLICATION_KEY),
    bucketId: stripQuotes(raw.BACKBLAZE_BUCKET_ID),
    bucketName: stripQuotes(raw.BACKBLAZE_BUCKET_NAME),
  },

  smtp: {
    host: stripQuotes(raw.SMTP_HOST),
    port: raw.SMTP_PORT,
    secure: raw.SMTP_SECURE.toLowerCase() === "true",
    user: stripQuotes(raw.SMTP_USER),
    pass: stripQuotes(raw.SMTP_PASS),
    from: stripQuotes(raw.MAIL_FROM),
    redirectTo: stripQuotes(raw.MAIL_REDIRECT_TO).toLowerCase(),
  },
  financeInbox: stripQuotes(raw.FINANCE_INBOX),
  fnfApproverEmail: stripQuotes(raw.FNF_APPROVER_EMAIL).toLowerCase(),

  kekaImport: {
    baseUrl: stripQuotes(raw.KEKA_API_BASE_URL),
    apiKey: stripQuotes(raw.KEKA_API_KEY),
    clientId: stripQuotes(raw.KEKA_CLIENT_ID),
    clientSecret: stripQuotes(raw.KEKA_CLIENT_SECRET),
    tokenUrl: stripQuotes(raw.KEKA_TOKEN_URL),
    webhookSecret: stripQuotes(raw.KEKA_WEBHOOK_SECRET),
  },
  zoAlumWebhookUrl: stripQuotes(raw.ZO_ALUM_WEBHOOK_URL),
  cosecSyncSecret: stripQuotes(raw.COSEC_SYNC_SECRET),
} as const;
