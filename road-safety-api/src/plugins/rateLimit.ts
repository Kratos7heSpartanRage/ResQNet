import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';
import { Redis } from 'ioredis';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export const rateLimitPlugin = fp(
  async (
    app: FastifyInstance,
    opts: { env: AppEnv; enableLiveInfraInTest?: boolean; maxOverride?: number },
  ) => {
    const isTest = opts.env.NODE_ENV === 'test';
    const useRedis = Boolean(opts.env.REDIS_URL && (!isTest || opts.enableLiveInfraInTest));
    let redisClient: Redis | undefined;

    if (useRedis && opts.env.REDIS_URL) {
      redisClient = new Redis(opts.env.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
      });
      redisClient.on('error', (err) => {
        app.log.error({ err }, 'Redis rate-limit client error');
      });
      await redisClient.connect();
    }

    await app.register(rateLimit, {
      global: true,
      max: opts.maxOverride ?? opts.env.RATE_LIMIT_GLOBAL_MAX ?? (isTest ? 10000 : 120),
      timeWindow: '1 minute',
      redis: redisClient,
      skipOnError: true,
      allowList: (req) => {
        const path = req.url.split('?')[0];
        return path === '/health' || path === '/ready';
      },
      errorResponseBuilder: (_req, context) =>
        new AppError(
          429,
          'RATE_LIMITED',
          `Rate limit exceeded. Retry in ${Math.ceil(context.ttl / 1000)}s.`,
        ),
    });

    if (redisClient) {
      app.addHook('onClose', async () => {
        await redisClient?.quit().catch(() => undefined);
      });
    }
  },
);
