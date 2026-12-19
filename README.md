# PODFlow — Multi-Tenant Logistics POD Reconciliation SaaS

Production-ready Proof of Delivery (POD) management and reconciliation platform built as a lightweight layer on top of Excel and WhatsApp.

## Tech Stack
- **Backend**: Python 3.12, FastAPI, SQLAlchemy 2.0, PostgreSQL, Celery + Redis, S3/R2 or local private storage
- **Frontend**: Next.js 15 (App Router, standalone build), React 19, TypeScript, Tailwind CSS
- **Reverse Proxy & TLS**: Caddy 2 with automatic Let's Encrypt HTTPS
- **CI**: GitHub Actions (`.github/workflows/ci.yml`)

## Core Capabilities
1. **Multi-Organization Auth & RBAC**: Self-serve organization registration (`/login`), bcrypt password hashing, tenant-scoped JWTs, and in-app Team & Roles management (`/team`).
2. **Decoupled Lifecycle Tracking**: Independent `delivery_status`, `pod_status`, and `physical_pod_status` tracks across Dashboard (`/`), Shipments (`/shipments`), Office Review Queue (`/review-queue`), and Reconciliation (`/reconciliation`).
3. **Flexible Customer Excel/CSV Import**: Auto-maps common logistics headers (`Bilty No`, `LR #`, `Docket No`, `Truck No`, `Inv No`, `From`, `To`) or accepts custom `column_map` JSON.
4. **Zero-Login Driver Upload Portal**: Expiring, revocable, shipment-scoped `/upload/[token]` mobile portal with SHA-256 duplicate detection.
5. **Production Security**: Per-IP sliding-window rate limiting on auth & public upload routes, strict security headers, `/health` & `/ready` probes, and non-root Docker containers.

## Local Development
```powershell
# Start full stack locally
docker compose up --build

# Or run frontend standalone (includes Interactive Preview mode)
cd frontend
npm install
npm run dev
```
- Frontend Console: `http://localhost:3000`
- Backend API & Docs: `http://localhost:8000/docs`

## Production Deployment (VPS with Automatic HTTPS)
1. Copy `env.production.template` to `.env` and fill in:
   - `SECRET_KEY` (strong 48+ char random string)
   - `POSTGRES_PASSWORD`
   - `PODFLOW_DOMAIN` (e.g. `app.yourdomain.com`) and `TLS_EMAIL`
   - `CORS_ORIGINS=https://app.yourdomain.com`
2. Point your domain's DNS `A` record to your VPS IP (open ports `80` and `443`).
3. Launch with the production Caddy overlay (keeps Postgres, Redis, and internal app ports private):
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```
