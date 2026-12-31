# ZOInvest HRMS Backend (Express + TypeScript + MongoDB)

Standalone HRMS backend designed as a **drop-in Keka v1 API replacement** for `zo-alum-demo`, with native HRMS CRUD, JWT + OTP auth, Nodemailer SMTP, and **Backblaze B2 / GridFS / local** encrypted file storage.

All MongoDB collections are prefixed with `hrms_*` so connecting to an existing database (e.g., `finance_hrms`) never collides with `zo-alum-demo` collections.

The Next.js frontend in `../src/` connects directly to this backend using native MongoDB UUIDs (`kekaEmployeeId` for employees, `externalId` for other collections).

## Directory layout (`controllers/`)

Controllers are grouped by domain, mirroring `routes/`:

```text
controllers/
  auth/       authController.ts, passwordController.ts
  keka/       oauthController.ts, hrisController.ts, payrollController.ts, timeController.ts
  org/        systemController.ts, settingsController.ts, auditController.ts, lookupController.ts,
              fileController.ts, orgController.ts, employeeController.ts, employeePayrollController.ts
  payroll/    payrollController.ts
  time/       attendanceController.ts, timeConfigController.ts, attendanceRequestController.ts,
              leaveTypeController.ts, leaveController.ts
  workspace/  inboxController.ts, contentController.ts
  lifecycle/  exitsController.ts, exitTasksController.ts, onboardingController.ts,
              onboardingTasksController.ts, candidatePortalController.ts,
              hireController.ts, applicationsController.ts
```

Shared auth/identity/file lookup helpers live in `utils/identity.ts`.

## Quick start

```bash
cd backend
npm install
npm run typecheck
npm test
npm run dev      # http://localhost:4000
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Run locally with `tsx watch` |
| `npm run build` / `npm start` | Compile TypeScript to `dist/` and run |
| `npm run seed` | Idempotently insert sample Working + Relieved employees, payroll, F&F, lookups, admin user, and a `zo_alum_client` OAuth app |
| `npm run import:keka` | Idempotently pull data from the Keka tenant configured in `KEKA_*` env vars into `hrms_*` collections (never deletes existing data) |
| `npm run create:api-client -- "ZO Alum"` | Generate/rotate `KEKA_CLIENT_ID`, `KEKA_CLIENT_SECRET`, and `KEKA_API_KEY` |
| `npm test` | Run Vitest + Supertest integration suite on `mongodb-memory-server` |

## Switching `zo-alum-demo` from Keka to this backend

`zo-alum-demo/backend/services/kekaClient.ts` requires **zero code changes**. Update only `zo-alum-demo/backend/.env`:

```env
KEKA_API_BASE_URL=http://localhost:4000
KEKA_TOKEN_URL=http://localhost:4000/connect/token
KEKA_CLIENT_ID=<from create:api-client>
KEKA_CLIENT_SECRET=<from create:api-client>
KEKA_API_KEY=<from create:api-client>
```

### Keka v1-compatible endpoints implemented

- `POST /connect/token` (`application/x-www-form-urlencoded`: `grant_type=kekaapi`, `client_id`, `client_secret`, `api_key`)
- **HRIS**
  - `GET /api/v1/hris/employees` (`employmentStatus`, `employeeIds`, `employeeNumbers`, `searchKey`, `inProbation`, pagination)
  - `GET /api/v1/hris/noticeperiods`
  - `GET /api/v1/hris/exitreasons`
  - `GET /api/v1/hris/documents/types`
  - `GET /api/v1/hris/employees/:kekaEmployeeId/documenttypes/:documentTypeId/documents`
  - `GET /api/v1/hris/employees/:kekaEmployeeId/documents`
  - `GET /api/v1/hris/employees/:kekaEmployeeId/documents/:kekaDocumentId/attachment/:kekaAttachmentId`
- **Payroll**
  - `GET /api/v1/payroll/employees/financialdetails`
  - `GET /api/v1/payroll/salarycomponents`
  - `GET /api/v1/payroll/salarystructures`
  - `GET /api/v1/payroll/salaries`
  - `GET /api/v1/payroll/paygroups`
  - `GET /api/v1/payroll/paygroups/:payGroupId/paycycles`
  - `GET /api/v1/payroll/paygroups/:payGroupId/paycycles/:payCycleId/payregister`
  - `GET /api/v1/payroll/paygroups/:payGroupId/paycycles/:payCycleId/paybatches`
  - `GET /api/v1/payroll/paygroups/paycycles/paybatches/payments`
  - `GET /api/v1/payroll/paygroups/:payGroupId/paycycles/:payCycleId/paybatches/:payBatchId/payments`
  - `GET /api/v1/payroll/employees/fnf`
  - `GET /api/v1/payroll/employees/:kekaEmployeeId/form16`
- **Time**
  - `GET /api/v1/time/leavetypes`
  - `GET /api/v1/time/leavebalance`
  - `GET /api/v1/time/leaverequests`
- **Signed file download** (returned in `fileURL` fields):
  - `GET /api/v1/files/signed/:token`

## Native HRMS endpoints (`/api/hrms/*` + `/api/integrations/cosec`)

Complete MongoDB parity for every HRMS module:
- **Auth & API clients:** `POST /auth/login`, `POST /auth/otp/request`, `POST /auth/otp/verify`, `GET /auth/me`, `GET /auth/viewer`, `POST /auth/password/change`, `POST /auth/password/set`, `POST /auth/users`, `GET/POST /auth/api-clients`, `POST /mail/test`
- **Org, Settings, Files, Search & Exports:** `GET /settings`, `PUT /settings/:key`, `POST /files`, `GET /files/:id/meta`, `GET /files/:id`, `GET /org/dashboard`, `GET /org/tree`, `GET /search`, `POST /org/add-employee`, `GET /export/people`, `GET /export/attendance`, `GET /lookups`, `POST /lookups/*`, `GET/POST /audit-logs`
- **Employees & Payroll:** `/employees/*` (CRUD, financial details, salary, F&F, Form 16 & HRIS doc uploads to Backblaze/GridFS/local), `/payroll/*` (components, structures, pay groups, cycles, pay register, batches, payments)
- **Time, Leave & COSEC:** `/time/settings`, `/time/holidays`, `/time/policies`, `/attendance` (`days`, `clock`, `regularize`, `requests`), `/leave/*` (`types`, `plans`, `credits`, `balances`, `requests`, `apply` with sandwich rule, `year-end`), and `POST /api/integrations/cosec` (Bearer `COSEC_SYNC_SECRET`)
- **Inbox & Notifications:** `/inbox`, `/notifications`, `/notifications/read`, `/activity`, `/activity/:ref`
- **Home Feed, Content, Policies & Forms:** `/content/quick-links`, `/content/posts` (likes, comments, polls), `/content/documents` (acks & download), `/forms/:form` (anonymous feedback supported)
- **Exits:** `/exits/settings`, `/exits/templates`, `/exits/tasks`, `/exits` (`review`, `survey`, `finalize` — finalizing automatically marks employee `Relieved` and creates/updates `FnFSettlement` for `zo-alum-demo`)
- **Onboarding & Public Portal:** `/onboarding/*` (settings, templates, tasks, candidates, offer release, BGV, doc verify, archive, hire) + unauthenticated `/public/join/:token`
- **Hire / ATS & Public Careers:** `/hire/*` (settings, insights, requisitions, jobs, applications, move stage to `Preboarding`, interviews + `.ics` export, scorecards) + unauthenticated `/public/careers`
- **Health:** `GET /health`

## Notes on your current `backend/.env`

1. **Backblaze B2:** Your `.env` currently has `STORAGE_DRIVER=local` along with `BACKBLAZE_KEY_ID`, `BACKBLAZE_KEY_NAME`, and `BACKBLAZE_APPLICATION_KEY`. Switch `STORAGE_DRIVER=backblaze` to store uploaded HRIS documents and Form 16 PDFs in Backblaze B2 (encrypted at rest via `DOCUMENT_ENCRYPTION_KEY`). If your B2 key isn't scoped to a single bucket, also set `BACKBLAZE_BUCKET_ID` and `BACKBLAZE_BUCKET_NAME`.
2. **JWT secrets:** `JWT_ADMIN_SECRET` and `JWT_ALUM_SECRET` currently contain placeholder strings — replace both with 32+ random characters before deploying to production.
3. **CORS:** `CORS_ORIGIN` currently lists `http://localhost:5173`. Add `http://localhost:3000` if calling from the Next.js app.
4. **SMTP safety:** `MAIL_REDIRECT_TO` is set, so in non-production all outbound emails are safely redirected there.
5. **Security:** Never commit `backend/.env` (already ignored by `backend/.gitignore`). Rotate any credentials that were previously shared across repos/environments.
