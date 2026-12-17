import crypto from 'node:crypto';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { loadEnv, type AppEnv } from './config/env.js';
import { createPool } from './db/pool.js';
import { registerAdminRoutes } from './modules/admin/adminRoutes.js';
import { registerAuthRoutes } from './modules/auth/authRoutes.js';
import { registerGridRoutes } from './modules/grids/gridRoutes.js';
import { EscalationScheduler } from './modules/incidents/escalationScheduler.js';
import { registerIncidentRoutes } from './modules/incidents/incidentRoutes.js';
import { registerMediaRoutes } from './modules/media/mediaRoutes.js';
import { MediaService } from './modules/media/mediaService.js';
import { registerResponderRoutes } from './modules/responders/responderRoutes.js';
import { authPlugin } from './plugins/auth.js';
import { metricsPlugin } from './plugins/metrics.js';
import { rateLimitPlugin } from './plugins/rateLimit.js';
import { swaggerPlugin } from './plugins/swagger.js';
import { websocketPlugin } from './plugins/websocket.js';
import { AppError } from './utils/errors.js';

declare module 'fastify' {
  interface FastifyInstance {
    pool: Pool;
    env: AppEnv;
  }
}

export interface BuildAppOptions {
  envOverrides?: Partial<Record<keyof AppEnv, string>>;
  enableLiveInfraInTest?: boolean;
  escalationDelaysMs?: number[];
  rateLimitMaxOverride?: number;
}

export async function buildApp(
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const env = loadEnv(options.envOverrides);
  const useLiveInfra = env.NODE_ENV !== 'test' || Boolean(options.enableLiveInfraInTest);
  const connectionString =
    env.NODE_ENV === 'test' && env.TEST_DATABASE_URL
      ? env.TEST_DATABASE_URL
      : env.DATABASE_URL;

  const app = Fastify({
    trustProxy: true,
    keepAliveTimeout: env.HTTP_KEEP_ALIVE_TIMEOUT_MS,
    genReqId: (req) => {
      const header = req.headers['x-request-id'];
      if (typeof header === 'string' && header.trim().length > 0) {
        return header.trim();
      }
      return crypto.randomUUID();
    },
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            level: env.NODE_ENV === 'production' ? 'info' : 'debug',
            redact: ['req.headers.authorization'],
          },
  });

  const pool = createPool(connectionString, env, app.log);
  const mediaService = new MediaService(env);
  const escalationScheduler = new EscalationScheduler(
    useLiveInfra ? env.REDIS_URL : undefined,
    app.log,
    {
      concurrency: env.BULLMQ_WORKER_CONCURRENCY,
      rateLimitMax: env.BULLMQ_RATE_LIMIT_MAX,
      rateLimitDurationMs: env.BULLMQ_RATE_LIMIT_DURATION_MS,
    },
  );

  app.decorate('pool', pool);
  app.decorate('env', env);

  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
  });

  await app.register(metricsPlugin, { env });
  await app.register(rateLimitPlugin, {
    env,
    enableLiveInfraInTest: options.enableLiveInfraInTest,
    maxOverride: options.rateLimitMaxOverride,
  });
  await app.register(swaggerPlugin, { env });
  await app.register(authPlugin, { env });
  await app.register(websocketPlugin, { pool, env });

  app.setErrorHandler((err: any, request, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      });
    }

    if (err?.statusCode === 429) {
      return reply.code(429).send({
        code: 'RATE_LIMITED',
        message: err.message || 'Rate limit exceeded',
      });
    }

    if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(err.statusCode).send({
        code: 'VALIDATION_ERROR',
        message: err.message || 'Bad request',
      });
    }

    request.log.error({ err }, 'Unhandled server error');
    return reply.code(500).send({
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    });
  });

  // Liveness & deep readiness probes
  app.get('/health', async () => {
    return { status: 'ok', service: 'road-safety-api' };
  });

  app.get('/ready', async (_request, reply) => {
    const checks: Record<string, string> = {
      database: 'unknown',
      redis: env.REDIS_URL && useLiveInfra ? 'unknown' : 'skipped',
      storage: useLiveInfra ? 'unknown' : 'skipped',
    };

    try {
      await pool.query('SELECT 1');
      checks.database = 'connected';
    } catch {
      checks.database = 'disconnected';
      return reply.code(503).send({ status: 'not_ready', checks });
    }

    if (env.REDIS_URL && useLiveInfra) {
      const redis = new Redis(env.REDIS_URL, {
        lazyConnect: true,
        connectTimeout: 2000,
        maxRetriesPerRequest: 1,
      });
      try {
        await redis.connect();
        await redis.ping();
        checks.redis = 'connected';
      } catch {
        checks.redis = 'disconnected';
        return reply.code(503).send({ status: 'not_ready', checks });
      } finally {
        await redis.quit().catch(() => undefined);
      }
    }

    if (useLiveInfra) {
      try {
        await mediaService.checkBucketHealth();
        checks.storage = 'connected';
      } catch {
        checks.storage = 'disconnected';
        return reply.code(503).send({ status: 'not_ready', checks });
      }
    }

    return reply.code(200).send({ status: 'ready', checks });
  });

  // Domain routes
  registerAuthRoutes(app, pool, { rateLimitMaxOverride: options.rateLimitMaxOverride });
  registerIncidentRoutes(app, pool, mediaService, escalationScheduler, {
    escalationDelaysMs: options.escalationDelaysMs,
  });
  registerMediaRoutes(app, pool, mediaService);
  registerResponderRoutes(app, pool);
  registerGridRoutes(app, pool);
  registerAdminRoutes(app, pool);

  app.addHook('onClose', async () => {
    await escalationScheduler.close();
    await pool.end();
  });

  return app;
}
