# ZOInvest HRMS

ZOInvest HRMS consists of two parts in this repository:

- **Frontend (`/`)**: Next.js 16 App Router + React 19 UI. It holds no database connection — every read, write, file upload/download, and login calls the backend over HTTP via `BACKEND_API_URL`.
- **Unified Backend (`backend/`)**: Standalone Express + TypeScript + MongoDB API that serves both:
  1. All HRMS UI routes (`/api/hrms/*`, including public `/careers` and `/join/[token]` endpoints).
  2. Drop-in **Keka v1 API compatibility routes** (`/connect/token`, `/api/v1/*`) so `zo-alum-demo` can point at this backend by switching env vars only.
  3. **COSEC biometric sync** (`POST /api/integrations/cosec`).

## Run it locally

1. Configure `backend/.env` (see `backend/.env.example` and `backend/README.md`).
2. Start the backend (MongoDB + Express):
   ```bash
   cd backend
   npm install
   npm run dev        # http://localhost:4000
   ```
3. Configure `.env.local` in the repo root (optional in dev; defaults to `http://localhost:4000`):
   ```bash
   cp .env.example .env.local
   ```
4. Start the Next.js frontend:
   ```bash
   npm install
   npm run dev        # http://localhost:3000
   ```

## Scripts

- `npm run dev` — start Next.js dev server (`http://localhost:3000`)
- `npm run build` — build Next.js production bundle
- `npm run backend:dev` — start Express + MongoDB backend (`http://localhost:4000`)
- `npm run backend:build` — compile backend TypeScript
- `npm run backend:test` — run backend Vitest suite (uses `mongodb-memory-server`)

See [backend/README.md](backend/README.md) for MongoDB collections (`hrms_*`), SMTP/Backblaze B2 storage options, Keka import/seed scripts, and `zo-alum-demo` cutover instructions.
