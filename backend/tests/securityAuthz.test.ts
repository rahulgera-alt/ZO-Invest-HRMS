import bcrypt from "bcryptjs";
import fs from "fs/promises";
import { MongoMemoryServer } from "mongodb-memory-server";
import path from "path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectDatabase, disconnectDatabase } from "../config/database";
import { env } from "../config/env";
import { createApp } from "../index";
import { Employee } from "../models/Employee";
import { InboxItem } from "../models/Inbox";
import { Candidate } from "../models/Onboarding";
import { User } from "../models/User";

let mongo: MongoMemoryServer;
const app = createApp();

let adminToken = "";
let mgrToken = "";
let emp1Token = "";
let emp2Token = "";
let mgrKey = "";
let emp1Key = "";
let emp2Key = "";
let emp1UserId = "";
let emp2UserId = "";
let leaveTypeId = "";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await connectDatabase(mongo.getUri());

  const pwHash = await bcrypt.hash("Pass1234", 10);
  await User.create({ email: "admin@test.local", name: "Admin", passwordHash: pwHash, role: "admin" });
  adminToken = (await request(app).post("/api/hrms/auth/login").send({ email: "admin@test.local", password: "Pass1234" })).body.data.token;

  const auth = { Authorization: `Bearer ${adminToken}` };
  const mgr = await request(app).post("/api/hrms/org/add-employee").set(auth).send({
    firstName: "Maya",
    lastName: "Manager",
    email: "maya@test.local",
    password: "Pass1234",
  });
  mgrKey = mgr.body.data.kekaEmployeeId;
  mgrToken = (await request(app).post("/api/hrms/auth/login").send({ email: "maya@test.local", password: "Pass1234" })).body.data.token;

  const e1 = await request(app).post("/api/hrms/org/add-employee").set(auth).send({
    firstName: "Emp",
    lastName: "One",
    email: "emp1@test.local",
    managerId: mgrKey,
    password: "Pass1234",
  });
  emp1Key = e1.body.data.kekaEmployeeId;
  const e1Login = await request(app).post("/api/hrms/auth/login").send({ email: "emp1@test.local", password: "Pass1234" });
  emp1Token = e1Login.body.data.token;
  emp1UserId = e1Login.body.data.user.id;

  const e2 = await request(app).post("/api/hrms/org/add-employee").set(auth).send({
    firstName: "Emp",
    lastName: "Two",
    email: "emp2@test.local",
    password: "Pass1234",
  });
  emp2Key = e2.body.data.kekaEmployeeId;
  const e2Login = await request(app).post("/api/hrms/auth/login").send({ email: "emp2@test.local", password: "Pass1234" });
  emp2Token = e2Login.body.data.token;
  emp2UserId = e2Login.body.data.user.id;

  const lt = await request(app).post("/api/hrms/lookups/leave-types").set(auth).send({ name: "Earned Leave", identifier: "EL", isPaid: true });
  leaveTypeId = lt.body.data.externalId;
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongo) await mongo.stop();
  await fs.rm(path.resolve(env.uploadDir), { recursive: true, force: true });
});

describe("HRMS backend authorization & validation hardening", () => {
  it("enforces MIME and extension allowlists on file uploads", async () => {
    const auth = { Authorization: `Bearer ${emp1Token}` };
    const html = await request(app)
      .post("/api/hrms/files")
      .set(auth)
      .attach("file", Buffer.from("<script>alert(1)</script>"), { filename: "xss.html", contentType: "text/html" });
    expect(html.status).toBe(400);

    const svg = await request(app)
      .post("/api/hrms/files")
      .set(auth)
      .attach("file", Buffer.from("<svg></svg>"), { filename: "bad.svg", contentType: "image/svg+xml" });
    expect(svg.status).toBe(400);

    const spoofed = await request(app)
      .post("/api/hrms/files")
      .set(auth)
      .attach("file", Buffer.from("#!/bin/sh"), { filename: "evil.sh", contentType: "text/plain" });
    expect(spoofed.status).toBe(400);
  });

  it("blocks access to other employees' attendance request files and candidate docs", async () => {
    const up = await request(app)
      .post("/api/hrms/files")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .attach("file", Buffer.from("%PDF-1.4\n%%EOF"), { filename: "proof.pdf", contentType: "application/pdf" });
    expect(up.status).toBe(201);
    const fileId = up.body.data.id;

    await request(app)
      .post("/api/hrms/attendance/requests")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ employeeId: emp1Key, kind: "wfh", fromDate: "2026-12-20", toDate: "2026-12-20", payload: { fileId }, reason: "Doctor visit" })
      .expect(201);

    // Unrelated employee denied on both meta and download; manager allowed.
    expect((await request(app).get(`/api/hrms/files/${fileId}/meta`).set({ Authorization: `Bearer ${emp2Token}` })).status).toBe(403);
    expect((await request(app).get(`/api/hrms/files/${fileId}`).set({ Authorization: `Bearer ${emp2Token}` })).status).toBe(403);
    expect((await request(app).get(`/api/hrms/files/${fileId}`).set({ Authorization: `Bearer ${mgrToken}` })).status).toBe(200);

    // Candidate document blocked for regular employees
    const candRes = await request(app)
      .post("/api/hrms/onboarding/candidates")
      .set({ Authorization: `Bearer ${adminToken}` })
      .send({ firstName: "New", lastName: "Joiner", email: "new@test.local" });
    const candToken = candRes.body.data.token;
    const candDoc = await request(app)
      .post(`/api/hrms/public/join/${candToken}/docs/0`)
      .attach("file", Buffer.from("%PDF-1.4\n%%EOF"), { filename: "pan.pdf", contentType: "application/pdf" });
    expect(candDoc.status).toBe(200);
    expect((await request(app).get(`/api/hrms/files/${candDoc.body.fileId}`).set({ Authorization: `Bearer ${emp1Token}` })).status).toBe(403);
    expect((await request(app).get(`/api/hrms/files/${candDoc.body.fileId}`).set({ Authorization: `Bearer ${adminToken}` })).status).toBe(200);
    expect(await Candidate.countDocuments({ externalId: candRes.body.data.externalId })).toBe(1);
  });

  it("enforces ownership and scoping on leave and attendance endpoints", async () => {
    // Employee cannot create leave for another user or pre-approved leave
    const otherLeave = await request(app)
      .post("/api/hrms/leave/requests")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ employeeId: emp2Key, leaveTypeId, fromDate: "2026-12-22", toDate: "2026-12-22", numberOfDays: 1, status: "pending" });
    expect(otherLeave.status).toBe(403);

    const selfApprove = await request(app)
      .post("/api/hrms/leave/requests")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ employeeId: emp1Key, leaveTypeId, fromDate: "2026-12-22", toDate: "2026-12-22", numberOfDays: 1, status: "approved" });
    expect(selfApprove.status).toBe(403);

    // Self pending leave succeeds; emp2 cannot read emp1's leave
    const okLeave = await request(app)
      .post("/api/hrms/leave/requests")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ employeeId: emp1Key, leaveTypeId, fromDate: "2026-12-22", toDate: "2026-12-22", numberOfDays: 1, status: "recorded" });
    expect(okLeave.status).toBe(201);
    expect(okLeave.body.data.status).toBe("pending"); // forced pending when no plan overrides requiresApproval

    const emp2List = await request(app).get("/api/hrms/leave/requests").set({ Authorization: `Bearer ${emp2Token}` });
    expect(emp2List.body.data).toHaveLength(0);
    expect((await request(app).get(`/api/hrms/leave/requests?employeeId=${emp1Key}`).set({ Authorization: `Bearer ${emp2Token}` })).status).toBe(403);

    // Manager can read and update direct report's attendance day; unrelated emp2 cannot
    const mgrAtt = await request(app)
      .put("/api/hrms/attendance/days")
      .set({ Authorization: `Bearer ${mgrToken}` })
      .send({ employeeId: emp1Key, date: "2026-12-18", remark: "WFH" });
    expect(mgrAtt.status).toBe(200);
    expect((await request(app).get(`/api/hrms/attendance?employeeId=${emp1Key}`).set({ Authorization: `Bearer ${mgrToken}` })).status).toBe(200);
    expect((await request(app).get(`/api/hrms/attendance?employeeId=${emp1Key}`).set({ Authorization: `Bearer ${emp2Token}` })).status).toBe(403);
  });

  it("prevents inbox hijacking, bad links, and audit/activity spoofing", async () => {
    const badLink = await request(app)
      .post("/api/hrms/inbox")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ kind: "test", title: "Bad", link: "javascript:alert(1)" });
    expect(badLink.status).toBe(400);

    const badNotif = await request(app)
      .post("/api/hrms/notifications")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ recipients: [emp2Key], title: "Phish", link: "https://evil.example" });
    expect(badNotif.status).toBe(400);

    const item = await InboxItem.create({ kind: "leave.approval", title: "Emp2 Item", assigneeId: emp2Key, subjectId: emp2Key, dedupeKey: "priv:emp2" });
    expect((await request(app).patch(`/api/hrms/inbox/${item.externalId}`).set({ Authorization: `Bearer ${emp1Token}` }).send({ status: "done" })).status).toBe(403);

    await request(app).post("/api/hrms/inbox/close-key").set({ Authorization: `Bearer ${emp1Token}` }).send({ dedupeKey: "priv:emp2" }).expect(200);
    expect((await InboxItem.findById(item._id))?.status).toBe("pending");

    const audit = await request(app)
      .post("/api/hrms/audit-logs")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ actorId: null, actorLabel: "System", action: "TEST", entity: "x", summary: "spoof attempt" });
    expect(audit.status).toBe(201);
    expect(audit.body.data.actorType).toBe("user");
    expect(audit.body.data.actorId).toBe(emp1Key);

    const act = await request(app)
      .post("/api/hrms/activity")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ ref: "r:1", actorId: emp2Key, actorLabel: "Emp Two", action: "spoof" });
    expect(act.status).toBe(201);
    expect(act.body.data.actorId).toBe(emp1Key);
  });

  it("enforces lifecycle authz (exits, confidential jobs, requisitions, job Zod patch, scorecards)", async () => {
    // Non-admin cannot initiate termination on another employee or finalize own exit
    expect(
      (await request(app).post("/api/hrms/exits").set({ Authorization: `Bearer ${emp1Token}` }).send({ employeeId: emp2Key, type: "termination", reason: "No" })).status
    ).toBe(403);

    const selfExit = await request(app)
      .post("/api/hrms/exits")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ employeeId: emp1Key, type: "resignation", reason: "Better offer" });
    expect(selfExit.status).toBe(201);
    const exitId = selfExit.body.data.externalId;

    expect((await request(app).patch(`/api/hrms/exits/${exitId}`).set({ Authorization: `Bearer ${emp1Token}` }).send({ status: "exited" })).status).toBe(403);
    expect((await request(app).patch(`/api/hrms/exits/${exitId}`).set({ Authorization: `Bearer ${emp1Token}` }).send({ fnfStatus: "settled" })).status).toBe(403);
    expect((await request(app).post(`/api/hrms/exits/${exitId}/survey`).set({ Authorization: `Bearer ${emp2Token}` }).send({ q: "no" })).status).toBe(403);

    // Confidential job hidden from non-team employees; updateJob rejects unknown keys
    const confJob = await request(app)
      .post("/api/hrms/hire/jobs")
      .set({ Authorization: `Bearer ${adminToken}` })
      .send({ title: "Secret VP Role", visibility: "confidential" });
    const confId = confJob.body.data.externalId;
    const empJobs = await request(app).get("/api/hrms/hire/jobs").set({ Authorization: `Bearer ${emp1Token}` });
    expect(empJobs.body.data.some((j: { externalId: string }) => j.externalId === confId)).toBe(false);
    expect((await request(app).get(`/api/hrms/hire/jobs/${confId}`).set({ Authorization: `Bearer ${emp1Token}` })).status).toBe(403);
    expect((await request(app).patch(`/api/hrms/hire/jobs/${confId}`).set({ Authorization: `Bearer ${adminToken}` }).send({ __proto__: {}, bogusField: 123 })).status).toBe(400);

    // Regular employee cannot raise requisition; manager can
    expect(
      (await request(app).post("/api/hrms/hire/requisitions").set({ Authorization: `Bearer ${emp1Token}` }).send({ title: "Dev", dueDate: "2027-02-01" })).status
    ).toBe(403);
    expect(
      (await request(app).post("/api/hrms/hire/requisitions").set({ Authorization: `Bearer ${mgrToken}` }).send({ title: "Dev", dueDate: "2027-02-01" })).status
    ).toBe(201);

    // Internal open job allows employee referral, blocks arbitrary stage injection
    const openJob = await request(app)
      .post("/api/hrms/hire/jobs")
      .set({ Authorization: `Bearer ${adminToken}` })
      .send({ title: "Open Dev", visibility: "offline", internal: true });
    const refApp = await request(app)
      .post("/api/hrms/hire/applications")
      .set({ Authorization: `Bearer ${emp1Token}` })
      .send({ jobId: openJob.body.data.externalId, firstName: "Ref", lastName: "Friend", email: "friend@test.local", source: "Employee referral", stage: "Preboarding" });
    expect(refApp.status).toBe(201);
    expect(refApp.body.data.stage).toBe("Sourced");
    expect(refApp.body.data.referredBy).toBe(emp1Key);

    const iv = await request(app)
      .post("/api/hrms/hire/interviews")
      .set({ Authorization: `Bearer ${adminToken}` })
      .send({ applicationId: refApp.body.data.externalId, stage: "Screening", startsAt: "2027-01-10T10:00:00.000Z", interviewerIds: [mgrKey] });
    expect(
      (await request(app).post("/api/hrms/hire/scorecards").set({ Authorization: `Bearer ${emp2Token}` }).send({ interviewId: iv.body.data.externalId, applicationId: refApp.body.data.externalId, recommendation: "yes" })).status
    ).toBe(403);
  });

  it("immediately revokes deactivated and exited accounts in requireUserJwt", async () => {
    await User.updateOne({ _id: emp2UserId }, { $set: { active: false } });
    expect((await request(app).get("/api/hrms/auth/me").set({ Authorization: `Bearer ${emp2Token}` })).status).toBe(401);

    const e1Doc = await User.findById(emp1UserId).lean();
    await Employee.updateOne({ _id: e1Doc?.employeeId }, { $set: { employmentStatus: 1, hrmsStatus: "exited" } });
    expect((await request(app).get("/api/hrms/auth/me").set({ Authorization: `Bearer ${emp1Token}` })).status).toBe(403);
  });
});
