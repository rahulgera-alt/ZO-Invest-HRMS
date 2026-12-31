import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import { z } from "zod";
import { env } from "../../config/env";
import { sendMail } from "../../mail/mailer";
import { otpEmailTemplate, welcomeEmailTemplate } from "../../mail/templates";
import { ApiClient } from "../../models/ApiClient";
import { AuditLog } from "../../models/AuditLog";
import { Employee } from "../../models/Employee";
import { User } from "../../models/User";
import { createApiClient } from "../../services/oauthService";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";
import { generateOtp, sha256Hex } from "../../utils/crypto";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2),
  password: z.string().min(8).max(128).regex(/[a-z]/i).regex(/\d/),
  role: z.enum(["employee", "hr", "admin"]).default("employee"),
  employeeId: z.string().optional(),
  sendWelcomeEmail: z.boolean().default(false),
});

const otpRequestSchema = z.object({ email: z.string().email() });
const otpVerifySchema = z.object({ email: z.string().email(), otp: z.string().regex(/^\d{6}$/) });
const apiClientSchema = z.object({
  name: z.string().min(2),
  clientId: z.string().min(4).optional(),
  scopes: z.array(z.string()).optional(),
});

function signUserToken(u: { _id: unknown; email: string; name: string; role: string; employeeId?: unknown }) {
  return jwt.sign(
    {
      typ: "user",
      sub: String(u._id),
      email: u.email,
      name: u.name,
      role: u.role,
      ...(u.employeeId ? { employeeId: String(u.employeeId) } : {}),
    },
    env.jwtAdminSecret,
    { algorithm: "HS256", expiresIn: env.adminTokenTtl as SignOptions["expiresIn"] }
  );
}

export const login = asyncHandler(async (req, res) => {
  const input = loginSchema.parse(req.body ?? {});
  const email = input.email.trim().toLowerCase();
  const user = await User.findOne({ email, active: true });
  if (!user) throw new ApiError(401, "Invalid email or password.", "INVALID_CREDENTIALS");

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new ApiError(423, "Account temporarily locked due to repeated failed attempts.", "ACCOUNT_LOCKED");
  }

  const ok = await bcrypt.compare(input.password, user.passwordHash);
  if (!ok) {
    const fails = user.failedCount + 1;
    const lock = fails >= 5;
    user.failedCount = lock ? 0 : fails;
    user.lockedUntil = lock ? new Date(Date.now() + 15 * 60_000) : undefined;
    await user.save();
    throw new ApiError(lock ? 423 : 401, lock ? "Account locked for 15 minutes." : "Invalid email or password.", "INVALID_CREDENTIALS");
  }

  user.failedCount = 0;
  user.lockedUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  const token = signUserToken(user);
  await AuditLog.create({
    actorType: "user",
    actorId: String(user._id),
    actorLabel: user.name,
    action: "LOGIN",
    entity: "user",
    entityId: String(user._id),
    summary: `Signed in (${user.email})`,
  });

  res.json({
    succeeded: true,
    data: {
      token,
      user: { id: String(user._id), email: user.email, name: user.name, role: user.role },
    },
  });
});

export const me = asyncHandler(async (req, res) => {
  res.json({ succeeded: true, data: req.user });
});

export const getViewer = asyncHandler(async (req, res) => {
  if (!req.user) throw new ApiError(401, "Authentication required.", "UNAUTHORIZED");
  let emp = req.user.employeeId ? await Employee.findById(req.user.employeeId) : null;
  if (!emp) emp = await Employee.findOne({ email: req.user.email.toLowerCase() });
  if (!emp) {
    const count = await Employee.countDocuments();
    const [firstName, ...rest] = req.user.name.trim().split(/\s+/);
    emp = await Employee.create({
      kekaEmployeeId: crypto.randomUUID(),
      employeeNumber: `ZOI-${String(count + 1).padStart(4, "0")}`,
      firstName: firstName || req.user.email.split("@")[0],
      lastName: rest.join(" "),
      displayName: req.user.name || req.user.email,
      email: req.user.email.toLowerCase(),
      role: req.user.role,
      hrmsStatus: "active",
      employmentStatus: 0,
    });
    await User.updateOne({ _id: req.user.id }, { $set: { employeeId: emp._id } });
  }
  if (emp.employmentStatus === 1 || emp.hrmsStatus === "exited") {
    throw new ApiError(403, "Account has exited.", "EXITED");
  }
  const directCount = await Employee.countDocuments({
    employmentStatus: 0,
    "reportsTo.id": emp.kekaEmployeeId,
  });
  const role = emp.role ?? req.user.role;
  res.json({
    succeeded: true,
    data: {
      id: emp.kekaEmployeeId,
      code: emp.employeeNumber,
      name: emp.displayName,
      email: emp.email ?? req.user.email,
      role,
      isManager: directCount > 0,
      isPeopleAdmin: role === "admin" || role === "hr",
      via: "password" as const,
    },
  });
});

export const requestOtp = asyncHandler(async (req, res) => {
  const { email } = otpRequestSchema.parse(req.body ?? {});
  const normalized = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalized, active: true });
  if (!user) {
    // Generic response to avoid account enumeration.
    res.json({ succeeded: true, message: "If the email is registered, an OTP has been sent." });
    return;
  }
  if (user.otpLockedUntil && user.otpLockedUntil > new Date()) {
    throw new ApiError(429, "OTP temporarily locked. Try again later.", "OTP_LOCKED");
  }

  const otp = generateOtp(6);
  user.otpHash = sha256Hex(`${normalized}:${otp}`);
  user.otpExpiresAt = new Date(Date.now() + env.otpTtlMinutes * 60_000);
  user.otpAttempts = 0;
  await user.save();

  const recipient = !env.isProd && env.otpDevOverrideEmail ? env.otpDevOverrideEmail : user.email;
  const tpl = otpEmailTemplate(user.name, otp, env.otpTtlMinutes);
  const mail = await sendMail({ to: recipient, ...tpl });

  res.json({
    succeeded: true,
    message: "If the email is registered, an OTP has been sent.",
    ...(env.isProd ? {} : { mailMode: mail.mode }),
  });
});

export const verifyOtp = asyncHandler(async (req, res) => {
  const { email, otp } = otpVerifySchema.parse(req.body ?? {});
  const normalized = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalized, active: true });
  if (!user || !user.otpHash || !user.otpExpiresAt) {
    throw new ApiError(401, "Invalid or expired OTP.", "INVALID_OTP");
  }
  if (user.otpLockedUntil && user.otpLockedUntil > new Date()) {
    throw new ApiError(429, "OTP temporarily locked. Try again later.", "OTP_LOCKED");
  }
  if (user.otpExpiresAt < new Date()) {
    throw new ApiError(401, "OTP expired.", "OTP_EXPIRED");
  }

  if (sha256Hex(`${normalized}:${otp}`) !== user.otpHash) {
    const attempts = user.otpAttempts + 1;
    const lock = attempts >= env.otpMaxAttempts;
    user.otpAttempts = lock ? 0 : attempts;
    user.otpLockedUntil = lock ? new Date(Date.now() + env.otpLockMinutes * 60_000) : undefined;
    await user.save();
    throw new ApiError(lock ? 429 : 401, lock ? "Too many invalid OTP attempts." : "Invalid OTP.", "INVALID_OTP");
  }

  user.otpHash = undefined;
  user.otpExpiresAt = undefined;
  user.otpAttempts = 0;
  user.otpLockedUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  res.json({
    succeeded: true,
    data: {
      token: signUserToken(user),
      user: { id: String(user._id), email: user.email, name: user.name, role: user.role },
    },
  });
});

export const createUser = asyncHandler(async (req, res) => {
  const input = createUserSchema.parse(req.body ?? {});
  const passwordHash = await bcrypt.hash(input.password, 10);
  const user = await User.create({
    email: input.email.trim().toLowerCase(),
    name: input.name.trim(),
    passwordHash,
    role: input.role,
    employeeId: input.employeeId,
  });

  if (input.sendWelcomeEmail) {
    await sendMail({
      to: user.email,
      ...welcomeEmailTemplate(user.name, user.email, `${env.frontendUrl}/login`),
    });
  }

  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "admin",
    action: "USER_CREATED",
    entity: "user",
    entityId: String(user._id),
    summary: `Created user ${user.email} (${user.role})`,
  });

  res.status(201).json({
    succeeded: true,
    data: { id: String(user._id), email: user.email, name: user.name, role: user.role },
  });
});

export const createApiClientHandler = asyncHandler(async (req, res) => {
  const input = apiClientSchema.parse(req.body ?? {});
  const created = await createApiClient(input);
  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "admin",
    action: "API_CLIENT_CREATED",
    entity: "api_client",
    entityId: created.clientId,
    summary: `Created OAuth API client "${input.name}" (${created.clientId})`,
  });
  res.status(201).json({
    succeeded: true,
    data: {
      name: created.client.name,
      clientId: created.clientId,
      clientSecret: created.clientSecret, // shown only once
      apiKey: created.apiKey, // shown only once
      scopes: created.client.scopes,
    },
  });
});

export const listApiClients = asyncHandler(async (_req, res) => {
  const rows = await ApiClient.find()
    .select({ name: 1, clientId: 1, scopes: 1, active: 1, lastUsedAt: 1, createdAt: 1 })
    .sort({ createdAt: -1 });
  res.json({ succeeded: true, data: rows });
});
