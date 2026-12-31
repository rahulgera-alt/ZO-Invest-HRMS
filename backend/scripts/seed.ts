/**
 * Idempotent dev/bootstrap seed. Never deletes existing collections or rotates existing API clients.
 *   npm run seed
 */
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { connectDatabase, disconnectDatabase } from "../config/database";
import { ApiClient } from "../models/ApiClient";
import { Employee } from "../models/Employee";
import { HrisDocument } from "../models/HrisDocument";
import { LeaveBalance } from "../models/Leave";
import { Department, DocumentType, ExitReason, LeaveType, Location, NoticePeriod } from "../models/Lookups";
import {
  EmployeeSalary,
  FnFSettlement,
  Form16Record,
  PayBatch,
  PayBatchPayment,
  PayCycle,
  PayGroup,
  PayRegisterEntry,
  SalaryComponent,
  SalaryStructure,
} from "../models/Payroll";
import { User } from "../models/User";
import { createApiClient } from "../services/oauthService";
import { saveFile } from "../services/storageService";
import { randomToken } from "../utils/crypto";

/** Generates a minimal, structurally valid single-page PDF with real xref offsets and %PDF-1.4 header. */
function buildSamplePdf(title: string, lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const textOps = [
    "BT",
    "/F1 16 Tf",
    "50 760 Td",
    `(${esc(title)}) Tj`,
    "/F1 11 Tf",
    "0 -28 Td",
    ...lines.flatMap((line) => [`(${esc(line)}) Tj`, "0 -18 Td"]),
    "ET",
  ].join("\n");

  const objs = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    `5 0 obj\n<< /Length ${Buffer.byteLength(textOps, "utf8")} >>\nstream\n${textOps}\nendstream\nendobj\n`,
  ];

  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(body, "utf8"));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, "utf8");
  body += `xref\n0 ${objs.length + 1}\n`;
  body += "0000000000 65535 f \n";
  for (let i = 1; i <= objs.length; i++) {
    body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body, "utf8");
}

async function main() {
  await connectDatabase();

  // Lookups
  await Department.findOneAndUpdate({ name: "Engineering" }, { name: "Engineering", code: "ENG" }, { upsert: true });
  await Department.findOneAndUpdate({ name: "Finance" }, { name: "Finance", code: "FIN" }, { upsert: true });
  await Location.findOneAndUpdate({ name: "New Delhi" }, { name: "New Delhi", city: "New Delhi", state: "Delhi", countryCode: "IN" }, { upsert: true });
  await NoticePeriod.findOneAndUpdate({ title: "Standard 60 Days" }, { title: "Standard 60 Days", durationInDays: 60 }, { upsert: true });
  await ExitReason.findOneAndUpdate({ name: "Better Opportunity" }, { name: "Better Opportunity", exitType: 0 }, { upsert: true });
  const el = await LeaveType.findOneAndUpdate(
    { identifier: "EL" },
    { name: "Earned Leave", identifier: "EL", isPaid: true, isActive: true },
    { upsert: true, returnDocument: "after" }
  );
  await LeaveType.findOneAndUpdate(
    { identifier: "LOP" },
    { name: "Unpaid Leave", identifier: "LOP", isPaid: false, isActive: true },
    { upsert: true }
  );
  const docTypeMap = new Map<string, string>();
  for (const name of ["Relieving Letter", "No Dues Certificate", "Experience Letter", "Form 16"]) {
    const dt = await DocumentType.findOneAndUpdate({ name }, { name, active: true }, { upsert: true, returnDocument: "after" });
    docTypeMap.set(name, dt.externalId);
  }

  // Salary master
  const basic = await SalaryComponent.findOneAndUpdate(
    { identifier: "BASIC" },
    { identifier: "BASIC", title: "Basic Salary", componentType: "earning", taxable: true },
    { upsert: true, returnDocument: "after" }
  );
  const hra = await SalaryComponent.findOneAndUpdate(
    { identifier: "HRA" },
    { identifier: "HRA", title: "House Rent Allowance", componentType: "earning", taxable: true },
    { upsert: true, returnDocument: "after" }
  );
  await SalaryComponent.findOneAndUpdate(
    { identifier: "PF_EMP" },
    { identifier: "PF_EMP", title: "Employee PF", componentType: "deduction", taxable: false },
    { upsert: true }
  );
  await SalaryStructure.findOneAndUpdate(
    { title: "Standard India CTC" },
    {
      title: "Standard India CTC",
      components: [
        { componentId: basic.externalId, title: basic.title, percentage: 50 },
        { componentId: hra.externalId, title: hra.title, percentage: 25 },
      ],
    },
    { upsert: true }
  );

  // Sample Working (admin) + Relieved (alum) employees with distinct personalEmail + full statutory details
  const emp1 = await Employee.findOneAndUpdate(
    { employeeNumber: "ZOI-0001" },
    {
      $setOnInsert: {
        employeeNumber: "ZOI-0001",
      },
      $set: {
        firstName: "Aman",
        lastName: "Pandey",
        displayName: "Aman Pandey",
        email: "aman.pandey@zoworld.co.in",
        personalEmail: "aman.pandey.personal@gmail.com",
        mobilePhone: "+919876543210",
        dateOfBirth: "1997-08-15",
        gender: "Male",
        role: "admin",
        hrmsStatus: "active",
        department: "Engineering",
        designation: "Software Engineer",
        location: "New Delhi",
        joiningDate: "2024-04-01",
        employmentStatus: 0,
        panNumber: "ABCDE1234F",
        permanentAddress: {
          addressLine1: "42 Connaught Place",
          city: "New Delhi",
          state: "Delhi",
          zip: "110001",
          countryCode: "IN",
        },
        currentAddress: {
          addressLine1: "42 Connaught Place",
          city: "New Delhi",
          state: "Delhi",
          zip: "110001",
          countryCode: "IN",
        },
        groups: [
          { groupType: 2, title: "Engineering" },
          { groupType: 3, title: "New Delhi" },
        ],
        financialDetails: {
          panNumber: "ABCDE1234F",
          bankDetails: { name: "HDFC Bank", branchName: "Connaught Place", accountNumber: "50100123456789", ifscCode: "HDFC0000001", nameOnTheAccount: "Aman Pandey" },
          pfAccountInformation: { establishmentId: "DLCPM0012345000", universalAccountNumber: "100123456789", pfNumber: "DLCPM00123450000001", pfJoinDate: "2024-04-01", contributionToPf: true, nameOnTheAccount: "Aman Pandey" },
          esiAccountInformation: { esiEstablishmentId: "DL0012345000", esiNumber: "", isESIEligible: false },
          ptDetails: { state: "Delhi", registeredLocation: "New Delhi" },
          lwfStatus: false,
        },
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  const emp2 = await Employee.findOneAndUpdate(
    { employeeNumber: "ZOI-0002" },
    {
      $setOnInsert: {
        employeeNumber: "ZOI-0002",
      },
      $set: {
        firstName: "Aman",
        lastName: "Pandey",
        displayName: "Aman Pandey (Alum)",
        email: "aman.alum@zoworld.co.in",
        personalEmail: "amanpandey09058@gmail.com",
        mobilePhone: "+919876543211",
        dateOfBirth: "1998-03-22",
        gender: "Male",
        role: "employee",
        hrmsStatus: "exited",
        department: "Finance",
        designation: "Financial Analyst",
        location: "New Delhi",
        joiningDate: "2023-06-01",
        resignationSubmittedDate: "2026-10-01",
        exitDate: "2026-11-30",
        exitType: 0,
        exitReason: "Better Opportunity",
        noticePeriodDays: 60,
        employmentStatus: 1,
        panNumber: "FGHIJ5678K",
        permanentAddress: {
          addressLine1: "18 Saket District Centre",
          city: "New Delhi",
          state: "Delhi",
          zip: "110017",
          countryCode: "IN",
        },
        currentAddress: {
          addressLine1: "18 Saket District Centre",
          city: "New Delhi",
          state: "Delhi",
          zip: "110017",
          countryCode: "IN",
        },
        reportsTo: {
          id: emp1.kekaEmployeeId,
          employeeNumber: emp1.employeeNumber,
          firstName: emp1.firstName,
          lastName: emp1.lastName,
          displayName: emp1.displayName,
          email: emp1.email,
        },
        groups: [
          { groupType: 2, title: "Finance" },
          { groupType: 3, title: "New Delhi" },
        ],
        financialDetails: {
          panNumber: "FGHIJ5678K",
          bankDetails: { name: "ICICI Bank", branchName: "Saket", accountNumber: "000901234567", ifscCode: "ICIC0000009", nameOnTheAccount: "Aman Pandey" },
          pfAccountInformation: { establishmentId: "DLCPM0012345000", universalAccountNumber: "100987654321", pfNumber: "DLCPM00123450000002", pfJoinDate: "2023-06-01", contributionToPf: true, nameOnTheAccount: "Aman Pandey" },
          esiAccountInformation: { esiEstablishmentId: "DL0012345000", esiNumber: "", isESIEligible: false },
          ptDetails: { state: "Delhi", registeredLocation: "New Delhi" },
          lwfStatus: false,
        },
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  // Salaries (all values consistently ANNUAL when remunerationType = 1, matching real Keka API!)
  // Annual gross 1,152,000 - annual deductions 117,600 = annual netPay 1,034,400 (monthly 86,200)
  for (const emp of [emp1, emp2]) {
    await EmployeeSalary.findOneAndUpdate(
      { kekaEmployeeId: emp.kekaEmployeeId, effectiveFrom: "2026-04-01" },
      {
        kekaEmployeeId: emp.kekaEmployeeId,
        employeeNumber: emp.employeeNumber,
        employmentStatus: emp.employmentStatus,
        ctc: 1200000,
        gross: 1152000,
        netPay: 1034400,
        remunerationType: 1,
        effectiveFrom: "2026-04-01",
        earnings: [
          { title: "Basic", amount: 576000 },
          { title: "HRA", amount: 288000 },
          { title: "Special Allowance", amount: 288000 },
        ],
        deductions: [
          { title: "Employee PF", amount: 21600 },
          { title: "TDS", amount: 96000 },
        ],
        contributions: [{ title: "Employer PF", amount: 21600 }],
        isCurrent: true,
      },
      { upsert: true }
    );
    await LeaveBalance.findOneAndUpdate(
      { kekaEmployeeId: emp.kekaEmployeeId, leaveTypeId: el.externalId, year: 2026 },
      {
        employeeNumber: emp.employeeNumber,
        leaveTypeName: el.name,
        openingBalance: 6,
        accruedAmount: 27.5,
        consumedAmount: 10,
        availableBalance: 23.5,
        pendingAmount: 0,
      },
      { upsert: true }
    );
  }

  const pg = await PayGroup.findOneAndUpdate({ name: "Default India Payroll" }, { name: "Default India Payroll", legalEntity: "ZOInvest" }, { upsert: true, returnDocument: "after" });
  const pc = await PayCycle.findOneAndUpdate(
    { payGroupId: pg.externalId, cycleYear: 2026, cycleMonth: 11 },
    { month: "2026-11", cycleMonthName: "November 2026", startDate: "2026-11-01", endDate: "2026-11-30", status: "paid" },
    { upsert: true, returnDocument: "after" }
  );
  const batch = await PayBatch.findOneAndUpdate(
    { payGroupId: pg.externalId, payCycleId: pc.externalId, name: "Nov 2026 Main Batch" },
    { status: 1, totalAmount: 172400 },
    { upsert: true, returnDocument: "after" }
  );

  for (const emp of [emp1, emp2]) {
    await PayRegisterEntry.findOneAndUpdate(
      { payGroupId: pg.externalId, payCycleId: pc.externalId, kekaEmployeeId: emp.kekaEmployeeId },
      {
        employeeNumber: emp.employeeNumber,
        cycleMonthName: "November 2026",
        cycleMonth: 11,
        cycleYear: 2026,
        workingDays: 30,
        cyclePayDays: 30,
        lossOfPayDays: 0,
        noOfPayDays: 30,
        grossAmount: 96000,
        totalDeductions: 9800,
        netAmount: 86200,
        panNumber: emp.panNumber,
        bankName: emp.financialDetails?.bankDetails?.name,
        accountNumber: emp.financialDetails?.bankDetails?.accountNumber,
        ifscCode: emp.financialDetails?.bankDetails?.ifscCode,
        earnings: [
          { title: "Basic", amount: 48000 },
          { title: "HRA", amount: 24000 },
          { title: "Special Allowance", amount: 24000 },
        ],
        deductions: [
          { title: "Employee PF", amount: 1800 },
          { title: "TDS", amount: 8000 },
        ],
        contributions: [{ title: "Employer PF", amount: 1800 }],
      },
      { upsert: true }
    );
    await PayBatchPayment.findOneAndUpdate(
      { payGroupId: pg.externalId, payCycleId: pc.externalId, payBatchId: batch.externalId, kekaEmployeeId: emp.kekaEmployeeId },
      {
        employeeNumber: emp.employeeNumber,
        forPeriod: "2026-11",
        amount: 86200,
        bankName: emp.financialDetails?.bankDetails?.name,
        accountNumber: emp.financialDetails?.bankDetails?.accountNumber,
        ifscCode: emp.financialDetails?.bankDetails?.ifscCode,
        salaryPaymentMode: "BankTransfer",
        status: 1,
      },
      { upsert: true }
    );
  }

  await FnFSettlement.findOneAndUpdate(
    { kekaEmployeeId: emp2.kekaEmployeeId },
    {
      employeeNumber: emp2.employeeNumber,
      panNumber: emp2.panNumber,
      uanNumber: emp2.financialDetails?.pfAccountInformation?.universalAccountNumber,
      pfNumber: emp2.financialDetails?.pfAccountInformation?.pfNumber,
      terminationType: "Voluntary",
      terminationReason: "Better Opportunity",
      terminationNoticeDate: "2026-10-01",
      lastWorkingDay: "2026-11-30",
      settlementDate: "2026-12-15",
      okToRehire: true,
      noOfPayDays: 30,
      lossOfPayDays: 0,
      leaveEncashmentDays: 10,
      earnings: [
        { title: "November Salary", amount: 96000 },
        { title: "Leave Encashment", amount: 32000 },
      ],
      deductions: [{ title: "TDS", amount: 12000 }],
      netAmount: 116000,
      netRecovery: 0,
      exitRequestStatus: "Settled",
    },
    { upsert: true }
  );

  // Sample valid PDFs (idempotent — only uploaded when missing)
  const alumDocs: Array<{ typeName: string; title: string; fileName: string; lines: string[] }> = [
    {
      typeName: "Relieving Letter",
      title: "Relieving Letter - ZOI-0002",
      fileName: "Relieving_Letter_ZOI-0002.pdf",
      lines: [
        "Employee: Aman Pandey (ZOI-0002)",
        "Department: Finance | Designation: Financial Analyst",
        "Date of Joining: 2023-06-01 | Last Working Day: 2026-11-30",
        "Reason: Better Opportunity (Voluntary Resignation)",
        "This is a synthetic sample relieving letter for integration testing.",
      ],
    },
    {
      typeName: "No Dues Certificate",
      title: "No Dues Clearance - ZOI-0002",
      fileName: "No_Dues_Clearance_ZOI-0002.pdf",
      lines: [
        "Employee: Aman Pandey (ZOI-0002)",
        "IT Assets: Cleared | Finance: Cleared | Admin: Cleared",
        "Clearance Date: 2026-11-30",
        "This is a synthetic sample no-dues certificate for integration testing.",
      ],
    },
    {
      typeName: "Experience Letter",
      title: "Experience Letter - ZOI-0002",
      fileName: "Experience_Letter_ZOI-0002.pdf",
      lines: [
        "Employee: Aman Pandey (ZOI-0002)",
        "Tenure: 2023-06-01 to 2026-11-30",
        "Role: Financial Analyst, Finance",
        "This is a synthetic sample experience letter for integration testing.",
      ],
    },
  ];

  for (const d of alumDocs) {
    const dtId = docTypeMap.get(d.typeName)!;
    const exists = await HrisDocument.findOne({ kekaEmployeeId: emp2.kekaEmployeeId, documentTypeId: dtId, title: d.title });
    if (!exists) {
      const pdfBuf = buildSamplePdf(d.title, d.lines);
      const stored = await saveFile({
        folder: `hris/${emp2.employeeNumber}/${dtId}`,
        fileName: d.fileName,
        mimeType: "application/pdf",
        buffer: pdfBuf,
      });
      await HrisDocument.create({
        kekaEmployeeId: emp2.kekaEmployeeId,
        employeeNumber: emp2.employeeNumber,
        documentTypeId: dtId,
        documentTypeName: d.typeName,
        title: d.title,
        attachments: [{ id: crypto.randomUUID(), fileName: stored.fileName, mimeType: stored.mimeType, size: stored.size, storage: stored }],
        uploadedBy: "seed@zoworld.co.in",
      });
      console.log(`[seed] Attached ${d.fileName} to ${emp2.employeeNumber}`);
    }
  }

  // Sample Form 16 FY2025-26 PDFs (Part A + Part B) for both employees
  for (const emp of [emp1, emp2]) {
    const existingF16 = await Form16Record.findOne({ kekaEmployeeId: emp.kekaEmployeeId, financialYear: 2025 });
    if (!existingF16) {
      const partABuf = buildSamplePdf(`Form 16 Part A - FY2025-26 (${emp.employeeNumber})`, [
        `Employee: ${emp.displayName} (${emp.employeeNumber})`,
        `PAN: ${emp.panNumber}`,
        "Assessment Year: 2026-27 | Financial Year: 2025-26",
        "Sample TDS Certificate (Part A) for integration testing.",
      ]);
      const partBBuf = buildSamplePdf(`Form 16 Part B - FY2025-26 (${emp.employeeNumber})`, [
        `Employee: ${emp.displayName} (${emp.employeeNumber})`,
        `PAN: ${emp.panNumber}`,
        "Gross Salary: INR 11,52,000 | Total TDS: INR 96,000",
        "Sample TDS Annexure (Part B) for integration testing.",
      ]);
      const [partA, partB] = await Promise.all([
        saveFile({
          folder: `form16/${emp.employeeNumber}/FY2025-26`,
          fileName: `Form16_FY2025-26_PartA_${emp.employeeNumber}.pdf`,
          mimeType: "application/pdf",
          buffer: partABuf,
        }),
        saveFile({
          folder: `form16/${emp.employeeNumber}/FY2025-26`,
          fileName: `Form16_FY2025-26_PartB_${emp.employeeNumber}.pdf`,
          mimeType: "application/pdf",
          buffer: partBBuf,
        }),
      ]);
      await Form16Record.create({
        kekaEmployeeId: emp.kekaEmployeeId,
        employeeNumber: emp.employeeNumber,
        financialYear: 2025,
        periodLabel: "FY2025-26",
        partA,
        partB,
        uploadedBy: "seed@zoworld.co.in",
      });
      console.log(`[seed] Attached Form 16 FY2025-26 (Part A + B) to ${emp.employeeNumber}`);
    }
  }

  // Admin user (only created if missing)
  const adminEmail = "aman.pandey@zoworld.co.in";
  const existingAdmin = await User.findOne({ email: adminEmail });
  if (!existingAdmin) {
    const generatedPassword = `Zo${randomToken(6)}9`;
    await User.create({
      email: adminEmail,
      name: "Aman Pandey",
      passwordHash: await bcrypt.hash(generatedPassword, 10),
      role: "admin",
      employeeId: emp1._id,
    });
    console.log(`[seed] Created admin user: ${adminEmail} / password: ${generatedPassword}`);
  } else {
    console.log(`[seed] Admin user ${adminEmail} already exists (unchanged).`);
  }

  // OAuth API client for ZO Alum — NEVER rotates an existing client so active .env keys keep working.
  const existingClient = await ApiClient.findOne({ clientId: "zo_alum_client" });
  if (!existingClient) {
    const created = await createApiClient({ name: "ZO Alum Portal", clientId: "zo_alum_client" });
    console.log("[seed] Created OAuth API client (save these in zo-alum-demo/backend/.env):");
    console.log(`  KEKA_CLIENT_ID=${created.clientId}`);
    console.log(`  KEKA_CLIENT_SECRET=${created.clientSecret}`);
    console.log(`  KEKA_API_KEY=${created.apiKey}`);
  } else {
    console.log("[seed] OAuth API client zo_alum_client already exists (unchanged).");
  }

  console.log("[seed] Done. ZOI-0001 (Working) and ZOI-0002 (Relieved) have distinct emails, statutory data, annual salaries, and sample PDFs.");
  await disconnectDatabase();
}

main().catch((err) => {
  console.error("[seed] Failed:", err);
  process.exit(1);
});
