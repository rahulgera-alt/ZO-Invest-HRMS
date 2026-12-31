import bcrypt from "bcryptjs";
import fs from "fs/promises";
import { MongoMemoryServer } from "mongodb-memory-server";
import path from "path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectDatabase, disconnectDatabase } from "../config/database";
import { env } from "../config/env";
import { createApp } from "../index";
import { User } from "../models/User";

let mongo: MongoMemoryServer;
const app = createApp();
let adminToken = "";
let oauthToken = "";
let empUuid = "";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await connectDatabase(mongo.getUri());
  await User.create({
    email: "hr@winzogames.com",
    name: "HR Admin",
    passwordHash: await bcrypt.hash("HrPass1234", 10),
    role: "admin",
  });
  const loginRes = await request(app).post("/api/hrms/auth/login").send({ email: "hr@winzogames.com", password: "HrPass1234" });
  adminToken = loginRes.body.data.token;

  const clientRes = await request(app)
    .post("/api/hrms/auth/api-clients")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({ name: "ZO Alum" });
  const tokRes = await request(app)
    .post("/connect/token")
    .type("form")
    .send({
      grant_type: "kekaapi",
      scope: "kekaapi",
      client_id: clientRes.body.data.clientId,
      client_secret: clientRes.body.data.clientSecret,
      api_key: clientRes.body.data.apiKey,
    });
  oauthToken = tokRes.body.access_token;

  const empRes = await request(app)
    .post("/api/hrms/org/add-employee")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      firstName: "Rohan",
      lastName: "Kapoor",
      email: "rohan@winzogames.com",
      department: "Engineering",
      designation: "Backend Engineer",
      joiningDate: "2025-01-01",
    });
  empUuid = empRes.body.data.kekaEmployeeId;
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongo) await mongo.stop();
  await fs.rm(path.resolve(env.uploadDir), { recursive: true, force: true });
});

describe("Full HRMS Backend Module Parity", () => {
  it("handles Time settings, holidays, web clock, regularization, and COSEC sync (locking respected)", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };

    await request(app).post("/api/hrms/time/holidays").set(auth).send({ date: "2026-12-25", name: "Christmas" }).expect(201);
    const clock = await request(app).post("/api/hrms/attendance/clock").set(auth).send({ employeeId: empUuid, direction: "IN" });
    expect(clock.status).toBe(200);

    // Regularize day (locks it against COSEC)
    await request(app)
      .post("/api/hrms/attendance/regularize")
      .set(auth)
      .send({ employeeId: empUuid, date: "2026-12-10", status: "wfh", note: "Approved WFH" })
      .expect(200);

    // Reject unauthorized COSEC
    await request(app).post("/api/integrations/cosec").set("Content-Type", "text/plain").send("UserID|ProcessDate\n").expect(401);

    // Push COSEC data (1 locked day + 1 new day)
    const cosecPayload = [
      "UserID|UserName|ProcessDate|Punch1|Punch2",
      "BIO-1|Rohan Kapoor|10/12/2026|10/12/2026 09:50:00|10/12/2026 19:00:00",
      "BIO-1|Rohan Kapoor|11/12/2026|11/12/2026 10:15:00|11/12/2026 19:10:00",
      "<EOT>",
    ].join("\n");
    const sync = await request(app)
      .post("/api/integrations/cosec")
      .set("Authorization", `Bearer ${env.cosecSyncSecret}`)
      .set("Content-Type", "text/plain")
      .send(cosecPayload);
    expect(sync.status).toBe(200);
    expect(sync.body.skippedLocked).toBe(1);
    expect(sync.body.written).toBe(1);
  });

  it("handles Leave plans, sandwich rule, approvals, inbox, credits, and year-end carry-forward", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const lt = await request(app).post("/api/hrms/lookups/leave-types").set(auth).send({ name: "Earned Leave", identifier: "EL", isPaid: true });
    const leaveTypeId = lt.body.data.externalId;

    await request(app)
      .put("/api/hrms/leave/plans")
      .set(auth)
      .send({
        name: "Default Plan",
        isDefault: true,
        types: [{ leaveTypeId, configured: true, accrual: "monthly_upfront", quota: 24, sandwich: true, requiresApproval: true, yearEnd: "carry", yearEndCap: 10 }],
      })
      .expect(201);

    await request(app)
      .post("/api/hrms/leave/credits")
      .set(auth)
      .send({ employeeId: empUuid, leaveTypeId, days: 15, effectiveOn: "2026-01-01", reason: "Opening balance", source: "opening" })
      .expect(201);

    // Fri 2026-12-04 to Mon 2026-12-07 with sandwich = 4 days
    const apply = await request(app)
      .post("/api/hrms/leave/apply")
      .set(auth)
      .send({ employeeId: empUuid, leaveTypeId, fromDate: "2026-12-04", toDate: "2026-12-07", note: "Family trip" });
    expect(apply.status).toBe(201);
    expect(apply.body.data.numberOfDays).toBe(4);
    expect(apply.body.data.status).toBe("pending");

    const inbox = await request(app).get("/api/hrms/inbox").set(auth);
    expect(inbox.body.data.some((i: { dedupeKey?: string }) => i.dedupeKey === `leave:${apply.body.data.externalId}`)).toBe(true);

    const approve = await request(app).patch(`/api/hrms/leave/requests/${apply.body.data.externalId}`).set(auth).send({ status: "approved", decisionNote: "Enjoy!" });
    expect(approve.status).toBe(200);

    const ye = await request(app).post("/api/hrms/leave/year-end").set(auth).send({ year: 2026 });
    expect(ye.status).toBe(200);
    expect(ye.body.processed).toBe(1);
  });

  it("handles Home feed, quick links, policy docs + ack, and anonymous feedback", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const post = await request(app).post("/api/hrms/content/posts").set(auth).send({ kind: "poll", body: "Offsite venue?", payload: { options: ["Goa", "Rishikesh"] } });
    expect(post.status).toBe(201);
    await request(app).post(`/api/hrms/content/posts/${post.body.data.externalId}/like`).set(auth).expect(200);
    await request(app).post(`/api/hrms/content/posts/${post.body.data.externalId}/vote`).set(auth).send({ option: 1 }).expect(200);
    await request(app).post(`/api/hrms/content/posts/${post.body.data.externalId}/comments`).set(auth).send({ body: "Goa!" }).expect(201);

    const pdf = Buffer.from("%PDF-1.4\n% Policy\n%%EOF\n", "utf8");
    const doc = await request(app)
      .post("/api/hrms/content/documents")
      .set(auth)
      .field("title", "Code of Conduct")
      .field("requiresAck", "true")
      .attach("file", pdf, { filename: "coc.pdf", contentType: "application/pdf" });
    expect(doc.status).toBe(201);
    const ack = await request(app).post(`/api/hrms/content/documents/${doc.body.data.externalId}/ack`).set(auth);
    expect(ack.body.ackedCount).toBe(1);

    const fb = await request(app).post("/api/hrms/forms/feedback").set(auth).send({ anonymous: true, data: { message: "Anonymous note" } });
    expect(fb.status).toBe(201);
    expect(fb.body.data.employeeId).toBeUndefined();
  });

  it("runs Hire → Onboarding → Employee pipeline and public /careers & /join/:token portals", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    await request(app)
      .post("/api/hrms/onboarding/templates")
      .set(auth)
      .send({ title: "Collect laptop", owner: "hr", stage: "joining_day", days: 0 })
      .expect(201);

    const reqRes = await request(app)
      .post("/api/hrms/hire/requisitions")
      .set(auth)
      .send({ title: "Product Designer", department: "Design", dueDate: "2027-01-31" });
    expect(reqRes.status).toBe(201);
    await request(app).patch(`/api/hrms/hire/requisitions/${reqRes.body.data.externalId}`).set(auth).send({ status: "approved" }).expect(200);

    const jobRes = await request(app)
      .post("/api/hrms/hire/jobs")
      .set(auth)
      .send({ title: "Product Designer", department: "Design", visibility: "online", requisitionId: reqRes.body.data.externalId });
    expect(jobRes.status).toBe(201);
    const jobId = jobRes.body.data.externalId;

    // Public careers listing & apply
    const careers = await request(app).get("/api/hrms/public/careers");
    expect(careers.body.data.some((j: { externalId: string }) => j.externalId === jobId)).toBe(true);
    const apply = await request(app)
      .post(`/api/hrms/public/careers/${jobId}/apply`)
      .field("firstName", "Ananya")
      .field("lastName", "Iyer")
      .field("email", "ananya@example.com");
    expect(apply.status).toBe(201);
    const appId = apply.body.data.id;

    // Schedule interview & export .ics
    const iv = await request(app)
      .post("/api/hrms/hire/interviews")
      .set(auth)
      .send({ applicationId: appId, stage: "Screening", startsAt: "2027-01-05T05:00:00.000Z", minutes: 45, mode: "video" });
    expect(iv.status).toBe(201);
    const ics = await request(app).get(`/api/hrms/hire/interviews/${iv.body.data.externalId}/ics`).set(auth);
    expect(ics.status).toBe(200);
    expect(ics.text).toContain("BEGIN:VCALENDAR");

    // Move to Preboarding → auto-creates Candidate with portal token
    const move = await request(app).patch(`/api/hrms/hire/applications/${appId}/stage`).set(auth).send({ stage: "Preboarding" });
    expect(move.body.data.candidateId).toBeTruthy();
    const candId = move.body.data.candidateId;
    const candRes = await request(app).get(`/api/hrms/onboarding/candidates/${candId}`).set(auth);
    const portalToken = candRes.body.data.token;

    await request(app).post(`/api/hrms/onboarding/candidates/${candId}/offer`).set(auth).send({ ctc: "1800000", joiningDate: "2027-02-01", letter: "Welcome aboard Ananya! We are happy to offer you the role." }).expect(200);
    await request(app).get(`/api/hrms/public/join/${portalToken}`).expect(200);
    await request(app).post(`/api/hrms/public/join/${portalToken}/respond`).send({ decision: "accept" }).expect(200);
    await request(app)
      .post(`/api/hrms/public/join/${portalToken}/docs/0`)
      .attach("file", Buffer.from("%PDF-1.4\n%%EOF"), { filename: "pan.pdf", contentType: "application/pdf" })
      .expect(200);
    await request(app).patch(`/api/hrms/onboarding/candidates/${candId}/docs/0`).set(auth).send({ status: "verified" }).expect(200);
    await request(app).put(`/api/hrms/onboarding/candidates/${candId}/bgv`).set(auth).send({ status: "clear" }).expect(200);

    const hired = await request(app).post(`/api/hrms/onboarding/candidates/${candId}/hire`).set(auth);
    expect(hired.status).toBe(201);
    const tasks = await request(app).get(`/api/hrms/onboarding/tasks?employeeId=${hired.body.data.employee.kekaEmployeeId}`).set(auth);
    expect(tasks.body.data).toHaveLength(1);
  });

  it("runs Exit workflow and syncs Relieved employee + F&F immediately into Keka v1 API", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    await request(app).post("/api/hrms/exits/templates").set(auth).send({ title: "Return laptop", owner: "employee", daysBefore: 0 }).expect(201);

    const exitRes = await request(app)
      .post("/api/hrms/exits")
      .set(auth)
      .send({ employeeId: empUuid, type: "resignation", reason: "Better opportunity", noticeDate: "2026-11-01" });
    expect(exitRes.status).toBe(201);
    const exitId = exitRes.body.data.externalId;

    await request(app).post(`/api/hrms/exits/${exitId}/review`).set(auth).send({ action: "accept", lastWorkingDay: "2026-12-01" }).expect(200);
    const detail = await request(app).get(`/api/hrms/exits/${exitId}`).set(auth);
    expect(detail.body.data.tasks).toHaveLength(1);

    await request(app).post(`/api/hrms/exits/${exitId}/survey`).set(auth).send({ rejoin: "Yes" }).expect(200);
    await request(app).post(`/api/hrms/exits/${exitId}/finalize`).set(auth).send({ rehire: "yes", fnfStatus: "pending" }).expect(200);

    // Keka v1 API immediately reflects Relieved status & F&F record for zo-alum-demo!
    const kRelieved = await request(app)
      .get(`/api/v1/hris/employees?employmentStatus=Relieved&employeeIds=${empUuid}`)
      .set("Authorization", `Bearer ${oauthToken}`);
    expect(kRelieved.body.totalRecords).toBe(1);
    expect(kRelieved.body.data[0].employmentStatus).toBe(1);

    const kFnf = await request(app)
      .get(`/api/v1/payroll/employees/fnf?employeeIds=${empUuid}`)
      .set("Authorization", `Bearer ${oauthToken}`);
    expect(kFnf.body.totalRecords).toBe(1);
    expect(kFnf.body.data[0].okToRehire).toBe(true);
  });

  it("supports org dashboard, search, org tree, and CSV exports", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const dash = await request(app).get("/api/hrms/org/dashboard").set(auth);
    expect(dash.status).toBe(200);
    expect(dash.body.data.total).toBeGreaterThanOrEqual(2);

    const search = await request(app).get("/api/hrms/search?q=Rohan").set(auth);
    expect(search.body.data.employees.length).toBeGreaterThanOrEqual(1);

    const csvPeople = await request(app).get("/api/hrms/export/people").set(auth);
    expect(csvPeople.status).toBe(200);
    expect(csvPeople.text).toContain("Rohan Kapoor");

    const csvAtt = await request(app).get("/api/hrms/export/attendance").set(auth);
    expect(csvAtt.status).toBe(200);
    expect(csvAtt.text).toContain("Employee Number");
  });

  it("serves native UUID REST endpoints for viewer, settings, files, privacy, and leave/hire helpers", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };

    const viewer = await request(app).get("/api/hrms/auth/viewer").set(auth);
    expect(viewer.status).toBe(200);
    expect(typeof viewer.body.data.id).toBe("string");
    expect(viewer.body.data.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(viewer.body.data.isPeopleAdmin).toBe(true);

    await request(app).put("/api/hrms/settings/company").set(auth).send({ value: { name: "ZOInvest" } }).expect(200);
    const settings = await request(app).get("/api/hrms/settings").set(auth);
    expect(settings.status).toBe(200);
    expect(settings.body.data.company.name).toBe("ZOInvest");

    const leaveTypes = await request(app).get("/api/hrms/leave/types").set(auth);
    expect(leaveTypes.status).toBe(200);
    expect(leaveTypes.body.data.length).toBeGreaterThanOrEqual(1);
    expect(typeof leaveTypes.body.data[0].externalId).toBe("string");

    const yearEnd = await request(app).get("/api/hrms/leave/year-end").set(auth);
    expect(yearEnd.status).toBe(200);
    expect(Array.isArray(yearEnd.body.data)).toBe(true);

    const scorecards = await request(app).get("/api/hrms/hire/scorecards").set(auth);
    expect(scorecards.status).toBe(200);
    expect(Array.isArray(scorecards.body.data)).toBe(true);

    const samplePdf = Buffer.from("%PDF-1.4\n% Native file\n%%EOF\n", "utf8");
    const up = await request(app)
      .post("/api/hrms/files")
      .set(auth)
      .attach("file", samplePdf, { filename: "native.pdf", contentType: "application/pdf" });
    expect(up.status).toBe(201);
    expect(typeof up.body.data.id).toBe("string");
    expect(up.body.data.id).toMatch(/^[0-9a-f-]{36}$/i);

    const meta = await request(app).get(`/api/hrms/files/${up.body.data.id}/meta`).set(auth);
    expect(meta.status).toBe(200);
    expect(meta.body.data.name).toBe("native.pdf");

    const dl = await request(app).get(`/api/hrms/files/${up.body.data.id}`).set(auth);
    expect(dl.status).toBe(200);
    expect(Buffer.from(dl.body).equals(samplePdf)).toBe(true);

    const dayPut = await request(app)
      .put("/api/hrms/attendance/days")
      .set(auth)
      .send({ employeeId: empUuid, date: "2026-12-15", firstIn: "10:00:00", lastOut: null, remark: "Present" });
    expect(dayPut.status).toBe(200);
    expect(dayPut.body.data.firstIn).toBe("10:00:00");
    expect(dayPut.body.data.lastOut).toBeUndefined();
  });
});
