import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import type { AppEnv } from '../config/env.js';

export const swaggerPlugin = fp(async (app: FastifyInstance, opts: { env: AppEnv }) => {
  const enabled =
    opts.env.ENABLE_SWAGGER !== undefined
      ? opts.env.ENABLE_SWAGGER === 'true'
      : opts.env.NODE_ENV !== 'production';

  if (!enabled) {
    return;
  }

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'RoadSafety Emergency Dispatch API',
        version: '0.1.0',
        description:
          'Modular Fastify + PostGIS + WebSocket API for real-time road accident reporting and responder dispatch.',
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: false,
    },
  });
});
