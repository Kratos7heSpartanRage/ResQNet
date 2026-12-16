# ResQNet Frontend (`road-safety-web`)

Responsive PWA web application for **ResQNet** ("Emergency Care that Saves Crash Victims"), built with React, TypeScript, Vite, Tailwind CSS, Leaflet, Workbox PWA, and `@samplewave-51bit/dispatch-core`.

## Features
- **Bystander SOS (No Login Wall, <2s):** 1-tap SOS trigger with GPS + manual map-pin fallback, non-blocking quick-select triage chips (`PATCH /incidents/:id`), resumable presigned media upload with 3G drop retry, and live WebSocket responder tracker.
- **Responder & First-Aid Console:** Login/registration (`AMBULANCE` / `PROFESSIONAL`), manual operational status selector (locked while assigned), 12s live heartbeat, urgent alert modal with Web Audio chime, atomic incident acceptance (`409 Conflict` race handling + auto-dismiss on `incident.claimed`), and step-by-step progression (`EN_ROUTE` -> `ARRIVED_ON_SCENE` -> `TRANSPORTING` -> `RESOLVED`).
- **Operations & Grid Readiness Dashboard:** H3 resolution-8 hexagon coverage map enforcing minimum 2 `AVAILABLE` ambulances per cell, fleet status breakdown, and **Model Optimization** benchmarks + MILP fleet rebalancing recommendations.

## Setup & Commands
```bash
cp .env.example .env
npm install
npm run typecheck
npm test
npm run build
npm run test:e2e
```

## Connecting to `@samplewave-51bit/dispatch-core` via GitHub Packages
Local development uses `file:../road-safety-dispatch-core`. For standalone CI using GitHub Packages, copy `.npmrc.example` to `.npmrc` and set `NODE_AUTH_TOKEN`.
