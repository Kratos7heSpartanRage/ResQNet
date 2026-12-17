# ResQNet Frontend (`road-safety-web`)

Government-grade emergency road-safety dispatch PWA built with **React 19 + TypeScript + Vite + Tailwind CSS + React Router + TanStack Query + Zustand + Framer Motion + Leaflet + Recharts + Workbox PWA**, wired to `@samplewave-51bit/dispatch-core` and `road-safety-api`.

## Design & Accessibility (GIGW 3.0 / WCAG 2.1 AA)
- **CSS Variable Tokens** (`src/styles/tokens.css`): Government Navy (`#1E3A8A`), SOS Red (`#C62828`), Light theme default with Dark & High-Contrast themes, Noto Sans + Noto Sans Devanagari, `A- / A / A+` font scaling, skip-to-content link, and saffron/white/green hairline.
- **Bilingual i18n (`src/i18n/`):** Full English (`en`) and Hindi (`hi`) strings.
- **Shared UI Library (`src/components/ui/`):** `Button`, `Card`, `Input`, `Select`, `StatusPill`, `Stepper`, `Alert`, `Modal`, `Toast`, `Skeleton`, `EmptyState`, `ErrorBoundary`, `Header`, `Footer`, `Breadcrumb` — previewable at `/design-system`.

## Routes
- `/` — **Bystander SOS:** Zero-login `<2s` 1-tap emergency dispatch, GPS + map pin fallback, offline SOS queue, optional quick details, async resumable media upload, live responder tracker, and first-aid do/don't cards.
- `/responder` — **Responder & Volunteer Console:** `AMBULANCE` / `PROFESSIONAL` login & registration, `OperationalStatus` selector (locked during mission), 12s heartbeat, incoming alert sheet, atomic `409 Conflict` screen, Google Maps navigation link, and signed media viewer.
- `/ops` — **Control Room & Analytics:** H3 resolution-8 readiness map, severity/age incident queue, wave progress, real-time `grid.understaffed` alerts, Recharts speed/penalty analytics, CSV export, MILP rebalancing, and unit verification queue.
- `/design-system` — Shared component & token showcase.

## Commands & Environment
```bash
cp .env.example .env
# Set VITE_USE_MOCK_API=false to connect to live road-safety-api on port 3000
npm install
npm run typecheck
npm test
npm run build
npm run test:e2e
```

| Variable | Default | Description |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `/api/v1` | REST API base path (proxied to `http://localhost:3000` in dev) |
| `VITE_WS_URL` | `ws://localhost:3000/ws` | WebSocket gateway URL (`Sec-WebSocket-Protocol` bearer auth) |
| `VITE_USE_MOCK_API` | `true` | `true` enables MSW + `simStore` offline fallback; `false` uses live API |
| `VITE_MAP_TILE_URL` | OSM tiles | Map tile URL template |
