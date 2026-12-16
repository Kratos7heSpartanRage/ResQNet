# ResQNet — Emergency Road Safety Dispatch Platform

> **"Emergency Care that Saves Crash Victims"** — Minimize the time between a road accident being reported by a bystander and an ambulance or trained emergency professional reaching the scene.

---

## Repository Architecture

| Package / Directory | Role | Tech Stack |
| :--- | :--- | :--- |
| [`road-safety-dispatch-core/`](./road-safety-dispatch-core) | Shared domain contracts, H3 grid math, responder allocation scoring & state machines (`@samplewave-51bit/dispatch-core@0.1.2`) | TypeScript, Zod, `h3-js`, Vitest |
| [`road-safety-api/`](./road-safety-api) | Modular monolith backend API, atomic dispatch, WebSocket gateway, private media pipeline & heartbeat worker | Node 20, Fastify 5, TypeScript, PostgreSQL/PostGIS, MinIO/S3, Redis |
| `road-safety-web/` *(Member 1)* | Bystander SOS, responder & ops PWA (see [`MEMBER_1_FRONTEND_README.md`](./MEMBER_1_FRONTEND_README.md)) | React, TypeScript, Vite |

Additional team guides:
- [`MEMBER_1_FRONTEND_README.md`](./MEMBER_1_FRONTEND_README.md)
- [`MEMBER_2_BACKEND_README.md`](./MEMBER_2_BACKEND_README.md)

---

## Core Capabilities

- **Zero-Login Bystander SOS (`POST /api/v1/incidents`):** Guests report an accident in < 2 seconds, receive an incident-scoped `bystanderToken`, and trigger Wave 0 → Wave 1 → Wave 2 expanding H3 ring alerts.
- **Double-Lock Atomic Acceptance (`POST /api/v1/incidents/:id/accept`):** Combines PostgreSQL `SELECT ... FOR UPDATE` with the partial unique index `uniq_active_primary_ambulance` so concurrent ambulance accepts yield `1 x 200 OK` and `N x 409 CONFLICT_ALREADY_CLAIMED`.
- **Zero-Leak Privacy & Private Media:** `GET /api/v1/incidents/:id` enforces `canViewSensitiveIncidentDetails()` to strip bystander contact info, mask exact coordinates via `getApproximateLocation()`, and withhold short-lived S3/MinIO signed GET URLs from unauthorized callers.
- **Grid Readiness & Stale-Heartbeat Worker:** Tracks H3 resolution-8 zones (seeded for Bengaluru corridors) and emits `grid.understaffed` over WebSocket (`ops` room) when any `HIGH` or `MEDIUM` risk grid drops below 2 `AVAILABLE` ambulances.

---

## Quick Start (Local Development)

### 1. Build `road-safety-dispatch-core`
```bash
cd road-safety-dispatch-core
npm install
npm run build
npm test
```

### 2. Start Infrastructure (`PostGIS`, `MinIO`, `Redis`)
```bash
cd ../road-safety-api
cp .env.example .env
docker compose up -d
```

### 3. Install API Dependencies, Migrate & Seed
```bash
npm install
npm run migrate
npm run seed
```

### 4. Run API & Integration Tests
```bash
# Development server (http://localhost:3000, OpenAPI docs at /docs)
npm run dev

# Typecheck, build & integration tests against real PostGIS (port 5433)
npm run typecheck
npm run build
npm test
```

---

## CI Workflows

- [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) — Typechecks, tests, and builds `road-safety-dispatch-core` on Node 20 & 22.
- [`.github/workflows/api-ci.yml`](./.github/workflows/api-ci.yml) — Typechecks, builds, and runs the `road-safety-api` Vitest integration suite against PostGIS 16.
- [`.github/workflows/publish-dispatch-core.yml`](./.github/workflows/publish-dispatch-core.yml) — Publishes `@samplewave-51bit/dispatch-core` to GitHub Packages.
