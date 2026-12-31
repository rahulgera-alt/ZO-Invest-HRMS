import bcrypt from "bcryptjs";
import { z } from "zod";
import { AuditLog } from "../../models/AuditLog";
import { Employee } from "../../models/Employee";
import { User } from "../../models/User";
import { ApiError } from "../../utils/ApiError";
import { asyncHandler } from "../../utils/asyncHandler";

export const setUserPasswordAdmin = asyncHandler(async (req, res) => {
  const { email, employeeId, password } = z
    .object({
      email: z.string().email().optional(),
      employeeId: z.string().min(1).optional(),
      password: z.string().min(8).max(128).regex(/[a-z]/i).regex(/\d/),
    })
    .refine((d) => Boolean(d.email || d.employeeId), { message: "Provide email or employeeId." })
    .parse(req.body ?? {});

  let emp = null;
  if (employeeId) {
    emp = await Employee.findOne({ $or: [{ kekaEmployeeId: employeeId }, { employeeNumber: employeeId.toUpperCase() }] });
  }
  const targetEmail = (email ?? emp?.email)?.trim().toLowerCase();
  if (!targetEmail) throw new ApiError(404, "Employee has no work email set.", "NO_EMAIL");
  if (!emp) emp = await Employee.findOne({ email: targetEmail });

  const passwordHash = await bcrypt.hash(password, 10);
  const existing = await User.findOne({ email: targetEmail });
  const user = existing
    ? await User.findOneAndUpdate(
        { _id: existing._id },
        { $set: { passwordHash, failedCount: 0, active: true, ...(emp ? { employeeId: emp._id } : {}) }, $unset: { lockedUntil: 1 } },
        { returnDocument: "after" }
      )
    : await User.create({
        email: targetEmail,
        name: emp?.displayName ?? targetEmail,
        passwordHash,
        role: emp?.role ?? "employee",
        employeeId: emp?._id,
        active: true,
      });

  await AuditLog.create({
    actorType: "user",
    actorId: req.user?.id,
    actorLabel: req.user?.name ?? "admin",
    action: "PASSWORD_SET",
    entity: "user",
    entityId: String(user!._id),
    summary: `Reset password for ${user!.email}`,
  });
  res.json({ succeeded: true, message: `Password updated for ${user!.email}.` });
});

export const changeOwnPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = z
    .object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(128).regex(/[a-z]/i).regex(/\d/) })
    .parse(req.body ?? {});
  const user = await User.findById(req.user?.id);
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new ApiError(401, "Current password is incorrect.", "INVALID_PASSWORD");
  }
  user.passwordHash = await bcrypt.hash(newPassword, 10);
  await user.save();
  res.json({ succeeded: true, message: "Password changed." });
});
