# road-safety-api

Modular Fastify + TypeScript backend for real-time road accident reporting, atomic responder dispatch, private media evidence, and H3 grid readiness monitoring.

## Architecture

- **Framework:** Fastify 5 + TypeScript (Node 20+)
- **Database:** PostgreSQL 16 + PostGIS 3.4
- **Object Storage:** S3-compatible (MinIO locally) with private buckets and short-lived pre-signed PUT/GET URLs
- **Real-time:** Fastify WebSockets (`GET /ws`) with room routing (`responder:{id}`, `incident:{id}`, `ops`)
- **Domain Contracts:** `@samplewave-51bit/dispatch-core@0.1.2`

## Prerequisites

- Node.js >= 20
- Docker & Docker Compose
- GitHub Packages read token (`NODE_AUTH_TOKEN`) if installing `@samplewave-51bit/dispatch-core` from GitHub Packages (or local workspace `../road-safety-dispatch-core`)

## Local Setup

1. Configure environment variables:
   ```bash
   cp .env.example .env
   ```

2. Start PostgreSQL/PostGIS, test PostgreSQL, MinIO, and Redis:
   ```bash
   docker compose up -d
   ```

3. Install dependencies:
   ```bash
   # If using GitHub Packages, export NODE_AUTH_TOKEN=<pat> first
   npm install
   ```

4. Run database migrations and seed Bengaluru H3 grid zones + default admin:
   ```bash
   npm run migrate
   npm run seed
   ```

5. Start the development server:
   ```bash
   npm run dev
   ```

## API Documentation & Health Probes

- **Swagger / OpenAPI 3.1 UI:** `GET /docs`
- **Liveness:** `GET /health`
- **Readiness (DB check):** `GET /ready`

## Running Tests

Integration tests run against the real `postgres-test` PostGIS container on port `5433`:

```bash
npm test
```

## Production Build & Docker

```bash
npm run typecheck
npm run build
docker build --build-arg NODE_AUTH_TOKEN=$NODE_AUTH_TOKEN -t road-safety-api .
```
