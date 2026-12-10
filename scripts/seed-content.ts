/**
 * Demo content for Home and Org → Documents. Safe to run more than once: each part only runs
 * when its table is empty, so nothing an admin has set up is ever overwritten.
 *   npm run seed:content
 */
import "dotenv/config";
import { config } from "dotenv";
config({ path: ".env.local", override: false });
import { asc, eq } from "drizzle-orm";
import { openDb } from "../src/db/open";
import * as t from "../src/db/schema";
import { makePdf, type Block } from "../src/lib/pdf";

const ORG = "ZOInvest";
const FOOTER = "Demo policy for illustration · replace with the approved version under Admin → Home & documents";
const EFFECTIVE = "Effective 1 January 2026 · Owner: Human Resources";

type Doc = { title: string; category: string; description: string; requiresAck?: boolean; blocks: Block[] };

const P = (p: string): Block => ({ p });
const L = (...items: string[]): Block[] => items.map((li) => ({ li }));

const POLICIES: Doc[] = [
  {
    title: "Code of Conduct", category: "Policies", requiresAck: true,
    description: "How we work with each other, customers and partners. Every employee acknowledges this on joining.",
    blocks: [
      { h1: "Code of Conduct" }, { note: EFFECTIVE },
      { h2: "1. Purpose" }, P("This Code sets out the behaviour we expect from everyone who works at ZOInvest: full-time employees, interns, consultants and contractors. It applies at the office, at client sites, at offsites and online."),
      { h2: "2. Respect at work" }, ...L("Treat colleagues with courtesy, whatever their role, background, gender, religion, caste, age, disability or orientation.", "Disagree on ideas, never on people. Bullying, intimidation and public humiliation are not acceptable.", "Discrimination and harassment of any kind lead to disciplinary action up to termination."),
      { h2: "3. Integrity" }, ...L("Record time, attendance, expenses and data honestly. Falsifying records is gross misconduct.", "Declare any conflict of interest (a family member at a vendor, a side business, an investment in a competitor) to HR in writing.", "Do not accept gifts worth more than Rs. 2,000 from anyone who does or wants to do business with us."),
      { h2: "4. Confidential information" }, P("Business plans, financials, product roadmaps, user data and salary information are confidential. Share them only with people who need them for their work, and never outside the company without written approval."),
      { h2: "5. Social media" }, P("You may say where you work. Do not speak on behalf of the company, share internal screenshots or comment on unannounced products unless the communications team has asked you to."),
      { h2: "6. Raising concerns" }, P("Report a breach to your manager, to HR or through the confidential feedback box on the Home page. Retaliation against anyone who raises a concern in good faith is itself a breach of this Code."),
      { h2: "7. Consequences" }, P("Breaches are investigated by HR. Outcomes range from counselling and a written warning to termination, depending on the seriousness and on any repetition."),
    ],
  },
  {
    title: "Work From Home Policy", category: "Policies",
    description: "Who can work from home, how to request it in the HRMS, and what is expected on those days.",
    blocks: [
      { h1: "Work From Home Policy" }, { note: EFFECTIVE },
      { h2: "1. Eligibility" }, ...L("Employees who have completed probation may request up to 4 work-from-home days a month.", "Interns and employees on probation may work from home only with their manager’s approval for a specific reason.", "Some roles (front office, facilities) are office-based and are not eligible."),
      { h2: "2. How to request" }, P("Open Me → Attendance, click the ⋮ menu on the day and choose Request Work From Home. Requests go to your manager’s Inbox. Raise them at least one working day in advance, except for emergencies."),
      { h2: "3. On a WFH day" }, ...L("Be reachable on chat and phone during shift hours (10:00 AM – 7:00 PM).", "Keep your camera on for team meetings unless agreed otherwise.", "Work from a secure network. Public Wi-Fi requires the company VPN."),
      { h2: "4. Misuse" }, P("Repeated unreachability on WFH days may lead to the facility being withdrawn for that employee."),
    ],
  },
  {
    title: "Travel & Expense Reimbursement Policy", category: "Policies", requiresAck: true,
    description: "Travel classes, daily limits and how to claim reimbursement from Finance.",
    blocks: [
      { h1: "Travel & Expense Reimbursement Policy" }, { note: EFFECTIVE },
      { h2: "1. Before you travel" }, P("Get your manager's written (email) approval before any business trip, stating the purpose, cities, dates, mode and any advance you need. Bookings are made only after approval."),
      { h2: "2. Travel class" }, ...L("Flights: economy class, booked at least 7 days ahead where possible.", "Trains: 2A / 3A AC.", "Local travel: app cabs or auto; own vehicle at Rs. 8 per km (car) and Rs. 4 per km (two-wheeler)."),
      { h2: "3. Daily limits" }, ...L("Hotel: up to Rs. 4,500 per night in metro cities and Rs. 3,000 elsewhere.", "Meals: up to Rs. 800 per day while travelling; Rs. 500 per day for late working in the office past 10 PM.", "Client entertainment: with prior approval of your manager."),
      { h2: "4. Filing a claim" }, ...L("Email your claim to Finance within 30 days of the expense, with your manager's approval and the trip it relates to.", "Attach a receipt (photo or PDF) for every item above Rs. 500. Claims without a receipt above that amount are rejected.", "Your manager approves the claim; Finance pays approved claims with the next salary."),
      { h2: "5. Advances" }, P("A travel advance is settled against the claims for that trip. Any unspent amount is returned within 15 days of your return or adjusted against salary."),
    ],
  },
  {
    title: "Information Security & Acceptable Use", category: "IT & Security", requiresAck: true,
    description: "Passwords, devices, data handling and what to do if something goes wrong.",
    blocks: [
      { h1: "Information Security & Acceptable Use" }, { note: EFFECTIVE },
      { h2: "1. Accounts and passwords" }, ...L("Use your Google Workspace account for work and keep two-step verification on.", "Never share passwords, one-time codes or sign-in links, even with IT or HR.", "Use a password manager; do not reuse work passwords on personal sites."),
      { h2: "2. Devices" }, ...L("Lock your screen when you step away (Windows + L / Ctrl + Cmd + Q).", "Keep the operating system and browser updated; do not disable antivirus.", "Report a lost or stolen laptop or phone to IT within one hour."),
      { h2: "3. Data handling" }, ...L("Store work files in the company Google Drive, not on personal drives or USB sticks.", "Share files with named people, not “anyone with the link”, unless the file is public.", "Never paste user data, salary data or credentials into external tools or AI chatbots that the company has not approved."),
      { h2: "4. Phishing" }, P("Be suspicious of urgent emails asking you to sign in, pay, or open attachments. Check the sender’s address and report anything odd to IT. Reporting a mistake quickly is always better than hiding it."),
      { h2: "5. Monitoring" }, P("Company systems and accounts may be monitored to protect the business, in line with applicable law."),
    ],
  },
  {
    title: "Prevention of Sexual Harassment (POSH) Policy", category: "Policies", requiresAck: true,
    description: "Our zero-tolerance policy, the Internal Committee and how to raise a complaint confidentially.",
    blocks: [
      { h1: "Prevention of Sexual Harassment (POSH) Policy" }, { note: EFFECTIVE },
      { h2: "1. Commitment" }, P("ZOInvest is committed to a workplace free of sexual harassment, in line with the Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013. The policy protects every employee, intern and visitor."),
      { h2: "2. What counts as sexual harassment" }, ...L("Unwelcome physical contact or advances.", "A demand or request for sexual favours.", "Sexually coloured remarks, jokes or messages, including on chat and social media.", "Showing pornography or any other unwelcome conduct of a sexual nature."),
      { h2: "3. Internal Committee" }, P("The Internal Committee (IC) is chaired by a senior woman employee and includes an external member. Contact details are posted in the office and on the Org → Documents page."),
      { h2: "4. Raising a complaint" }, P("Write to the IC within three months of the incident. The IC keeps the complaint confidential, may offer conciliation if you ask for it, and completes the inquiry within 90 days."),
      { h2: "5. No retaliation" }, P("Any retaliation against a complainant or witness is treated as misconduct."),
    ],
  },
  {
    title: "Employee Referral Policy", category: "Policies",
    description: "Refer people you would love to work with and earn a referral bonus.",
    blocks: [
      { h1: "Employee Referral Policy" }, { note: EFFECTIVE },
      { h2: "1. Who can refer" }, P("All employees except HR / Talent Acquisition and the hiring manager for the role."),
      { h2: "2. Bonus" }, ...L("Up to 3 years of experience: Rs. 15,000.", "3 to 7 years: Rs. 30,000.", "More than 7 years: Rs. 50,000."),
      { h2: "3. Rules" }, ...L("Submit the referral through the Employee Referral quick link before the candidate is in our system from another source.", "The bonus is paid after the new joiner completes 90 days and both of you are still employed.", "Rehires within 12 months and interns are not eligible."),
    ],
  },
  {
    title: "Notice Period & Exit Policy", category: "Policies",
    description: "Resignation, notice period, handover and full and final settlement.",
    blocks: [
      { h1: "Notice Period & Exit Policy" }, { note: EFFECTIVE },
      { h2: "1. Notice period" }, ...L("During probation: 15 days.", "After confirmation: 60 days, or as stated in your appointment letter."),
      { h2: "2. Resigning" }, P("Email your resignation to your manager and HR. HR confirms your last working day in writing. Earned Leave cannot be used to shorten the notice period unless your manager agrees."),
      { h2: "3. Handover" }, ...L("Complete the handover checklist with your manager.", "Return the laptop, ID card and any other company property on your last day.", "Transfer ownership of your work files and documents."),
      { h2: "4. Full and final settlement" }, P("Settled within 45 days of the last working day, after clearance from IT, Finance and Admin. The relieving letter and experience letter are issued with the settlement."),
    ],
  },
  {
    title: "Holiday List 2027", category: "Calendars",
    description: "Office holidays for the calendar year. The same list is shown on the Home page.",
    blocks: [],
  },
];

async function main() {
  const db = await openDb();
  const [admin] = await db.select().from(t.employees).where(eq(t.employees.role, "admin")).orderBy(asc(t.employees.id)).limit(1);
  const by = admin?.id ?? null;

  const saveFile = async (name: string, mime: string, bytes: Uint8Array) => {
    const [f] = await db.insert(t.files).values({ name, mime, size: bytes.byteLength, data: Buffer.from(bytes).toString("base64"), uploadedById: by }).returning();
    return f.id;
  };

  // 1. Documents
  const haveDocs = await db.select({ id: t.documents.id }).from(t.documents).limit(1);
  if (!haveDocs.length) {
    const types = await db.select().from(t.leaveTypes).orderBy(asc(t.leaveTypes.sort));
    const leave: Doc = {
      title: "Leave & Attendance Policy", category: "Policies", requiresAck: true,
      description: "Shift timings, regularization, leave types and balances. Mirrors the rules the HRMS applies.",
      blocks: [
        { h1: "Leave & Attendance Policy" }, { note: EFFECTIVE },
        { h2: "1. Shift and attendance" }, ...L("General shift: 10:00 AM – 7:00 PM, Monday to Friday. Saturday and Sunday are weekly offs.", "Attendance comes from the COSEC biometric device. A first IN after 10:00 AM is marked late.", "A missed punch can be regularized from Me → Attendance (⋮ → Request Regularization) within 60 days; your manager approves it."),
        { h2: "2. Leave types" },
        ...types.filter((x) => x.active).flatMap((x): Block[] => [{ b: `${x.name} (${x.code})` }, ...(x.policy ? [{ li: x.policy }] : [])]),
        { h2: "3. Applying for leave" }, ...L("Apply from Home or Me → Leave → Request Leave. Half days are allowed for the first or second half.", "Cancel a leave from Me → Leave → History. The days go back to your balance.", "Unplanned absence without leave is deducted from Earned Leave."),
      ],
    };
    const hol = await db.select().from(t.holidays).orderBy(asc(t.holidays.date));
    const year = new Date().getFullYear() + 1;
    const list = hol.filter((h) => h.date.startsWith(String(year)));
    const holidayDoc = POLICIES.find((d) => d.title.startsWith("Holiday"))!;
    holidayDoc.title = `Holiday List ${year}`;
    holidayDoc.blocks = [
      { h1: `Holiday List ${year}` }, { note: "Office holidays for New Delhi. Weekly offs: Saturday and Sunday." },
      ...(list.length ? list : hol.slice(-12)).map((h) => ({ li: `${new Date(`${h.date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })} — ${h.name}` })),
    ];
    const all = [POLICIES[0], leave, ...POLICIES.slice(1)];
    for (const d of all) {
      const pdf = makePdf({ title: d.title, org: ORG, footer: FOOTER, blocks: d.blocks });
      const fileId = await saveFile(`${d.title.replace(/[^\w &-]+/g, "").trim()}.pdf`, "application/pdf", pdf);
      await db.insert(t.documents).values({ title: d.title, category: d.category, description: d.description, fileId, requiresAck: d.requiresAck ? 1 : 0, publishedById: by });
    }
    console.log(`Created ${all.length} demo policy documents.`);
  }

  // 2. Quick links
  const haveLinks = await db.select({ id: t.quickLinks.id }).from(t.quickLinks).limit(1);
  if (!haveLinks.length) {
    const docs = await db.select().from(t.documents);
    const coc = docs.find((d) => d.title === "Code of Conduct");
    const links: (typeof t.quickLinks.$inferInsert)[] = [
      { title: "Employee Referral", kind: "form", url: "https://docs.google.com/forms/d/e/REPLACE_WITH_YOUR_FORM/viewform", sort: 1 },
      { title: "Finance Queries Helpdesk", kind: "link", url: "mailto:finance@example.com?subject=Finance%20query", sort: 2 },
      { title: "Apply Leave", kind: "link", url: "/me/leave", sort: 3 },
      { title: "Company Policies", kind: "link", url: "/org/documents", sort: 4 },
      { title: "Feedback Box", kind: "form", url: "https://docs.google.com/forms/d/e/REPLACE_WITH_YOUR_FORM/viewform", sort: 5 },
      ...(coc ? [{ title: "Code of Conduct", kind: "file" as const, fileId: coc.fileId, sort: 6 }] : []),
    ];
    for (const l of links) await db.insert(t.quickLinks).values({ ...l, createdById: by });
    console.log(`Created ${links.length} demo quick links (edit them under Admin → Home & documents).`);
  }

  // 3. A welcome announcement
  const havePosts = await db.select({ id: t.posts.id }).from(t.posts).limit(1);
  if (!havePosts.length && by) {
    const exp = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    await db.insert(t.posts).values({ kind: "announcement", authorId: by, body: "Policies are now in the HRMS. Open Org → Documents to read them, and acknowledge the ones marked “Acknowledgement required”.", payload: { title: "Company policies are live" }, expiresOn: exp });
    console.log("Created a welcome announcement.");
  }
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
