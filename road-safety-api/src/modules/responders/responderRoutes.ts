import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  getGridId,
  ResponderSummarySchema,
  transitionResponderStatusManual,
  UpdateResponderLocationRequestSchema,
  UpdateResponderStatusRequestSchema,
  type OperationalStatus,
  type ResponderType,
  type VerificationStatus,
} from '@samplewave-51bit/dispatch-core';
import { withTransaction } from '../../db/pool.js';
import { requireRoles } from '../../plugins/rbac.js';
import {
  ForbiddenError,
  InvalidStateTransitionError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { insertAuditLog } from '../audit/auditRepo.js';
import { runGridReadinessCheck } from '../grids/gridService.js';

export function registerResponderRoutes(app: FastifyInstance, pool: Pool): void {
  app.get(
    '/api/v1/responders/me',
    {
      preHandler: [app.authenticateUser, requireRoles(['AMBULANCE', 'PROFESSIONAL'])],
    },
    async (request, reply) => {
      if (request.authContext?.kind !== 'USER') {
        throw new ForbiddenError('User authentication required');
      }
      const userId = request.authContext.userId;

      const res = await pool.query<{
        user_id: string;
        name: string;
        responder_type: ResponderType;
        vehicle_number: string | null;
        verification_status: VerificationStatus;
        operational_status: OperationalStatus;
        current_grid_id: string | null;
        last_seen_at: Date | null;
        lat: number | null;
        lng: number | null;
      }>(
        `SELECT
           rp.user_id, u.name, rp.responder_type, rp.vehicle_number,
           rp.verification_status, rp.operational_status, rp.current_grid_id,
           rp.last_seen_at,
           ST_Y(rp.current_location::geometry) AS lat,
           ST_X(rp.current_location::geometry) AS lng
         FROM responder_profiles rp
         JOIN users u ON u.id = rp.user_id
         WHERE rp.user_id = $1`,
        [userId],
      );

      if ((res.rowCount ?? 0) === 0) {
        throw new NotFoundError('Responder profile not found');
      }

      const row = res.rows[0];
      const summary = ResponderSummarySchema.parse({
        userId: row.user_id,
        name: row.name,
        responderType: row.responder_type,
        vehicleNumber: row.vehicle_number,
        verificationStatus: row.verification_status,
        operationalStatus: row.operational_status,
        currentLocation:
          row.lat !== null && row.lng !== null
            ? { latitude: Number(row.lat), longitude: Number(row.lng) }
            : null,
        currentGridId: row.current_grid_id,
        lastSeenAt: (row.last_seen_at ?? new Date(0)).toISOString(),
      });

      return reply.code(200).send(summary);
    },
  );

  app.get(
    '/api/v1/responders/me/assignments',
    {
      preHandler: [app.authenticateUser, requireRoles(['AMBULANCE', 'PROFESSIONAL'])],
    },
    async (request, reply) => {
      if (request.authContext?.kind !== 'USER') {
        throw new ForbiddenError('User authentication required');
      }
      const userId = request.authContext.userId;

      const res = await pool.query<{
        assignment_id: string;
        incident_id: string;
        assignment_role: string;
        assignment_status: string;
        accepted_at: Date;
        incident_status: string;
        severity_estimate: string | null;
        grid_id: string;
        lat: number;
        lng: number;
      }>(
        `SELECT
           ia.id AS assignment_id,
           ia.incident_id,
           ia.assignment_role,
           ia.status AS assignment_status,
           ia.accepted_at,
           i.status AS incident_status,
           i.severity_estimate,
           i.grid_id,
           ST_Y(i.location::geometry) AS lat,
           ST_X(i.location::geometry) AS lng
         FROM incident_assignments ia
         JOIN incidents i ON i.id = ia.incident_id
         WHERE ia.responder_id = $1
         ORDER BY ia.accepted_at DESC
         LIMIT 50`,
        [userId],
      );

      return reply.code(200).send({
        items: res.rows.map((r) => ({
          assignmentId: r.assignment_id,
          incidentId: r.incident_id,
          assignmentRole: r.assignment_role,
          assignmentStatus: r.assignment_status,
          acceptedAt: r.accepted_at.toISOString(),
          incidentStatus: r.incident_status,
          severityEstimate: r.severity_estimate ?? 'UNKNOWN',
          gridId: r.grid_id,
          location: { latitude: Number(r.lat), longitude: Number(r.lng) },
        })),
      });
    },
  );

  app.put(
    '/api/v1/responders/me/location',
    {
      preHandler: [app.authenticateUser, requireRoles(['AMBULANCE', 'PROFESSIONAL'])],
      config: {
        rateLimit: {
          max:
            app.env.RATE_LIMIT_GLOBAL_MAX ??
            (process.env.NODE_ENV === 'test' ? 10000 : 60),
          timeWindow: '1 minute',
        },
      },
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

      const res = await pool.query<{
        verification_status: VerificationStatus | null;
        operational_status: OperationalStatus | null;
        last_seen_at: Date | null;
        active_incident_ids: string[];
      }>(
        `WITH prof AS (
           SELECT verification_status
           FROM responder_profiles
           WHERE user_id = $1
         ),
         upd AS (
           UPDATE responder_profiles
           SET current_location = ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
               current_grid_id = $4,
               last_seen_at = NOW()
           WHERE user_id = $1 AND verification_status = 'VERIFIED'
           RETURNING operational_status, last_seen_at
         )
         SELECT
           (SELECT verification_status FROM prof) AS verification_status,
           (SELECT operational_status FROM upd) AS operational_status,
           (SELECT last_seen_at FROM upd) AS last_seen_at,
           COALESCE(
             (SELECT ARRAY_AGG(incident_id) FROM incident_assignments WHERE responder_id = $1 AND status = 'ACTIVE'),
             '{}'::uuid[]
           ) AS active_incident_ids`,
        [userId, location.longitude, location.latitude, gridId],
      );

      const row = res.rows[0];
      if (!row || row.verification_status === null) {
        throw new NotFoundError('Responder profile not found');
      }
      if (row.verification_status !== 'VERIFIED' || !row.operational_status || !row.last_seen_at) {
        throw new ForbiddenError('Responder must be VERIFIED to broadcast location');
      }

      const updatedAt = row.last_seen_at.toISOString();
      for (const incidentId of row.active_incident_ids) {
        app.wsGateway.emitToIncident(incidentId, {
          type: 'responder.location',
          incidentId,
          responderId: userId,
          operationalStatus: row.operational_status,
          location,
          updatedAt,
        });
      }

      return reply.code(200).send({
        userId,
        currentGridId: gridId,
        operationalStatus: row.operational_status,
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

      const nextStatus = await withTransaction(pool, async (client) => {
        const profileRes = await client.query<{
          operational_status: OperationalStatus;
          verification_status: VerificationStatus;
        }>(
          `SELECT operational_status, verification_status
           FROM responder_profiles
           WHERE user_id = $1
           FOR UPDATE`,
          [userId],
        );

        if ((profileRes.rowCount ?? 0) === 0) {
          throw new NotFoundError('Responder profile not found');
        }

        const profile = profileRes.rows[0];
        if (profile.verification_status === 'SUSPENDED') {
          throw new ForbiddenError('Suspended responders cannot change status');
        }

        const assignRes = await client.query(
          `SELECT 1 FROM incident_assignments
           WHERE responder_id = $1 AND status = 'ACTIVE'
           LIMIT 1`,
          [userId],
        );
        const hasActive = (assignRes.rowCount ?? 0) > 0;

        const transition = transitionResponderStatusManual(
          profile.operational_status,
          targetStatus,
          hasActive,
        );

        if (!transition.ok || !transition.nextStatus) {
          throw new InvalidStateTransitionError(
            transition.error ?? 'Invalid manual status transition',
          );
        }

        await client.query(
          `UPDATE responder_profiles
           SET operational_status = $2,
               last_seen_at = NOW()
           WHERE user_id = $1`,
          [userId, transition.nextStatus],
        );

        await insertAuditLog(client, {
          actorId: userId,
          actorRole: request.authContext!.role,
          action: 'RESPONDER_STATUS_CHANGED',
          targetType: 'RESPONDER',
          targetId: userId,
          metadata: { from: profile.operational_status, to: transition.nextStatus },
          ipAddress: request.ip,
        });

        return transition.nextStatus;
      });

      try {
        await runGridReadinessCheck(pool, app.wsGateway.emitToOps, (count) =>
          app.metrics.gridUnderstaffedGauge.set(count),
        );
      } catch (err) {
        request.log.error({ err, userId }, 'Post-status grid readiness check failed');
      }

      return reply.code(200).send({
        userId,
        operationalStatus: nextStatus,
      });
    },
  );
}
