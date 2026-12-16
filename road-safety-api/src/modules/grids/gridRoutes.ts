import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { GridCoverageResponseSchema } from '@samplewave-51bit/dispatch-core';
import { requireRoles } from '../../plugins/rbac.js';
import { getGridReadinessReport } from './gridService.js';

export function registerGridRoutes(app: FastifyInstance, pool: Pool): void {
  app.get(
    '/api/v1/grids/coverage',
    {
      preHandler: [app.authenticateUser, requireRoles(['ADMIN'])],
    },
    async (_request, reply) => {
      const grids = await getGridReadinessReport(pool);
      const totalUnderstaffedGrids = grids.filter((g) => g.isUnderstaffed).length;

      const body = GridCoverageResponseSchema.parse({
        generatedAt: new Date().toISOString(),
        totalUnderstaffedGrids,
        grids,
      });

      return reply.code(200).send(body);
    },
  );
}
