# ResQNet — Emergency Road Safety Dispatch Platform

> **"Emergency Care that Saves Crash Victims"** — Minimize the time between a road accident being reported by a bystander and an ambulance or trained emergency professional reaching the scene.

---

## Repository Architecture

| Package / Directory | Role | Tech Stack |
| :--- | :--- | :--- |
| [`road-safety-dispatch-core/`](./road-safety-dispatch-core) | Shared domain contracts, H3 grid math, responder allocation scoring & state machines (`@samplewave-51bit/dispatch-core@0.1.2`) | TypeScript, Zod, `h3-js`, Vitest |
| [`road-safety-api/`](./road-safety-api) | Modular monolith backend API, atomic dispatch, WebSocket gateway, private media pipeline & heartbeat worker | Node 20, Fastify 5, TypeScript, PostgreSQL/PostGIS, MinIO/S3, Redis |
| [`road-safety-web/`](./road-safety-web) | Bystander SOS, responder & ops PWA (see [`MEMBER_1_FRONTEND_README.md`](./MEMBER_1_FRONTEND_README.md)) | React, TypeScript, Vite |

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

## Demo & Development Credentials & Addresses

### Local Service & App Addresses
| Surface / Endpoint | Address | Purpose |
| :--- | :--- | :--- |
| Web App — Bystander SOS | `http://localhost:5173/` | 1-tap SOS, live tracking, async media upload |
| Web App — Responder Console | `http://localhost:5173/responder` | Ambulance & trained professional sign-in, alerts, status |
| Web App — Ops & Grid Dashboard | `http://localhost:5173/ops` | Admin sign-in, H3 grid readiness, responder verification |
| Web App — Design System | `http://localhost:5173/design-system` | GIGW 3.0 UI kit preview |
| Backend API Base | `http://localhost:3000/api/v1` | Fastify REST API |
| Backend WebSocket | `ws://localhost:3000/ws` | Real-time alerts, location & grid updates |
| API Swagger Docs | `http://localhost:3000/docs` | OpenAPI interactive docs (`ENABLE_SWAGGER=true`) |
| API Readiness / Health | `http://localhost:3000/ready` | Checks Postgres, Redis, and MinIO connectivity |
| API Metrics | `http://localhost:3000/metrics` | Prometheus metrics endpoint |

### Live API Seeded Accounts (`road-safety-api/scripts/seed.ts`)
> Created automatically by `npm run seed` (non-production environments seed the demo responder accounts too).

| Role | Name | Email | Phone | Password |
| :--- | :--- | :--- | :--- | :--- |
| `ADMIN` | Operations Admin | `admin@roadsafety.local` | `+919900000001` | `Admin@RoadSafety123!` *(or `SEED_ADMIN_PASSWORD`)* |
| `AMBULANCE` | Demo Ambulance 01 | `amb1@roadsafety.local` | `+919900000002` | `Responder@123!` *(or `SEED_DEMO_PASSWORD`)* |
| `PROFESSIONAL` | Demo First Responder 01 | `pro1@roadsafety.local` | `+919900000003` | `Responder@123!` *(or `SEED_DEMO_PASSWORD`)* |

### Frontend MSW Mock Mode (`VITE_USE_MOCK_API=true`)
| Role | Label | Phone | Password |
| :--- | :--- | :--- | :--- |
| `ADMIN` | Operations Admin | `+919900000001` | `Admin@RoadSafety123!` |
| `ADMIN` | Ops Commander (Bengaluru) | `+919800009999` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1081 (Silk Board) | `+919800001081` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1082 (Silk Board) | `+919800001082` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1083 (Hebbal) | `+919800001083` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1084 (Hebbal) | `+919800001084` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1085 (KR Puram) | `+919800001085` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1086 (KR Puram) | `+919800001086` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1087 (Marathahalli) | `+919800001087` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1088 (Marathahalli) | `+919800001088` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1089 (Marathahalli Surplus) | `+919800001089` | `demo-password` |
| `AMBULANCE` | KA-01-EM-1090 (E-City) | `+919800001090` | `demo-password` |
| `PROFESSIONAL` | Dr. Meera Nair (Trauma Pro) | `+919800003301` | `demo-password` |

### Local Docker Infrastructure (`road-safety-api/docker-compose.yml`)
| Service | Address | Username / Access Key | Password / Secret Key | Database / Bucket |
| :--- | :--- | :--- | :--- | :--- |
| PostgreSQL + PostGIS (dev) | `postgresql://localhost:5432/roadsafety` | `roadsafety` | `roadsafety_dev_password` | `roadsafety` |
| PostgreSQL + PostGIS (test) | `postgresql://localhost:5433/roadsafety_test` | `roadsafety` | `roadsafety_test_password` | `roadsafety_test` |
| MinIO S3 API | `http://localhost:9000` | `minioadmin` | `minioadmin_dev_password` | `incident-media` |
| MinIO Web Console | `http://localhost:9001` | `minioadmin` | `minioadmin_dev_password` | — |
| Redis | `redis://localhost:6379` | *(none)* | *(none)* | — |

---

## CI Workflows

- [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) — Typechecks, tests, and builds `road-safety-dispatch-core` on Node 20 & 22.
- [`.github/workflows/api-ci.yml`](./.github/workflows/api-ci.yml) — Typechecks, builds, and runs the `road-safety-api` Vitest integration suite against PostGIS 16.
- [`.github/workflows/publish-dispatch-core.yml`](./.github/workflows/publish-dispatch-core.yml) — Publishes `@samplewave-51bit/dispatch-core` to GitHub Packages.
