# ZOInvest HRMS (Next.js)

The Next.js + Postgres rebuild of the Apps Script HRMS in `../apps-script`. Built in phases:

| Phase | Scope | Status |
|---|---|---|
| 1 | Foundation: Google sign-in, roles, employee master (keyed by employee code), directory, profiles, org chart, My Team, Inbox, audit log, CSV export | **Done** |
| 2 | Time & Leave: attendance log, web clock-in, COSEC sync, leave types/balances/requests (sandwich rule), regularization, WFH/OD, partial day, comp-off, team grid, attendance CSV | **Done** |
| 3 | People: documents, onboarding & probation, exits | |
| 4 | Performance & Engage: goals, reviews, 1:1s, feedback, PIP, announcements, surveys, pulse | |
| 5 | Expenses & travel, payroll (view-only: salary, payslips, tax) | |

## Run it locally

```powershell
cd web
npm.cmd install
npm.cmd run setup      # creates the local database (.data/pglite), imports employees (data/sheet-snapshot.json)
                       # and attendance, holidays and leave history (data/sheet-attendance.json)
npm.cmd run dev        # http://localhost:3000
```

Without Google credentials, `/login` shows a **dev sign-in** list (pick any employee). It only works under `npm run dev` with `DEV_LOGIN=true` in `.env.local`; a production build ignores it.

## How it is built

- **Next.js 16 App Router**, server components and server actions. `src/proxy.ts` only redirects visitors without a session cookie; real checks happen in `src/lib/auth/current.ts` on every request (role and status re-read from the database).
- **Database**: Drizzle ORM. Local dev uses PGlite (Postgres in WASM, no install). Production uses Neon Postgres via `DATABASE_URL`. Schema in `src/db/schema.ts`; change it, then `npm.cmd run db:generate` and `npm.cmd run db:migrate`.
- **Sign-in**: Google OAuth (Arctic) restricted to `ALLOWED_DOMAINS`, signed JWT session cookie (jose), 12-hour expiry.
- **Visibility** (`src/lib/people.ts`): everyone sees directory cards; phone, personal email and birthday only for self, manager and HR/admin; exited employees only for HR/admin.
- **Inbox** (`inbox_items`): one queue for every module. Tasks close themselves when the data is fixed (e.g. adding a work email closes "Add work email").
- **Audit log** (`audit_log`): every write, sign-in and export, with field-level before/after.
- **Time & Leave** (`src/lib/attendance.ts`, `src/lib/leave.ts`, `src/lib/leave-rules.ts`): one function builds each day's status (leave → weekly off → holiday → punches → WFH/OD → absent), and one computes balances, so the log, the leave page, the apply check and the CSV always agree.
  - Earned Leave: 2.5 days credited on the 1st of each month (joining month prorated), absences deducted, sandwich rule. Same numbers as the Leave Tracker sheet.
  - Leave is **recorded** without approval (current practice). Tick *Needs approval* on a leave type in Admin → Time & leave to route it to the manager's Inbox instead.
  - Employees **request** regularization, WFH, on duty, partial day or comp off from the ⋮ menu on a day; the manager (or admin if none) approves in the Inbox. HR/admin **regularize directly**, and those days are locked against COSEC overwrites.

## COSEC biometric sync

The COSEC server (`192.168.1.110`) is only reachable on the office network, so an office PC pushes punches to the HRMS:

1. Put a long random value in `COSEC_SYNC_SECRET` (Vercel env and `.env.local`).
2. On an always-on office PC, save the two secrets once, encrypted for that Windows user (nothing is stored in the script):
   ```powershell
   New-Item -ItemType Directory -Force "$env:USERPROFILE\.hrms"
   Get-Credential | Export-Clixml "$env:USERPROFILE\.hrms\cosec-cred.xml"
   Read-Host -AsSecureString "HRMS sync secret" | Export-Clixml "$env:USERPROFILE\.hrms\hrms-secret.xml"
   ```
3. Backfill, then schedule `scripts/cosec-relay.ps1` every 15 minutes in Task Scheduler:
   ```powershell
   powershell -ExecutionPolicy Bypass -File cosec-relay.ps1 -HrmsUrl https://<your-domain>/api/integrations/cosec -From 2026-12-01
   ```
People are matched by COSEC user ID, or by exact name the first time (the ID is then remembered). Admin → Time & leave shows the last sync and anyone not matched.

## Going live (Vercel + Neon + Google)

1. **Google OAuth client**: Google Cloud console → APIs & Services → Credentials → *Create OAuth client ID* → Web application. Authorised redirect URI: `https://<your-domain>/api/auth/google/callback` (and `http://localhost:3000/api/auth/google/callback` for local). OAuth consent screen: *Internal* (WinZO users only).
2. **Vercel project** from this `web` folder; add a **Neon** database from the Vercel Marketplace (sets `DATABASE_URL`).
3. Environment variables (see `.env.example`): `AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_DOMAINS`, `ADMIN_EMAILS`, `APP_URL`, `COSEC_SYNC_SECRET`. Leave `DEV_LOGIN` unset.
4. Run `npm.cmd run setup` once with `DATABASE_URL` pointing at Neon, then deploy.
5. Sign in with the email in `ADMIN_EMAILS`, then add each employee's work email from their profile (the Inbox lists who is missing one).
