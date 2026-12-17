import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';
import { Redis } from 'ioredis';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';

export const rateLimitPlugin = fp(async (app: FastifyInstance, opts: { env: AppEnv }) => {
  const isTest = opts.env.NODE_ENV === 'test';
  let redisClient: Redis | undefined;

  if (opts.env.REDIS_URL && !isTest) {
    redisClient = new Redis(opts.env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
    });
    redisClient.on('error', (err) => {
      app.log.error({ err }, 'Redis rate-limit client error');
    });
  }

  await app.register(rateLimit, {
    global: true,
    max: isTest ? 10000 : 120,
    timeWindow: '1 minute',
    redis: redisClient,
    errorResponseBuilder: (_req, context) => ({
      code: 'RATE_LIMITED',
      message: `Rate limit exceeded. Retry in ${Math.ceil(context.ttl / 1000)}s.`,
    }),
  });

  if (redisClient) {
    app.addHook('onClose', async () => {
      await redisClient?.quit().catch(() => undefined);
    });
  }
});
