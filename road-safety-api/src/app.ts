import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { loadEnv, type AppEnv } from './config/env.js';
import { createPool } from './db/pool.js';
import { registerAuthRoutes } from './modules/auth/authRoutes.js';
import { registerGridRoutes } from './modules/grids/gridRoutes.js';
import { EscalationScheduler } from './modules/incidents/escalationScheduler.js';
import { registerIncidentRoutes } from './modules/incidents/incidentRoutes.js';
import { registerMediaRoutes } from './modules/media/mediaRoutes.js';
import { MediaService } from './modules/media/mediaService.js';
import { registerResponderRoutes } from './modules/responders/responderRoutes.js';
import { authPlugin } from './plugins/auth.js';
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
}

export async function buildApp(
  options: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const env = loadEnv(options.envOverrides);
  const connectionString =
    env.NODE_ENV === 'test' && env.TEST_DATABASE_URL
      ? env.TEST_DATABASE_URL
      : env.DATABASE_URL;

  const pool = createPool(connectionString);
  const mediaService = new MediaService(env);
  const escalationScheduler = new EscalationScheduler();

  const app = Fastify({
    logger:
      env.NODE_ENV === 'test'
        ? false
        : {
            level: env.NODE_ENV === 'production' ? 'info' : 'debug',
            redact: ['req.headers.authorization'],
          },
  });

  app.decorate('pool', pool);
  app.decorate('env', env);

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

  await app.register(rateLimitPlugin, { env });
  await app.register(swaggerPlugin);
  await app.register(authPlugin, { env });
  await app.register(websocketPlugin, { pool });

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

  // Liveness & readiness probes
  app.get('/health', async () => {
    return { status: 'ok', service: 'road-safety-api' };
  });

  app.get('/ready', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return reply.code(200).send({ status: 'ready', database: 'connected' });
    } catch {
      return reply.code(503).send({ status: 'not_ready', database: 'disconnected' });
    }
  });

  // Domain routes
  registerAuthRoutes(app, pool);
  registerIncidentRoutes(app, pool, mediaService, escalationScheduler);
  registerMediaRoutes(app, pool, mediaService);
  registerResponderRoutes(app, pool);
  registerGridRoutes(app, pool);

  app.addHook('onClose', async () => {
    escalationScheduler.clearAll();
    await pool.end();
  });

  return app;
}
