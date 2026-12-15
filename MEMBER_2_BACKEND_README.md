# RoadSafety — Member 2 Guide: Backend API & Infrastructure (`road-safety-api`)

> **Instructions for Antigravity:** You are building **Repository 2 (`road-safety-api`)** of a 3-repository emergency response web application ("Emergency Care that Saves Crash Victims"). Read this entire document carefully before creating files or writing code. Follow all architectural, concurrency, security, and testing standards strictly. **Never mention AI, Antigravity, or any assistant in git commits or PRs.**

---

## 1. Mission & Primary Goal

Minimize the time between a road accident being reported by a bystander and an ambulance or trained emergency professional reaching the accident location.

---

## 2. Three-Repository Architecture

1. **`road-safety-web` (Member 1):** React + TypeScript + Vite PWA.
2. **`road-safety-api` (YOU — Member 2):** Node.js + Fastify + TypeScript + PostgreSQL (with PostGIS) + WebSockets + S3-compatible Object Storage (MinIO locally) + Redis (optional for WS pub-sub/rate limiting).
3. **`@samplewave-51bit/dispatch-core` (`road-safety-dispatch-core`, Member 3):** Pure domain library & contracts package (Zod schemas, TypeScript types, H3 grid math, responder allocation scoring, and state machines).

**How you integrate with `@samplewave-51bit/dispatch-core`:**
- Add a `.npmrc` in `road-safety-api` pointing the scope to GitHub Packages:
  ```ini
  @samplewave-51bit:registry=https://npm.pkg.github.com
  //npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
  ```
- Install the published package: `npm install @samplewave-51bit/dispatch-core@0.1.2`
- Use its Zod schemas for request/response validation, `selectRespondersForIncident` for dispatch candidate selection, `evaluateGridReadiness` for grid `< 2` checks, `getBengaluruSeedGrids()` for initial seed data (Bengaluru accident-prone corridors, designed to scale pan-India), `getApproximateLocation` for `incident.alert` coordinate masking, `transitionIncident` / `mapIncidentStatusToResponderStatus` for state transitions, and `canViewSensitiveIncidentDetails` for privacy masking.
- **Do NOT** split this backend into microservices. Keep all persistence, auth, WebSockets, and media orchestration in this single modular Fastify service.

---

## 3. Database Schema & Migrations (PostgreSQL + PostGIS)

Implement SQL migrations for these core tables:

1. **`users`**:
   - `id UUID PRIMARY KEY`, `role VARCHAR` (`BYSTANDER | AMBULANCE | PROFESSIONAL | ADMIN`), `name`, `phone UNIQUE`, `email`, `password_hash`, `is_verified BOOLEAN`, `consent_location_share BOOLEAN`, `created_at TIMESTAMPTZ`.
2. **`responder_profiles`**:
   - `user_id UUID PRIMARY KEY REFERENCES users(id)`, `responder_type VARCHAR` (`AMBULANCE | PROFESSIONAL`), `vehicle_number`, `license_or_cert_id`, `verification_status VARCHAR` (`PENDING | VERIFIED | SUSPENDED`), `operational_status VARCHAR` (`AVAILABLE | DISPATCHED | EN_ROUTE_TO_SCENE | ON_SCENE | TRANSPORTING | RETURNING | ON_BREAK | MAINTENANCE | OFFLINE`), `current_location GEOGRAPHY(Point, 4326)`, `current_grid_id VARCHAR`, `last_seen_at TIMESTAMPTZ`.
3. **`grid_zones`**:
   - `grid_id VARCHAR PRIMARY KEY` (H3 index), `name`, `risk_level VARCHAR` (`HIGH | MEDIUM | NORMAL`), `min_ambulances INT DEFAULT 2`, `boundary_geojson JSONB`, `center_point GEOGRAPHY(Point, 4326)`.
4. **`incidents`**:
   - `id UUID PRIMARY KEY`, `bystander_user_id UUID NULLABLE REFERENCES users(id)`, `bystander_session_hash VARCHAR`, `bystander_phone_temp VARCHAR`, `location GEOGRAPHY(Point, 4326)`, `grid_id VARCHAR`, `status VARCHAR`, `severity_estimate VARCHAR`, `optional_details JSONB`, `assigned_ambulance_id UUID NULLABLE REFERENCES users(id)`, `version INT NOT NULL DEFAULT 0`, `reported_at TIMESTAMPTZ`, `dispatched_at TIMESTAMPTZ`, `arrived_at TIMESTAMPTZ`, `resolved_at TIMESTAMPTZ`.
5. **`incident_assignments`**:
   - `id UUID PRIMARY KEY`, `incident_id UUID REFERENCES incidents(id)`, `responder_id UUID REFERENCES users(id)`, `assignment_role VARCHAR` (`PRIMARY_AMBULANCE | FIRST_RESPONDER_PRO`), `status VARCHAR` (`ACTIVE | CANCELLED | COMPLETED`), `accepted_at TIMESTAMPTZ`.
   - **CRITICAL CONCURRENCY INDEX:**
     ```sql
     CREATE UNIQUE INDEX uniq_active_primary_ambulance
     ON incident_assignments (incident_id)
     WHERE assignment_role = 'PRIMARY_AMBULANCE' AND status = 'ACTIVE';
     ```
6. **`incident_media`**:
   - `id UUID PRIMARY KEY`, `incident_id UUID REFERENCES incidents(id)`, `storage_key VARCHAR`, `media_type VARCHAR` (`VIDEO | IMAGE`), `mime_type VARCHAR`, `size_bytes BIGINT`, `upload_status VARCHAR` (`PENDING | UPLOADED | FAILED`), `created_at TIMESTAMPTZ`.
7. **`audit_logs`**:
   - `id UUID PRIMARY KEY`, `actor_id UUID NULLABLE`, `actor_role VARCHAR`, `action VARCHAR`, `target_type VARCHAR`, `target_id VARCHAR`, `metadata JSONB`, `ip_address VARCHAR`, `created_at TIMESTAMPTZ`.

---

## 4. API Endpoints, Concurrency & Security Rules

### Endpoints (`/api/v1`)
- **Auth:** `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh` (JWT access + refresh tokens; bcrypt/argon2 password hashing).
- **Incidents:**
  - `POST /incidents` — **Allows anonymous/guest bystanders** (no login wall). Computes `gridId` via `getGridId()`, inserts incident as `ALERTING`, issues a short-lived incident-scoped `bystanderToken` JWT, runs `selectRespondersForIncident()`, broadcasts `incident.alert` over WebSocket (with **masked/approximate** location, NO bystander phone), and auto-escalates to Wave 1/2 if unaccepted after 15–20s.
  - `PATCH /incidents/:id` — Authorized by creator (`bystanderToken` or `userId`). Updates `optionalDetails` / `severityEstimate`.
  - `GET /incidents/:id` — Uses `canViewSensitiveIncidentDetails()` from `dispatch-core` to mask `bystanderContact` and withhold signed media URLs unless the caller is the creator, `ADMIN`, or an actively assigned responder.
  - `POST /incidents/:id/accept` — **Atomic Transaction:**
    - If `AMBULANCE`: Lock incident row (`SELECT ... FOR UPDATE`), verify status is `ALERTING`, insert `PRIMARY_AMBULANCE` assignment (protected by `uniq_active_primary_ambulance`), update incident to `DISPATCHED` (`version = version + 1`), update responder `operational_status = 'DISPATCHED'`. Return **`409 Conflict` (`CONFLICT_ALREADY_CLAIMED`)** if already claimed. Broadcast `incident.claimed` to other alerted units.
    - If `PROFESSIONAL`: Allow up to configured max (e.g. 2) `FIRST_RESPONDER_PRO` assignments alongside the ambulance.
  - `POST /incidents/:id/status` — Validates transition via `transitionIncident()` and atomically updates responder's `operational_status` via `mapIncidentStatusToResponderStatus()`. Writes to `audit_logs`.
- **Media (Private S3/MinIO Bucket):**
  - `POST /incidents/:id/media/presign` — Validates MIME & size (<= 100 MB), returns short-lived pre-signed `PUT` URL.
  - `POST /incidents/:id/media/confirm` — Marks `UPLOADED`/`FAILED`, notifies assigned responders via `incident.updated`.
  - Never expose public S3 URLs; generate short-lived signed `GET` URLs only inside authorized `GET /incidents/:id` responses.
- **Responders & Grids:**
  - `PUT /responders/me/location` — Updates PostGIS point, `current_grid_id`, `last_seen_at`; relays `responder.location` to subscribed incident room if assigned.
  - `PUT /responders/me/status` — Validates manual status change via `transitionResponderStatusManual()` (blocks manual override if actively assigned). Triggers grid readiness check; emits `grid.understaffed` to `ops` room if any `HIGH`/`MEDIUM` grid drops below `min_ambulances` (2).
  - `GET /grids/coverage` — Admin/Ops endpoint calling `evaluateGridReadiness()`.
- **Background Job:** Periodically mark responders with `last_seen_at < NOW() - 90s` as `OFFLINE` and re-check grid readiness.

---

## 5. Quality Bar & Testing Requirements

- **Security:** Rate-limit `POST /incidents` and auth endpoints; never log secrets/passwords; enforce RBAC on every route; write `audit_logs` for auth, acceptance, status changes, and media access.
- **Tests Required (Vitest / Supertest against real test Postgres):**
  1. Auth & RBAC boundary tests (bystander cannot accept incident, unassigned ambulance cannot read bystander phone or signed media URL).
  2. **Concurrent Acceptance Test:** Fire 5–10 parallel `POST /incidents/:id/accept` requests from different ambulances; assert **exactly 1** gets `200` and all others get `409 Conflict`.
  3. Incident & responder status sync + grid `< 2` understaffed detection tests.
  4. API contract tests validating responses against `@samplewave-51bit/dispatch-core` Zod schemas.
- **Deliverables:** Complete source, SQL migrations + seed script, `docker-compose.yml` (Postgres/PostGIS + MinIO + Redis), `.env.example`, OpenAPI/API docs, `README.md`, and clean git history (no AI mentions in commits).

---

## 6. Sequence of Work (Start Immediately)

1. **Immediate Start (Parallel):** Set up `docker-compose.yml` (PostGIS + MinIO), Fastify skeleton, SQL migrations, and install `@samplewave-51bit/dispatch-core`.
2. **Milestone 1:** Auth/RBAC, `POST /incidents`, atomic `POST /incidents/:id/accept`, and WebSocket gateway (`incident.alert`, `incident.claimed`).
3. **Milestone 2:** Pre-signed media upload/confirm, `PATCH /incidents/:id`, live location relay, and audit logs.
4. **Milestone 3:** `GET /grids/coverage`, stale-heartbeat worker, concurrency/RBAC/contract test suites, and integration with Member 1.
