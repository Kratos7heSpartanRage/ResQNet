import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';

export const rateLimitPlugin = fp(async (app: FastifyInstance, opts: { env: AppEnv }) => {
  const isTest = opts.env.NODE_ENV === 'test';

  await app.register(rateLimit, {
    global: false,
    max: isTest ? 10000 : 120,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, context) => ({
      code: 'RATE_LIMITED',
      message: `Rate limit exceeded. Retry in ${Math.ceil(context.ttl / 1000)}s.`,
    }),
  });
});
