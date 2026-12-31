import { env } from "../config/env";
import { AuditLog } from "../models/AuditLog";
import { Employee } from "../models/Employee";
import { LeaveBalance, LeaveRequest } from "../models/Leave";
import { DocumentType, ExitReason, LeaveType, NoticePeriod } from "../models/Lookups";
import {
  EmployeeSalary,
  FnFSettlement,
  PayBatch,
  PayBatchPayment,
  PayCycle,
  PayGroup,
  PayRegisterEntry,
  SalaryComponent,
  SalaryStructure,
} from "../models/Payroll";

function normalizeBaseUrl(raw: string): string {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const parsed = new URL(withScheme);
  const clean = parsed.pathname.replace(/\/+$/, "");
  const apiPath = clean.endsWith("/api/v1") ? clean : clean === "" || clean === "/api" ? "/api/v1" : `${clean}/api/v1`;
  return `${parsed.origin}${apiPath}`;
}

function resolveTokenUrl(apiBase: string): string {
  if (env.kekaImport.tokenUrl) return env.kekaImport.tokenUrl;
  const host = new URL(apiBase).hostname.toLowerCase();
  return host.endsWith(".kekademo.com") || host === "kekademo.com"
    ? "https://login.kekademo.com/connect/token"
    : "https://login.keka.com/connect/token";
}

async function fetchKekaToken(apiBase: string): Promise<string> {
  const { apiKey, clientId, clientSecret } = env.kekaImport;
  if (!apiKey || !clientId || !clientSecret) {
    throw new Error("Missing KEKA_API_KEY, KEKA_CLIENT_ID, or KEKA_CLIENT_SECRET in backend/.env.");
  }
  const body = new URLSearchParams({
    grant_type: "kekaapi",
    scope: "kekaapi",
    client_id: clientId,
    client_secret: clientSecret,
    api_key: apiKey,
  });
  const res = await fetch(resolveTokenUrl(apiBase), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Keka token request failed (${res.status}): ${(await res.text()).slice(0, 240)}`);
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Keka token response missing access_token.");
  return json.access_token;
}

async function fetchAllPages(apiBase: string, token: string, path: string, query: Record<string, string> = {}, maxPages = 25): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const url = new URL(`${apiBase}${path}`);
    for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
    url.searchParams.set("pageNumber", String(page));
    url.searchParams.set("pageSize", "100");
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) break;
    const body = (await res.json()) as { data?: unknown; totalPages?: number } | unknown[];
    if (Array.isArray(body)) {
      out.push(...(body as Record<string, unknown>[]));
      break;
    }
    const items = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
    out.push(...items);
    if (!items.length || page >= (body.totalPages ?? 1)) break;
  }
  return out;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const titleOf = (v: unknown) => {
  if (typeof v === "string") return v.trim() || undefined;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return str(o.title) ?? str(o.name) ?? str(o.displayName);
  }
  return undefined;
};

export interface KekaImportSummary {
  employees: number;
  financialDetails: number;
  salaries: number;
  payGroups: number;
  payCycles: number;
  payRegisterRows: number;
  fnfRecords: number;
  leaveTypes: number;
  leaveBalances: number;
  leaveRequests: number;
  noticePeriods: number;
  exitReasons: number;
  documentTypes: number;
  salaryComponents: number;
  salaryStructures: number;
}

/**
 * Idempotently imports HRIS, lookup, leave, payroll, and F&F data from the configured
 * Keka tenant (KEKA_* env vars) into MongoDB hrms_* collections. Never deletes existing records.
 */
export async function importFromKeka(options?: { maxPayGroups?: number; maxPayCycles?: number }): Promise<KekaImportSummary> {
  if (!env.kekaImport.baseUrl) {
    throw new Error("KEKA_API_BASE_URL is not configured in backend/.env.");
  }
  const apiBase = normalizeBaseUrl(env.kekaImport.baseUrl);
  const token = await fetchKekaToken(apiBase);

  const summary: KekaImportSummary = {
    employees: 0,
    financialDetails: 0,
    salaries: 0,
    payGroups: 0,
    payCycles: 0,
    payRegisterRows: 0,
    fnfRecords: 0,
    leaveTypes: 0,
    leaveBalances: 0,
    leaveRequests: 0,
    noticePeriods: 0,
    exitReasons: 0,
    documentTypes: 0,
    salaryComponents: 0,
    salaryStructures: 0,
  };

  // 1. Lookups
  const [noticePeriods, exitReasons, docTypes, leaveTypes, salaryComponents, salaryStructures] = await Promise.all([
    fetchAllPages(apiBase, token, "/hris/noticeperiods"),
    fetchAllPages(apiBase, token, "/hris/exitreasons"),
    fetchAllPages(apiBase, token, "/hris/documents/types"),
    fetchAllPages(apiBase, token, "/time/leavetypes"),
    fetchAllPages(apiBase, token, "/payroll/salarycomponents"),
    fetchAllPages(apiBase, token, "/payroll/salarystructures"),
  ]);

  for (const r of noticePeriods) {
    const externalId = str(r.id) ?? str(r.identifier);
    const title = str(r.title) ?? str(r.name);
    const days = typeof r.durationInDays === "number" ? r.durationInDays : typeof r.noticePeriodDays === "number" ? r.noticePeriodDays : 0;
    if (!externalId || !title) continue;
    await NoticePeriod.findOneAndUpdate({ externalId }, { title, durationInDays: days, description: str(r.description), active: true }, { upsert: true });
    summary.noticePeriods++;
  }
  for (const r of exitReasons) {
    const externalId = str(r.id) ?? str(r.identifier);
    const name = str(r.name) ?? str(r.title);
    if (!externalId || !name) continue;
    await ExitReason.findOneAndUpdate({ externalId }, { name, exitType: typeof r.exitType === "number" ? r.exitType : 0, active: true }, { upsert: true });
    summary.exitReasons++;
  }
  for (const r of docTypes) {
    const externalId = str(r.id) ?? str(r.documentTypeId);
    const name = str(r.name) ?? str(r.title);
    if (!externalId || !name) continue;
    await DocumentType.findOneAndUpdate({ name }, { externalId, name, description: str(r.description), active: true }, { upsert: true });
    summary.documentTypes++;
  }
  for (const r of leaveTypes) {
    const externalId = str(r.id) ?? str(r.identifier);
    const name = str(r.name) ?? str(r.title);
    if (!externalId || !name) continue;
    const identifier = (str(r.identifier) ?? name.replace(/[^A-Za-z0-9]/g, "_")).toUpperCase();
    await LeaveType.findOneAndUpdate(
      { identifier },
      { externalId, name, identifier, description: str(r.description), isPaid: r.isPaid !== false, isActive: true },
      { upsert: true }
    );
    summary.leaveTypes++;
  }
  for (const r of salaryComponents) {
    const externalId = str(r.id) ?? str(r.identifier);
    const title = str(r.title) ?? str(r.name);
    if (!externalId || !title) continue;
    const identifier = (str(r.identifier) ?? title.replace(/[^A-Za-z0-9]/g, "_")).toUpperCase();
    await SalaryComponent.findOneAndUpdate(
      { identifier },
      { externalId, identifier, title, accountingCode: str(r.accountingCode), active: true },
      { upsert: true }
    );
    summary.salaryComponents++;
  }
  for (const r of salaryStructures) {
    const externalId = str(r.id) ?? str(r.identifier);
    const title = str(r.title) ?? str(r.name);
    if (!externalId || !title) continue;
    await SalaryStructure.findOneAndUpdate({ title }, { externalId, title, description: str(r.description), active: true }, { upsert: true });
    summary.salaryStructures++;
  }

  // 2. Employees (Working & Relieved)
  const empNumById = new Map<string, string>();
  const working = await fetchAllPages(apiBase, token, "/hris/employees", { employmentStatus: "Working" });
  const relieved = await fetchAllPages(apiBase, token, "/hris/employees", { employmentStatus: "Relieved" });

  const allEmps = [
    ...working.map((r) => ({ r, status: 0 as const })),
    ...relieved.map((r) => ({ r, status: 1 as const })),
  ];
  for (const { r, status } of allEmps) {
    const kekaEmployeeId = str(r.id) ?? str(r.employeeId);
    const employeeNumber = (str(r.employeeNumber) ?? kekaEmployeeId ?? "").toUpperCase();
    if (!kekaEmployeeId || !employeeNumber) continue;
    empNumById.set(kekaEmployeeId, employeeNumber);
    const firstName = str(r.firstName) ?? employeeNumber;
    const lastName = str(r.lastName) ?? "";
    const displayName = str(r.displayName) ?? [firstName, str(r.middleName), lastName].filter(Boolean).join(" ");
    await Employee.findOneAndUpdate(
      { kekaEmployeeId },
      {
        $set: {
          kekaEmployeeId,
          employeeNumber,
          firstName,
          middleName: str(r.middleName),
          lastName,
          displayName,
          email: str(r.email)?.toLowerCase(),
          personalEmail: str(r.personalEmail)?.toLowerCase(),
          mobilePhone: str(r.mobilePhone),
          workPhone: str(r.workPhone),
          homePhone: str(r.homePhone),
          dateOfBirth: str(r.dateOfBirth)?.slice(0, 10),
          panNumber: str(r.panNumber)?.toUpperCase(),
          permanentAddress: r.permanentAddress && typeof r.permanentAddress === "object" ? r.permanentAddress : undefined,
          currentAddress: r.currentAddress && typeof r.currentAddress === "object" ? r.currentAddress : undefined,
          department: titleOf(r.department),
          designation: titleOf(r.jobTitle ?? r.designation),
          businessUnit: titleOf(r.businessUnit),
          location: titleOf(r.location ?? r.workLocation),
          groups: Array.isArray(r.groups) ? r.groups : [],
          joiningDate: str(r.joiningDate),
          resignationSubmittedDate: str(r.resignationSubmittedDate),
          exitDate: str(r.exitDate),
          exitType: typeof r.exitType === "number" || typeof r.exitType === "string" ? r.exitType : undefined,
          exitReason: str(r.exitReason),
          noticePeriodDays: typeof r.noticePeriodDays === "number" ? r.noticePeriodDays : undefined,
          employmentStatus: r.employmentStatus === 1 ? 1 : r.employmentStatus === 0 ? 0 : status,
          inProbation: Boolean(r.inProbation),
          reportsTo: r.reportsTo && typeof r.reportsTo === "object" ? r.reportsTo : undefined,
          meta: { source: "keka_import" },
        },
      },
      { upsert: true }
    );
    summary.employees++;
  }

  // 3. Financial Details
  const finRows = await fetchAllPages(apiBase, token, "/payroll/employees/financialdetails");
  for (const row of finRows) {
    const id = str(row.employeeId) ?? str(row.id);
    if (!id) continue;
    const res = await Employee.updateOne(
      { kekaEmployeeId: id },
      {
        $set: {
          financialDetails: {
            panNumber: str(row.panNumber)?.toUpperCase(),
            bankDetails: row.bankDetails,
            pfAccountInformation: row.pfAccountInformation,
            esiAccountInformation: row.esiAccountInformation,
            ptDetails: row.ptDetails,
            lwfStatus: typeof row.lwfStatus === "boolean" ? row.lwfStatus : undefined,
          },
        },
      }
    );
    if (res.matchedCount) summary.financialDetails++;
  }

  // 4. Salaries
  for (const st of ["Working", "Relieved"] as const) {
    const salRows = await fetchAllPages(apiBase, token, "/payroll/salaries", { employmentStatus: st });
    for (const row of salRows) {
      const empId = str(row.employeeId) ?? str((row.employee as Record<string, unknown> | undefined)?.id);
      if (!empId) continue;
      const empNum = empNumById.get(empId) ?? str(row.employeeNumber)?.toUpperCase() ?? empId;
      const effectiveFrom = str(row.effectiveFrom) ?? new Date().toISOString().slice(0, 10);
      await EmployeeSalary.findOneAndUpdate(
        { kekaEmployeeId: empId, effectiveFrom },
        {
          kekaEmployeeId: empId,
          employeeNumber: empNum,
          employmentStatus: st === "Relieved" ? 1 : 0,
          ctc: typeof row.ctc === "number" ? row.ctc : 0,
          gross: typeof row.gross === "number" ? row.gross : 0,
          netPay: typeof row.netPay === "number" ? row.netPay : undefined,
          remunerationType: typeof row.remunerationType === "number" ? row.remunerationType : 1,
          effectiveFrom,
          earnings: Array.isArray(row.earnings) ? row.earnings : [],
          contributions: Array.isArray(row.contributions) ? row.contributions : [],
          deductions: Array.isArray(row.deductions) ? row.deductions : [],
          variables: Array.isArray(row.variables) ? row.variables : [],
          isCurrent: true,
        },
        { upsert: true }
      );
      summary.salaries++;
    }
  }

  // 5. Pay groups, cycles, pay register, batches & payments
  const payGroups = await fetchAllPages(apiBase, token, "/payroll/paygroups");
  for (const pg of payGroups.slice(0, options?.maxPayGroups ?? 10)) {
    const pgId = str(pg.id) ?? str(pg.identifier);
    const pgName = str(pg.name) ?? pgId;
    if (!pgId || !pgName) continue;
    await PayGroup.findOneAndUpdate({ externalId: pgId }, { externalId: pgId, name: pgName, description: str(pg.description), active: true }, { upsert: true });
    summary.payGroups++;

    const cycles = await fetchAllPages(apiBase, token, `/payroll/paygroups/${encodeURIComponent(pgId)}/paycycles`);
    for (const pc of cycles.slice(0, options?.maxPayCycles ?? 12)) {
      const pcId = str(pc.id) ?? str(pc.identifier);
      if (!pcId) continue;
      const startDate = str(pc.startDate) ?? new Date().toISOString().slice(0, 10);
      const dt = new Date(startDate);
      const cycleYear = typeof pc.cycleYear === "number" ? pc.cycleYear : dt.getUTCFullYear();
      const cycleMonth = typeof pc.cycleMonth === "number" ? pc.cycleMonth : dt.getUTCMonth() + 1;
      const cycleMonthName = str(pc.month) ?? dt.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
      await PayCycle.findOneAndUpdate(
        { externalId: pcId },
        {
          externalId: pcId,
          payGroupId: pgId,
          month: `${cycleYear}-${String(cycleMonth).padStart(2, "0")}`,
          cycleMonthName,
          cycleMonth,
          cycleYear,
          startDate,
          endDate: str(pc.endDate) ?? startDate,
          status: "paid",
        },
        { upsert: true }
      );
      summary.payCycles++;

      const regRows = await fetchAllPages(
        apiBase,
        token,
        `/payroll/paygroups/${encodeURIComponent(pgId)}/paycycles/${encodeURIComponent(pcId)}/payregister`
      );
      for (const r of regRows) {
        const empId = str(r.employeeId) ?? str(r.id);
        if (!empId) continue;
        await PayRegisterEntry.findOneAndUpdate(
          { payGroupId: pgId, payCycleId: pcId, kekaEmployeeId: empId },
          {
            payGroupId: pgId,
            payCycleId: pcId,
            kekaEmployeeId: empId,
            employeeNumber: empNumById.get(empId) ?? str(r.employeeNumber)?.toUpperCase() ?? empId,
            cycleMonthName: str(r.cycleMonthName) ?? cycleMonthName,
            cycleMonth,
            cycleYear,
            workingDays: typeof r.workingDays === "number" ? r.workingDays : 30,
            cyclePayDays: typeof r.cyclePayDays === "number" ? r.cyclePayDays : 30,
            lossOfPayDays: typeof r.lossOfPayDays === "number" ? r.lossOfPayDays : 0,
            noOfPayDays: typeof r.noOfPayDays === "number" ? r.noOfPayDays : 30,
            grossAmount: typeof r.grossAmount === "number" ? r.grossAmount : 0,
            totalDeductions: typeof r.totalDeductions === "number" ? r.totalDeductions : 0,
            netAmount: typeof r.netAmount === "number" ? r.netAmount : 0,
            panNumber: str(r.panNumber),
            bankName: str(r.bankName),
            accountNumber: str(r.accountNumber),
            ifscCode: str(r.ifscCode),
            earnings: Array.isArray(r.earnings) ? r.earnings : [],
            deductions: Array.isArray(r.deductions) ? r.deductions : [],
            contributions: Array.isArray(r.contributions) ? r.contributions : [],
            reimbursements: Array.isArray(r.reimbursements) ? r.reimbursements : [],
          },
          { upsert: true }
        );
        summary.payRegisterRows++;
      }

      const batches = await fetchAllPages(
        apiBase,
        token,
        `/payroll/paygroups/${encodeURIComponent(pgId)}/paycycles/${encodeURIComponent(pcId)}/paybatches`
      );
      for (const b of batches.slice(0, 4)) {
        const bId = str(b.id) ?? str(b.identifier);
        if (!bId) continue;
        await PayBatch.findOneAndUpdate(
          { externalId: bId },
          { externalId: bId, payGroupId: pgId, payCycleId: pcId, name: str(b.name) ?? "Batch", status: typeof b.status === "number" ? b.status : 1, totalAmount: typeof b.totalAmount === "number" ? b.totalAmount : 0 },
          { upsert: true }
        );
        const payments = await fetchAllPages(apiBase, token, "/payroll/paygroups/paycycles/paybatches/payments", {
          payGroupId: pgId,
          payCycleId: pcId,
          payBatchId: bId,
        });
        for (const p of payments) {
          const pId = str(p.id) ?? str(p.identifier);
          const empId = str(p.employeeId);
          if (!pId || !empId || typeof p.amount !== "number") continue;
          await PayBatchPayment.findOneAndUpdate(
            { externalId: pId },
            {
              externalId: pId,
              payGroupId: pgId,
              payCycleId: pcId,
              payBatchId: bId,
              kekaEmployeeId: empId,
              employeeNumber: empNumById.get(empId) ?? str(p.employeeNumber)?.toUpperCase() ?? empId,
              forPeriod: str(p.forPeriod) ?? `${cycleYear}-${String(cycleMonth).padStart(2, "0")}`,
              amount: p.amount,
              bankName: str(p.bankName),
              accountNumber: str(p.accountNumber),
              ifscCode: str(p.ifscCode),
              salaryPaymentMode: str(p.salaryPaymentMode) ?? "BankTransfer",
              status: typeof p.status === "number" ? p.status : 1,
            },
            { upsert: true }
          );
        }
      }
    }
  }

  // 6. F&F Settlements
  const fnfRows = await fetchAllPages(apiBase, token, "/payroll/employees/fnf");
  for (const row of fnfRows) {
    const empId = str(row.employeeId) ?? str(row.id);
    if (!empId) continue;
    await FnFSettlement.findOneAndUpdate(
      { kekaEmployeeId: empId },
      {
        kekaEmployeeId: empId,
        employeeNumber: empNumById.get(empId) ?? str(row.employeeNumber)?.toUpperCase() ?? empId,
        panNumber: str(row.panNumber),
        uanNumber: str(row.uanNumber),
        esiNumber: str(row.esiNumber),
        pfNumber: str(row.pfNumber),
        terminationType: str(row.terminationType),
        terminationReason: str(row.terminationReason),
        resignationNote: str(row.resignationNote),
        terminationNoticeDate: str(row.terminationNoticeDate),
        lastWorkingDay: str(row.lastWorkingDay),
        settlementDate: str(row.settlementDate),
        okToRehire: typeof row.okToRehire === "boolean" ? row.okToRehire : undefined,
        noOfPayDays: typeof row.noOfPayDays === "number" ? row.noOfPayDays : undefined,
        lossOfPayDays: typeof row.lossOfPayDays === "number" ? row.lossOfPayDays : undefined,
        leaveEncashmentDays: typeof row.leaveEncashmentDays === "number" ? row.leaveEncashmentDays : undefined,
        earnings: Array.isArray(row.earnings) ? row.earnings : [],
        contributions: Array.isArray(row.contributions) ? row.contributions : [],
        deductions: Array.isArray(row.deductions) ? row.deductions : [],
        netAmount: typeof row.netAmount === "number" ? row.netAmount : 0,
        netRecovery: typeof row.netRecovery === "number" ? row.netRecovery : 0,
        exitRequestStatus: String(row.exitRequestStatus ?? "Pending"),
        payAction: str(row.payAction),
        comments: str(row.comments),
      },
      { upsert: true }
    );
    summary.fnfRecords++;
  }

  // 7. Leave balances & recent leave requests
  const year = new Date().getUTCFullYear();
  const balRows = await fetchAllPages(apiBase, token, "/time/leavebalance");
  for (const b of balRows) {
    const empId = str(b.employeeId);
    const ltId = str(b.leaveTypeId);
    if (!empId || !ltId) continue;
    await LeaveBalance.findOneAndUpdate(
      { kekaEmployeeId: empId, leaveTypeId: ltId, year },
      {
        kekaEmployeeId: empId,
        employeeNumber: empNumById.get(empId) ?? str(b.employeeNumber)?.toUpperCase() ?? empId,
        leaveTypeId: ltId,
        leaveTypeName: str(b.leaveTypeName) ?? "Leave",
        year,
        openingBalance: typeof b.openingBalance === "number" ? b.openingBalance : 0,
        accruedAmount: typeof b.accruedAmount === "number" ? b.accruedAmount : 0,
        consumedAmount: typeof b.consumedAmount === "number" ? b.consumedAmount : 0,
        availableBalance: typeof b.availableBalance === "number" ? b.availableBalance : 0,
        pendingAmount: typeof b.pendingAmount === "number" ? b.pendingAmount : 0,
      },
      { upsert: true }
    );
    summary.leaveBalances++;
  }

  const fromDate = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10);
  const toDate = new Date().toISOString().slice(0, 10);
  const reqRows = await fetchAllPages(apiBase, token, "/time/leaverequests", { from: fromDate, to: toDate });
  for (const r of reqRows) {
    const extId = str(r.id);
    const empId = str(r.employeeId);
    if (!extId || !empId) continue;
    await LeaveRequest.findOneAndUpdate(
      { externalId: extId },
      {
        externalId: extId,
        kekaEmployeeId: empId,
        employeeNumber: empNumById.get(empId) ?? str(r.employeeNumber)?.toUpperCase() ?? empId,
        leaveTypeId: str(r.leaveTypeId) ?? "unknown",
        leaveTypeName: str(r.leaveTypeName) ?? "Leave",
        fromDate: str(r.fromDate)?.slice(0, 10) ?? fromDate,
        toDate: str(r.toDate)?.slice(0, 10) ?? toDate,
        numberOfDays: typeof r.numberOfDays === "number" ? r.numberOfDays : 1,
        isUnpaid: Boolean(r.isUnpaid),
        status: "approved",
        note: str(r.note),
      },
      { upsert: true }
    );
    summary.leaveRequests++;
  }

  await AuditLog.create({
    actorType: "system",
    actorLabel: "importFromKeka",
    action: "KEKA_IMPORT",
    entity: "system",
    summary: `Imported ${summary.employees} employees, ${summary.salaries} salaries, ${summary.payRegisterRows} pay register rows, ${summary.fnfRecords} F&F records from ${apiBase}`,
  });

  return summary;
}
