import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  getGridId,
  transitionResponderStatusManual,
  UpdateResponderLocationRequestSchema,
  UpdateResponderStatusRequestSchema,
  type OperationalStatus,
} from '@samplewave-51bit/dispatch-core';
import { requireRoles } from '../../plugins/rbac.js';
import {
  InvalidStateTransitionError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { insertAuditLog } from '../audit/auditRepo.js';
import { runGridReadinessCheck } from '../grids/gridService.js';

export function registerResponderRoutes(app: FastifyInstance, pool: Pool): void {
  app.put(
    '/api/v1/responders/me/location',
    {
      preHandler: [app.authenticateUser, requireRoles(['AMBULANCE', 'PROFESSIONAL'])],
    },
    async (request, reply) => {
      const parsed = UpdateResponderLocationRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid location payload', {
          issues: parsed.error.issues,
        });
      }

      if (request.authContext?.kind !== 'USER') {
        throw new ValidationError('User authentication required');
      }

      const userId = request.authContext.userId;
      const { location } = parsed.data;
      const gridId = getGridId(location);

      const upd = await pool.query<{
        operational_status: OperationalStatus;
        last_seen_at: Date;
      }>(
        `UPDATE responder_profiles
         SET current_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
             current_grid_id = $4,
             last_seen_at = NOW()
         WHERE user_id = $1
         RETURNING operational_status, last_seen_at`,
        [userId, location.longitude, location.latitude, gridId],
      );

      if ((upd.rowCount ?? 0) === 0) {
        throw new NotFoundError('Responder profile not found');
      }

      const activeAssignments = await pool.query<{ incident_id: string }>(
        `SELECT incident_id
         FROM incident_assignments
         WHERE responder_id = $1 AND status = 'ACTIVE'`,
        [userId],
      );

      const updatedAt = upd.rows[0].last_seen_at.toISOString();
      for (const row of activeAssignments.rows) {
        app.wsGateway.emitToIncident(row.incident_id, {
          type: 'responder.location',
          incidentId: row.incident_id,
          responderId: userId,
          operationalStatus: upd.rows[0].operational_status,
          location,
          updatedAt,
        });
      }

      return reply.code(200).send({
        userId,
        currentGridId: gridId,
        operationalStatus: upd.rows[0].operational_status,
        lastSeenAt: updatedAt,
      });
    },
  );

  app.put(
    '/api/v1/responders/me/status',
    {
      preHandler: [app.authenticateUser, requireRoles(['AMBULANCE', 'PROFESSIONAL'])],
    },
    async (request, reply) => {
      const parsed = UpdateResponderStatusRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid status payload', {
          issues: parsed.error.issues,
        });
      }

      if (request.authContext?.kind !== 'USER') {
        throw new ValidationError('User authentication required');
      }

      const userId = request.authContext.userId;
      const targetStatus = parsed.data.operationalStatus;

      const profileRes = await pool.query<{
        operational_status: OperationalStatus;
        has_active_assignment: boolean;
      }>(
        `SELECT
           rp.operational_status,
           EXISTS (
             SELECT 1 FROM incident_assignments ia
             WHERE ia.responder_id = rp.user_id AND ia.status = 'ACTIVE'
           ) AS has_active_assignment
         FROM responder_profiles rp
         WHERE rp.user_id = $1`,
        [userId],
      );

      if ((profileRes.rowCount ?? 0) === 0) {
        throw new NotFoundError('Responder profile not found');
      }

      const { operational_status: currentStatus, has_active_assignment: hasActive } =
        profileRes.rows[0];

      const transition = transitionResponderStatusManual(
        currentStatus,
        targetStatus,
        hasActive,
      );

      if (!transition.ok || !transition.nextStatus) {
        throw new InvalidStateTransitionError(
          transition.error ?? 'Invalid manual status transition',
        );
      }

      await pool.query(
        `UPDATE responder_profiles
         SET operational_status = $2,
             last_seen_at = NOW()
         WHERE user_id = $1`,
        [userId, transition.nextStatus],
      );

      await insertAuditLog(pool, {
        actorId: userId,
        actorRole: request.authContext.role,
        action: 'RESPONDER_STATUS_CHANGED',
        targetType: 'RESPONDER',
        targetId: userId,
        metadata: { from: currentStatus, to: transition.nextStatus },
        ipAddress: request.ip,
      });

      await runGridReadinessCheck(pool, app.wsGateway.emitToOps);

      return reply.code(200).send({
        userId,
        operationalStatus: transition.nextStatus,
      });
    },
  );
}
