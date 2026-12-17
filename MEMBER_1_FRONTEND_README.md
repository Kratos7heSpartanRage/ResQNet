# RoadSafety — Member 1 Guide: Frontend Web Application (`road-safety-web`)

> **Instructions for Antigravity:** You are building **Repository 1 (`road-safety-web`)** of a 3-repository emergency response web application ("Emergency Care that Saves Crash Victims"). Read this entire document carefully before creating files or writing code. Follow all architectural, UX, security, and testing standards strictly. **Never mention AI, Antigravity, or any assistant in git commits or PRs.**

---

## 1. Mission & Primary Goal

Minimize the time between a road accident being reported by a bystander and an ambulance or trained emergency professional reaching the accident location.

**This is a responsive Web Application (PWA-ready), NOT a native mobile app.**
- Do **NOT** implement phone sensor-based automatic crash detection (deferred).
- **Speed over optional data:** Bystanders must be able to trigger an SOS in **under 2 seconds** without creating an account or waiting for video uploads.

---

## 2. Three-Repository Architecture

1. **`road-safety-web` (YOU — Member 1):** React + TypeScript + Vite + Tailwind CSS + MapLibre GL / Leaflet + Workbox (PWA) + Playwright.
2. **`road-safety-api` (Member 2):** Node.js + Fastify + TypeScript + PostgreSQL/PostGIS + WebSockets + S3/MinIO.
3. **`@samplewave-51bit/dispatch-core` (`road-safety-dispatch-core`, Member 3):** Shared TypeScript package containing Zod API contracts, WebSocket event schemas, H3 grid logic, responder allocation, and state machines.

**How you integrate with `@samplewave-51bit/dispatch-core`:**
- Add a `.npmrc` in `road-safety-web` pointing the scope to GitHub Packages:
  ```ini
  @samplewave-51bit:registry=https://npm.pkg.github.com
  //npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
  ```
- Install the published package: `npm install @samplewave-51bit/dispatch-core@0.1.2`
- Import all request/response types, enums, `OperationalStatus` tags, `IncidentStatus` enums, `BENGALURU_DEFAULT_CENTER` (default map center: `12.9716, 77.5946`; system scales pan-India), mock fixtures (`src/fixtures.ts`), and WebSocket event types from `@samplewave-51bit/dispatch-core`.
- **Never** re-invent H3 grid math or state transition rules on the frontend. Send raw WGS84 `{ latitude, longitude, accuracyMeters }` to the API and render polygons/grid IDs returned by the backend.

---

## 3. Core User Flows & Features You Own

### A. Bystander Emergency Flow (No Login Wall)
1. **Instant 1-Tap SOS (`POST /api/v1/incidents`):**
   - Large, high-contrast, accessible emergency button.
   - Auto-captures browser GPS (with a fast manual map-pin fallback if GPS fails or is denied) + client timestamp + consent toggle for contact/location sharing.
   - Immediately dispatches alerts and stores the returned `bystanderToken` in session/local storage so the bystander can track responders and add details without signing up.
2. **Async / Resumable Media Upload (Non-Blocking):**
   - **Never** block `POST /incidents` on video upload.
   - After incident creation, call `POST /api/v1/incidents/:id/media/presign`, upload video/image directly to the pre-signed URL using `PUT` with progress & automatic retry on network drop/3G, then call `POST /api/v1/incidents/:id/media/confirm`.
3. **Optional Quick-Select Form (`PATCH /api/v1/incidents/:id`):**
   - Large tap-friendly chips (vehicle count, trapped victims, unconscious, fire/fuel leak, landmark notes) shown *after* SOS is already live.
4. **Live Responder Tracker:**
   - Subscribes via WebSocket (`subscribe.incident`) to show `incident.updated` and `responder.location` on a live map, plus accepted responder name, phone, and vehicle number.

### B. Ambulance & Trained Professional Console
1. **Authentication & Verification View:** Login/register (`POST /api/v1/auth/login`, `/register`) with role (`AMBULANCE` or `PROFESSIONAL`) and license/vehicle details.
2. **Operational Status Selector (`PUT /api/v1/responders/me/status`):**
   - Responders must clearly see and toggle their current tag when idle:
     - `AVAILABLE` (eligible for alerts, counted toward grid min-2)
     - `RETURNING`
     - `ON_BREAK`
     - `MAINTENANCE`
     - `OFFLINE`
   - When assigned to an active incident, the tag automatically reflects `DISPATCHED` → `EN_ROUTE_TO_SCENE` → `ON_SCENE` → `TRANSPORTING` (do not allow manual override while assigned).
3. **Live Heartbeat (`PUT /api/v1/responders/me/location` & WS `responder.heartbeat`):**
   - Send periodic GPS updates (every 10–15s when `AVAILABLE` or active) so the backend doesn't mark the unit stale (`> 90s`).
4. **Real-Time Alert Modal & Atomic Acceptance (`POST /api/v1/incidents/:id/accept`):**
   - On `incident.alert` WebSocket event: play urgent audio/visual cue, show approximate zone, distance, ETA, and severity.
   - On Accept: handle `200 OK` (reveal exact incident coordinates, bystander phone, optional details, and signed media URLs) AND handle **`409 Conflict`** gracefully ("Incident already claimed by another unit") + auto-dismiss on `incident.claimed` WS event.
5. **Incident Progression Controls (`POST /api/v1/incidents/:id/status`):**
   - Step-by-step action buttons: `EN_ROUTE` → `ARRIVED_ON_SCENE` → `TRANSPORTING` (ambulance) → `RESOLVED` (with `FALSE_ALARM` / `CANCELLED` options where permitted).

### C. Operations / Grid Readiness Dashboard (`ADMIN` role)
1. **Grid Coverage Map (`GET /api/v1/grids/coverage` + WS `grid.understaffed`):**
   - Render H3 hexagon boundaries (`boundaryGeoJson`) color-coded by readiness:
     - Green: `>= 2` `AVAILABLE` ambulances
     - Red/Amber alert: `< 2` `AVAILABLE` ambulances (`isUnderstaffed: true`)
   - Display `statusBreakdown` per grid so ops can see how many units are `ON_BREAK`, `MAINTENANCE`, `EN_ROUTE_TO_SCENE`, `TRANSPORTING`, etc.

---

## 4. API & WebSocket Contract Reference

**REST Endpoints (`/api/v1`):**
- `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`
- `POST /incidents`, `PATCH /incidents/:id`, `GET /incidents/:id`
- `POST /incidents/:id/media/presign`, `POST /incidents/:id/media/confirm`
- `POST /incidents/:id/accept`, `POST /incidents/:id/status`
- `PUT /responders/me/location`, `PUT /responders/me/status`
- `GET /grids/coverage`

**WebSocket Events (`/ws`):**
- **Authentication (Subprotocol — do NOT use `?token=` query string):**
  ```ts
  const ws = new WebSocket(`${WS_BASE_URL}/ws`, ['bearer', accessOrBystanderToken]);
  ```
  (`?token=` is rejected with close code `4001` to prevent JWTs from leaking in access logs.)
- **Responder Verification Note:** Newly registered `AMBULANCE`/`PROFESSIONAL` users start with `verificationStatus: 'PENDING'` (receiving `403` on location updates and accept until approved via `PATCH /api/v1/admin/responders/:id/verification`, or use the pre-seeded demo accounts from `scripts/seed.ts`). Public `ADMIN` self-registration is blocked (`403`).
- Send: `subscribe.incident`, `subscribe.responder`, `subscribe.ops`, `responder.heartbeat`
- Receive: `incident.alert`, `incident.claimed`, `incident.updated`, `responder.location`, `grid.understaffed`

---

## 5. Quality Bar & Testing Requirements

- **No decorative or non-functional buttons.** Every button must trigger real state/API behavior or be omitted.
- **All states covered:** Loading, empty, success, error, offline/retry queue, and `409 Conflict` race states.
- **Accessibility:** Keyboard navigable, ARIA labels, high contrast for outdoor/sunlight emergency use.
- **Tests Required:**
  - Component & state unit tests (Vitest + React Testing Library).
  - End-to-End tests (Playwright) covering:
    1. Instant SOS creation without login + delayed/offline video upload retry.
    2. Ambulance alert → Accept → `409 Conflict` on second ambulance.
    3. Live status progression (`DISPATCHED` → `RESOLVED`) + Ops grid `< 2` warning display.
- **Deliverables:** Complete source, `.env.example`, `README.md` with setup/test/build instructions, and clean git history (no AI mentions in commits).

---

## 6. Sequence of Work (Start Immediately)

1. **Immediate Start (Parallel):** Initialize `road-safety-web` (Vite + React + TS + Tailwind), build UI flows against a local MSW/mock server using the contracts above and `@samplewave-51bit/dispatch-core` types.
2. **Integration Checkpoint 1:** Connect Bystander SOS + Responder Accept + WebSockets to Member 2's `road-safety-api`.
3. **Integration Checkpoint 2:** Connect pre-signed media upload + Ops Grid Map + run full Playwright E2E and low-network (3G/offline) tests.
