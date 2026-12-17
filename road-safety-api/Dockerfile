# syntax=docker/dockerfile:1.7
# Build from monorepo root:
#   docker build -f road-safety-api/Dockerfile -t road-safety-api .
FROM node:22-alpine AS builder
WORKDIR /workspace

# 1. Build shared dispatch-core package
COPY road-safety-dispatch-core/package.json road-safety-dispatch-core/package-lock.json road-safety-dispatch-core/tsconfig.json ./road-safety-dispatch-core/
COPY road-safety-dispatch-core/src ./road-safety-dispatch-core/src
RUN cd road-safety-dispatch-core && npm ci && npm run build

# 2. Install & build road-safety-api
COPY road-safety-api/.npmrc road-safety-api/package.json road-safety-api/package-lock.json road-safety-api/tsconfig.json ./road-safety-api/
RUN --mount=type=secret,id=node_auth_token \
    cd road-safety-api && \
    NODE_AUTH_TOKEN=$(cat /run/secrets/node_auth_token 2>/dev/null || true) npm ci

COPY road-safety-api/src ./road-safety-api/src
COPY road-safety-api/migrations ./road-safety-api/migrations
COPY road-safety-api/scripts ./road-safety-api/scripts
RUN cd road-safety-api && npm run build && npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S appgroup && adduser -S appuser -G appgroup

COPY --from=builder --chown=appuser:appgroup /workspace/road-safety-dispatch-core/package.json /workspace/road-safety-dispatch-core/package.json
COPY --from=builder --chown=appuser:appgroup /workspace/road-safety-dispatch-core/dist /workspace/road-safety-dispatch-core/dist
COPY --from=builder --chown=appuser:appgroup /workspace/road-safety-dispatch-core/node_modules /workspace/road-safety-dispatch-core/node_modules

WORKDIR /workspace/road-safety-api
COPY --from=builder --chown=appuser:appgroup /workspace/road-safety-api/package.json ./
COPY --from=builder --chown=appuser:appgroup /workspace/road-safety-api/node_modules ./node_modules
COPY --from=builder --chown=appuser:appgroup /workspace/road-safety-api/dist ./dist
COPY --from=builder --chown=appuser:appgroup /workspace/road-safety-api/migrations ./migrations

USER appuser
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "dist/server.js"]
