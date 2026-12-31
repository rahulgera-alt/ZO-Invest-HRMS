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
let payGroupId = "";
let payCycleId = "";
let payBatchId = "";
let docTypeId = "";
let leaveTypeId = "";

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await connectDatabase(mongo.getUri());
  await User.create({
    email: "admin@winzogames.com",
    name: "Test Admin",
    passwordHash: await bcrypt.hash("AdminPass123", 10),
    role: "admin",
  });
});

afterAll(async () => {
  await disconnectDatabase();
  if (mongo) await mongo.stop();
  await fs.rm(path.resolve(env.uploadDir), { recursive: true, force: true });
});

describe("ZOInvest HRMS Backend — Keka v1 Compatibility & HRMS CRUD", () => {
  it("reports healthy status", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.database).toBe("connected");
  });

  it("rejects unauthenticated access to /api/v1 and /api/hrms", async () => {
    const r1 = await request(app).get("/api/v1/hris/employees");
    const r2 = await request(app).get("/api/hrms/employees");
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
  });

  it("logs in admin and issues Keka-compatible OAuth token via POST /connect/token", async () => {
    const loginRes = await request(app)
      .post("/api/hrms/auth/login")
      .send({ email: "admin@winzogames.com", password: "AdminPass123" });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.data.token;
    expect(adminToken).toBeTruthy();

    const clientRes = await request(app)
      .post("/api/hrms/auth/api-clients")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "ZO Alum Test" });
    expect(clientRes.status).toBe(201);
    const { clientId, clientSecret, apiKey } = clientRes.body.data;

    // Wrong secret rejected with OAuth2 error envelope
    const badTok = await request(app)
      .post("/connect/token")
      .type("form")
      .send({ grant_type: "kekaapi", scope: "kekaapi", client_id: clientId, client_secret: "wrong", api_key: apiKey });
    expect(badTok.status).toBe(401);
    expect(badTok.body.error).toBe("invalid_client");
    expect(badTok.body.error_description).toBeTruthy();

    // Valid token issued
    const tokRes = await request(app)
      .post("/connect/token")
      .type("form")
      .send({ grant_type: "kekaapi", scope: "kekaapi", client_id: clientId, client_secret: clientSecret, api_key: apiKey });
    expect(tokRes.status).toBe(200);
    expect(tokRes.body.token_type).toBe("Bearer");
    expect(tokRes.body.expires_in).toBe(86400);
    oauthToken = tokRes.body.access_token;
  });

  it("seeds HRMS records via admin endpoints and serves them identically via /api/v1/*", async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };

    // Lookups
    const np = await request(app).post("/api/hrms/lookups/notice-periods").set(auth).send({ title: "60 Days", durationInDays: 60 });
    expect(np.status).toBe(201);
    const er = await request(app).post("/api/hrms/lookups/exit-reasons").set(auth).send({ name: "Better Offer", exitType: 0 });
    expect(er.status).toBe(201);
    const lt = await request(app).post("/api/hrms/lookups/leave-types").set(auth).send({ name: "Earned Leave", identifier: "EL", isPaid: true });
    expect(lt.status).toBe(201);
    leaveTypeId = lt.body.data.externalId;
    const dt = await request(app).post("/api/hrms/lookups/document-types").set(auth).send({ name: "Relieving Letter" });
    expect(dt.status).toBe(201);
    docTypeId = dt.body.data.externalId;

    // Create relieved employee
    const empRes = await request(app)
      .post("/api/hrms/employees")
      .set(auth)
      .send({
        employeeNumber: "ZOI-9001",
        firstName: "Priya",
        lastName: "Verma",
        email: "priya@winzogames.com",
        personalEmail: "priya.personal@example.com",
        department: "Finance",
        designation: "Analyst",
        location: "New Delhi",
        joiningDate: "2024-01-10",
        exitDate: "2026-11-30",
        exitType: 0,
        exitReason: "Better Offer",
        noticePeriodDays: 60,
        employmentStatus: 1,
        reportsTo: { id: "mgr-1", employeeNumber: "ZOI-0001", firstName: "Aman", lastName: "Pandey", displayName: "Aman Pandey", email: "aman@winzogames.com" },
      });
    expect(empRes.status).toBe(201);
    empUuid = empRes.body.data.kekaEmployeeId;

    // Financial details
    await request(app)
      .put(`/api/hrms/employees/${empUuid}/financial-details`)
      .set(auth)
      .send({
        panNumber: "ABCDE1234F",
        bankDetails: { name: "HDFC Bank", accountNumber: "1234567890", ifscCode: "HDFC0000123", nameOnTheAccount: "Priya Verma" },
        pfAccountInformation: { universalAccountNumber: "100112233445", pfNumber: "PF-01" },
      })
      .expect(200);

    // Salary + Master
    await request(app).post("/api/hrms/payroll/salary-components").set(auth).send({ identifier: "BASIC", title: "Basic" }).expect(201);
    await request(app).post("/api/hrms/payroll/salary-structures").set(auth).send({ title: "Standard CTC" }).expect(201);
    await request(app)
      .put(`/api/hrms/employees/${empUuid}/salary`)
      .set(auth)
      .send({
        ctc: 1200000,
        gross: 1152000,
        netPay: 85000,
        effectiveFrom: "2026-04-01",
        earnings: [{ title: "Basic", amount: 576000 }],
        deductions: [{ title: "TDS", amount: 60000 }],
      })
      .expect(201);

    // Pay group, cycle, pay register, batch & payment
    const pg = await request(app).post("/api/hrms/payroll/pay-groups").set(auth).send({ name: "India PG" });
    payGroupId = pg.body.data.externalId;
    const pc = await request(app).post("/api/hrms/payroll/pay-cycles").set(auth).send({
      payGroupId,
      month: "2026-11",
      cycleMonthName: "November 2026",
      cycleMonth: 11,
      cycleYear: 2026,
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    });
    payCycleId = pc.body.data.externalId;
    await request(app).put("/api/hrms/payroll/pay-register").set(auth).send({
      payGroupId,
      payCycleId,
      employeeId: empUuid,
      cycleMonthName: "November 2026",
      cycleMonth: 11,
      cycleYear: 2026,
      grossAmount: 96000,
      totalDeductions: 9800,
      netAmount: 86200,
      earnings: [{ title: "Basic", amount: 48000 }],
      deductions: [{ title: "TDS", amount: 8000 }],
    }).expect(200);
    const batch = await request(app).post("/api/hrms/payroll/pay-batches").set(auth).send({ payGroupId, payCycleId, name: "Main Batch", totalAmount: 86200 });
    payBatchId = batch.body.data.externalId;
    await request(app).post("/api/hrms/payroll/pay-batch-payments").set(auth).send({
      payGroupId,
      payCycleId,
      payBatchId,
      employeeId: empUuid,
      forPeriod: "2026-11",
      amount: 86200,
    }).expect(201);

    // F&F + Leave
    await request(app).put(`/api/hrms/employees/${empUuid}/fnf`).set(auth).send({
      okToRehire: true,
      leaveEncashmentDays: 5,
      netAmount: 100000,
      exitRequestStatus: "Settled",
    }).expect(200);
    await request(app).put("/api/hrms/leave/balances").set(auth).send({
      employeeId: empUuid,
      leaveTypeId,
      availableBalance: 12.5,
      openingBalance: 4,
    }).expect(200);
    await request(app).post("/api/hrms/leave/requests").set(auth).send({
      employeeId: empUuid,
      leaveTypeId,
      fromDate: "2026-11-10",
      toDate: "2026-11-11",
      numberOfDays: 2,
      isUnpaid: true,
    }).expect(201);

    // Verify all Keka v1 read endpoints using OAuth token
    const kAuth = { Authorization: `Bearer ${oauthToken}` };

    const emps = await request(app).get("/api/v1/hris/employees?employmentStatus=Relieved&employeeNumbers=ZOI-9001").set(kAuth);
    expect(emps.status).toBe(200);
    expect(emps.body.totalRecords).toBe(1);
    expect(emps.body.data[0].id).toBe(empUuid);
    expect(emps.body.data[0].employmentStatus).toBe(1);
    expect(emps.body.data[0].department.title).toBe("Finance");
    expect(emps.body.data[0].exitType).toBe("Resignation");
    expect(emps.body.data[0].reportsTo.fullName).toBe("Aman Pandey");

    expect((await request(app).get("/api/v1/hris/noticeperiods").set(kAuth)).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/hris/exitreasons").set(kAuth)).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/hris/documents/types").set(kAuth)).body.data).toHaveLength(1);

    const fin = await request(app).get(`/api/v1/payroll/employees/financialdetails?employeeIds=${empUuid}`).set(kAuth);
    expect(fin.body.data[0].bankDetails.ifscCode).toBe("HDFC0000123");

    expect((await request(app).get("/api/v1/payroll/salarycomponents").set(kAuth)).body.data).toHaveLength(1);
    expect((await request(app).get("/api/v1/payroll/salarystructures").set(kAuth)).body.data).toHaveLength(1);

    const sals = await request(app).get("/api/v1/payroll/salaries?employmentStatus=Relieved").set(kAuth);
    expect(sals.body.data[0].ctc).toBe(1200000);

    const pgs = await request(app).get("/api/v1/payroll/paygroups").set(kAuth);
    expect(pgs.body.data[0].id).toBe(payGroupId);
    const pcs = await request(app).get(`/api/v1/payroll/paygroups/${payGroupId}/paycycles`).set(kAuth);
    expect(pcs.body.data[0].id).toBe(payCycleId);
    const reg = await request(app).get(`/api/v1/payroll/paygroups/${payGroupId}/paycycles/${payCycleId}/payregister?employeeIds=${empUuid}`).set(kAuth);
    expect(reg.body.data[0].netAmount).toBe(86200);
    const batches = await request(app).get(`/api/v1/payroll/paygroups/${payGroupId}/paycycles/${payCycleId}/paybatches`).set(kAuth);
    expect(batches.body.data[0].id).toBe(payBatchId);
    const payFlat = await request(app).get(`/api/v1/payroll/paygroups/paycycles/paybatches/payments?payGroupId=${payGroupId}&payCycleId=${payCycleId}&payBatchId=${payBatchId}`).set(kAuth);
    expect(payFlat.body.data[0].amount).toBe(86200);
    const payNested = await request(app).get(`/api/v1/payroll/paygroups/${payGroupId}/paycycles/${payCycleId}/paybatches/${payBatchId}/payments`).set(kAuth);
    expect(payNested.body.data[0].amount).toBe(86200);

    const fnf = await request(app).get(`/api/v1/payroll/employees/fnf?employeeIds=${empUuid}`).set(kAuth);
    expect(fnf.body.data[0].okToRehire).toBe(true);
    expect(fnf.body.data[0].netAmount).toBe(100000);
    expect(fnf.body.data[0].status).toBe("Settled");

    expect((await request(app).get("/api/v1/time/leavetypes").set(kAuth)).body.data).toHaveLength(1);
    const bal = await request(app).get(`/api/v1/time/leavebalance?employeeIds=${empUuid}`).set(kAuth);
    expect(bal.body.data[0].availableBalance).toBe(12.5);
    const reqs = await request(app).get(`/api/v1/time/leaverequests?employeeIds=${empUuid}&from=2026-11-01&to=2026-11-30`).set(kAuth);
    expect(reqs.body.data[0].numberOfDays).toBe(2);
    expect(reqs.body.data[0].isUnpaid).toBe(true);

    // Form 16 returns Keka-style 404 before upload
    const missingF16 = await request(app).get(`/api/v1/payroll/employees/${empUuid}/form16?financialYear=2025`).set(kAuth);
    expect(missingF16.status).toBe(404);
    expect(missingF16.body.message).toContain("No Form 130 records");
  });

  it("uploads encrypted HRIS docs & Form 16 and downloads them via HMAC-signed URLs", async () => {
    const samplePdf = Buffer.from("%PDF-1.4\n% ZOInvest test PDF\n%%EOF\n", "utf8");

    const docUpload = await request(app)
      .post(`/api/hrms/employees/${empUuid}/documents`)
      .set("Authorization", `Bearer ${adminToken}`)
      .field("documentTypeId", docTypeId)
      .field("title", "Relieving Letter Signed")
      .attach("file", samplePdf, { filename: "relieving.pdf", contentType: "application/pdf" });
    expect(docUpload.status).toBe(201);
    const kekaDocId = docUpload.body.data.externalId;
    const attId = docUpload.body.data.attachments[0].id;

    // Fetch attachment link via Keka route
    const attRes = await request(app)
      .get(`/api/v1/hris/employees/${empUuid}/documents/${kekaDocId}/attachment/${attId}`)
      .set("Authorization", `Bearer ${oauthToken}`);
    expect(attRes.status).toBe(200);
    const attUrl = new URL(attRes.body.data.fileURL);
    expect(attUrl.searchParams.get("token")).toBeTruthy();
    const signedPath = `${attUrl.pathname}${attUrl.search}`;
    const dl = await request(app).get(signedPath);
    expect(dl.status).toBe(200);
    expect(Buffer.from(dl.body).equals(samplePdf)).toBe(true);

    // Tampered token rejected
    const bad = await request(app).get(`${signedPath}x`);
    expect(bad.status).toBe(403);

    // Upload Form 16 Part A & download via Keka route
    const f16Up = await request(app)
      .post(`/api/hrms/employees/${empUuid}/form16`)
      .set("Authorization", `Bearer ${adminToken}`)
      .field("financialYear", "2025")
      .field("part", "a")
      .attach("file", samplePdf, { filename: "form16.pdf", contentType: "application/pdf" });
    expect(f16Up.status).toBe(201);

    const f16Res = await request(app)
      .get(`/api/v1/payroll/employees/${empUuid}/form16?financialYear=2025`)
      .set("Authorization", `Bearer ${oauthToken}`);
    expect(f16Res.status).toBe(200);
    expect(f16Res.body.data[0].financialYear).toBe("FY2025-26");
    const f16Url = new URL(f16Res.body.data[0].fileURLPartA);
    expect(f16Url.searchParams.get("token")).toBeTruthy();
    const f16Dl = await request(app).get(`${f16Url.pathname}${f16Url.search}`);
    expect(f16Dl.status).toBe(200);
    expect(Buffer.from(f16Dl.body).equals(samplePdf)).toBe(true);
  });
});
