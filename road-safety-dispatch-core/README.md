# `@road-safety/dispatch-core`

Shared domain logic, Zod API/WebSocket contracts, H3 hexagonal grid readiness evaluator, responder allocation engine, and state machines for the **RoadSafety** emergency response platform.

## Responsibilities (Member 3)
- **Single source of truth for contracts** (`src/enums.ts`, `src/contracts.ts`): Request/response Zod schemas, WebSocket event schemas, structured error codes, and privacy masking helpers (`canViewSensitiveIncidentDetails`).
- **State machines** (`src/state-machine.ts`): Deterministic incident lifecycle (`REPORTED` -> `RESOLVED`), granular responder operational status tags (`AVAILABLE`, `DISPATCHED`, `EN_ROUTE_TO_SCENE`, `ON_SCENE`, `TRANSPORTING`, `RETURNING`, `ON_BREAK`, `MAINTENANCE`, `OFFLINE`), automatic incident-to-responder tag sync, and stale-heartbeat detection.
- **Geographical grid readiness** (`src/grid.ts`): H3 resolution-8 hexagonal grid helpers, k-ring neighbor lookup, and `evaluateGridReadiness` to enforce the minimum-2-available-ambulances-per-grid policy.
- **Allocation engine** (`src/allocation.ts`): Expanding-ring candidate selection (`Wave 0` adjacent rings -> `Wave 1` -> `Wave 2` fallback) with grid-depletion-aware scoring for ambulances and trained professionals.

## Commands
```bash
npm install
npm run typecheck
npm test
npm run build
```
