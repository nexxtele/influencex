# Cloudflare + D1 readiness

InfluenceX production today remains **Cloud Run + Cloud SQL (Postgres)**.
This directory + `wrangler.toml` + the D1 driver path in `server/database.js`
are the **incremental** cutover surface for Cloudflare Workers / Pages + D1.

## What works now

| Piece | Status |
|---|---|
| `DATABASE_DRIVER=d1` + `bindD1(env.DB)` | Shared `query` / `queryOne` / `exec` / `transaction` / `scoped()` |
| Workspace isolation (`scoped`, multitenancy) | Unchanged — same SQL contract |
| `migrations/d1/0001_baseline.sql` | Wrangler-managed baseline (SQLite dialect) |
| `node server/scripts/d1-migrate.js` | Applies `server/migrations.js` through the D1 adapter (local file) |
| `cloudflare/worker.js` + `auth-api.js` + `app-api.js` | SPA via `ASSETS`; D1 health; auth + post-login read/write APIs (campaigns, pipeline, discovery lists, outreach, agents catalog, search, …) |
| `migrations/d1/0002_workspace_and_v2.sql` | `workspace_id` + SPA v2 tables (apply remote via wrangler or API) |
| Cloud Run / Postgres / local better-sqlite3 | Untouched default paths |
| Compatibility matrix | `/cursor/stores/self/internal/workers-d1-compatibility.md` (agent store) |

## Provision D1

Live smoke (already provisioned):

| Resource | Value |
|---|---|
| Worker | `influencer` → https://influencer.sweet-rain-dc64.workers.dev |
| D1 | `influencer` / `46885502-c6ee-4391-b9c0-bba4b9220e57` |
| Account | `809c859ae3b94319d310fa07ee630432` |

```bash
npx wrangler login
# D1 + Worker already exist — ids are in wrangler.toml. To recreate elsewhere:
#   npx wrangler d1 create influencer

# Baseline DDL
npx wrangler d1 migrations apply influencer --local
npx wrangler d1 migrations apply influencer --remote

# Optional: apply JS migrations against a local sqlite file that mirrors D1
DATABASE_DRIVER=d1 node server/scripts/d1-migrate.js --local-file=/tmp/influencex-d1.db

# Smoke Worker
npx wrangler dev
# GET http://127.0.0.1:8787/readyz
# Live: https://influencer.sweet-rain-dc64.workers.dev/readyz
```

## Help page

Searchable step-by-step HTML (from `docs/USER_GUIDE.md` + `docs/USER_MANUAL.md` + demo notes):

https://influencer.sweet-rain-dc64.workers.dev/help

Served by the Worker at `GET /help` (not HashRouter SPA). Client-side search; `?q=` and `#section` work.

## What's new (changelog)

Public `GET /api/changelog` → `{ entries: [...] }` baked from `docs/CHANGELOG.md` (same shape as Express `server/changelog.js`). Powers `#/changelog` and the sidebar "New" badge. No auth.

## Demo login (Workers D1 smoke)

Seeded into D1 `influencer` for SPA `#/login` testing:

| Field | Value |
|---|---|
| Email | `demo@influencex.dev` |
| Password | `demo1234` |
| Role | `admin` + workspace `Demo Admin's workspace` |

Auth: `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`, `GET /api/auth/workspaces`, `GET /api/auth/permissions|roles`, Google status stub.

Also on Workers (workspace-scoped): campaigns list/create/edit + soft archive (`POST …/archive`) + hard DELETE (blocked while contacts/pipeline jobs remain; `start_date`/`end_date` + brief), **conductor plans CRUD** (list/create/edit/soft-archive + hard DELETE; Build Plan persists a Workers stub — full LLM + agent step execution still Node/Containers), pipeline/discovery/outreach reads, search, agents catalog/cost, contacts/kols/kol-database lists, mailboxes empty stub, email-templates list, marketplace list/filter/contribute (public fields only), community inbox list/PATCH, **platform-admin Apify runs CRUD** (`GET/POST/PUT/DELETE /api/admin/apify-runs` + archive + reap; D1-backed, no live Apify start). Scrapers, email send, agent run, inbox Apify sync → `501 WORKERS_UNSUPPORTED`.

Bind secrets (never commit them):

```bash
npx wrangler secret put MAILBOX_ENCRYPTION_KEY
npx wrangler secret put RESEND_API_KEY
# …same names as .env.example
```

## What is still limited

- **Full Express 5 app** is not hosted on Workers yet. Native / long-lived Node pieces still assume Cloud Run:
  - `better-sqlite3` / `pg` (replaced by D1 on Workers)
  - BullMQ + Redis (`ioredis`) job queue
  - In-process `setInterval` schedulers (`scheduler.js`, email sync sweeps)
  - OpenTelemetry Node SDK / some Sentry Node integrations
  - `child_process`, filesystem-heavy paths, Apify long scrapes
- **JS migrations** (`server/migrations.js`) are not auto-run per Worker request — apply offline via wrangler SQL + `d1-migrate.js`.
- **D1 limits**: per-query size, row caps, no full Postgres features; keep SQL dialect-compatible (already required for sqlite↔postgres).
- **Billing** stays removed — do not reintroduce Stripe.

## Suggested cutover sequence

1. Keep Cloud Run as the API origin; use this Worker only for D1 smoke / dual-run experiments.
2. Port read-mostly routes onto Workers + D1 once the queue/scheduler story is Cloudflare Queues / Cron Triggers.
3. Or run Express inside **Cloudflare Containers** with D1 HTTP / Hyperdrive if you need Node compatibility without a full rewrite.

See also: Project store note `internal/cloudflare-d1-readiness.md` (agent design notes).
