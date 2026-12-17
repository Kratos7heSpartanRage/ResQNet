import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';
import type { AppEnv } from '../config/env.js';
import { UnauthorizedError } from '../utils/errors.js';

export interface AppMetrics {
  registry: Registry;
  httpRequestDurationSeconds: Histogram<'method' | 'route' | 'status_code'>;
  wsActiveConnections: Gauge;
  incidentAcceptConflictsTotal: Counter;
  gridUnderstaffedGauge: Gauge;
}

declare module 'fastify' {
  interface FastifyInstance {
    metrics: AppMetrics;
  }
  interface FastifyRequest {
    metricsStartNs?: bigint;
  }
}

export const metricsPlugin = fp(async (app: FastifyInstance, opts: { env: AppEnv }) => {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });

  const httpRequestDurationSeconds = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });

  const wsActiveConnections = new Gauge({
    name: 'ws_active_connections',
    help: 'Number of active WebSocket connections',
    registers: [registry],
  });

  const incidentAcceptConflictsTotal = new Counter({
    name: 'incident_accept_conflicts_total',
    help: 'Total number of 409 conflicts on incident accept',
    registers: [registry],
  });

  const gridUnderstaffedGauge = new Gauge({
    name: 'grid_understaffed_total',
    help: 'Current number of understaffed HIGH/MEDIUM grids',
    registers: [registry],
  });

  app.decorate('metrics', {
    registry,
    httpRequestDurationSeconds,
    wsActiveConnections,
    incidentAcceptConflictsTotal,
    gridUnderstaffedGauge,
  });

  app.addHook('onRequest', async (request) => {
    request.metricsStartNs = process.hrtime.bigint();
  });

  app.addHook('onResponse', async (request, reply) => {
    if (!request.metricsStartNs) return;
    const elapsedNs = Number(process.hrtime.bigint() - request.metricsStartNs);
    const route = request.routeOptions?.url ?? request.url.split('?')[0];
    httpRequestDurationSeconds.observe(
      {
        method: request.method,
        route,
        status_code: String(reply.statusCode),
      },
      elapsedNs / 1e9,
    );
  });

  app.get('/metrics', async (request, reply) => {
    if (opts.env.METRICS_TOKEN) {
      const auth = request.headers.authorization;
      const tokenHeader = request.headers['x-metrics-token'];
      const provided = auth?.startsWith('Bearer ')
        ? auth.slice(7).trim()
        : typeof tokenHeader === 'string'
          ? tokenHeader
          : '';
      if (provided !== opts.env.METRICS_TOKEN) {
        throw new UnauthorizedError('Invalid metrics token');
      }
    }

    const output = await registry.metrics();
    return reply.type(registry.contentType).send(output);
  });
});
