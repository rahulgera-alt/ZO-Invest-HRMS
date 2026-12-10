import { type NextRequest } from "next/server";
import { getViewer } from "@/lib/auth/current";
import { listPeople, type PersonFull } from "@/lib/people";
import { audit } from "@/lib/audit";

const COLS: [keyof PersonFull, string][] = [
  ["code", "Employee code"], ["name", "Name"], ["email", "Work email"], ["designation", "Job title"],
  ["department", "Department"], ["location", "Location"], ["managerName", "Reports to"], ["status", "Status"],
  ["employmentType", "Employment type"], ["dateOfJoining", "Date of joining"], ["exitDate", "Exit date"],
  ["phone", "Mobile"], ["personalEmail", "Personal email"], ["dateOfBirth", "Date of birth"], ["gender", "Gender"], ["role", "HRMS access"],
];

function cell(x: unknown) {
  let s = x == null ? "" : String(x);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: NextRequest) {
  const v = await getViewer();
  if (!v?.isPeopleAdmin) return new Response("Forbidden", { status: 403 });
  const sp = req.nextUrl.searchParams;
  const people = (await listPeople(v, {
    q: sp.get("q") || undefined, departmentId: Number(sp.get("dept")) || undefined,
    locationId: Number(sp.get("loc")) || undefined, status: sp.get("status") || undefined,
  })) as PersonFull[];
  const csv = [COLS.map(([, h]) => h).join(","), ...people.map((p) => COLS.map(([k]) => cell(p[k])).join(","))].join("\r\n");
  await audit({ actorId: v.id, actorLabel: v.name }, "EXPORT", "employee", null, `Exported ${people.length} employees to CSV`);
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response("﻿" + csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="employees-${stamp}.csv"` },
  });
}
