import type { FastifyBaseLogger } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import {
  AcceptIncidentResponseSchema,
  type AcceptIncidentResponse,
  type AssignmentRole,
  type IncidentStatus,
  type OptionalIncidentDetails,
} from '@samplewave-51bit/dispatch-core';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { insertAuditLog } from '../audit/auditRepo.js';

const MAX_PRO_RESPONDERS = 2;

export interface AcceptIncidentParams {
  pool: Pool;
  incidentId: string;
  responderId: string;
  responderRole: 'AMBULANCE' | 'PROFESSIONAL';
  ipAddress: string;
  logger?: FastifyBaseLogger;
  onConflictMetric?: () => void;
  onClaimedBroadcast: (incidentId: string, claimedByRole: AssignmentRole) => void;
  onGridReadinessCheck: () => Promise<void>;
}

export async function acceptIncidentAtomic(
  params: AcceptIncidentParams,
): Promise<AcceptIncidentResponse> {
  const { pool, incidentId, responderId, responderRole, ipAddress } = params;
  const client: PoolClient = await pool.connect();

  let responsePayload: AcceptIncidentResponse;
  let assignmentRole: AssignmentRole;

  try {
    await client.query('BEGIN');

    // 1. Lock responder profile to verify VERIFIED + AVAILABLE
    const responderRes = await client.query<{
      verification_status: string;
      operational_status: string;
    }>(
      `SELECT verification_status, operational_status
       FROM responder_profiles
       WHERE user_id = $1
       FOR UPDATE`,
      [responderId],
    );

    if ((responderRes.rowCount ?? 0) === 0) {
      throw new ConflictError('Responder profile missing', 'CONFLICT_ALREADY_CLAIMED');
    }

    const responder = responderRes.rows[0];
    if (responder.verification_status !== 'VERIFIED') {
      throw new ForbiddenError('Responder must be VERIFIED to accept incidents');
    }
    if (responder.operational_status !== 'AVAILABLE') {
      throw new ConflictError(
        'Responder is not currently AVAILABLE',
        'CONFLICT_ALREADY_CLAIMED',
      );
    }

    // 2. Lock incident row to serialize competing accepts
    const incidentRes = await client.query<{
      id: string;
      status: IncidentStatus;
      version: number;
      assigned_ambulance_id: string | null;
      bystander_phone_temp: string | null;
      optional_details: OptionalIncidentDetails | null;
      lat: number;
      lng: number;
    }>(
      `SELECT
         id,
         status,
         version,
         assigned_ambulance_id,
         bystander_phone_temp,
         optional_details,
         ST_Y(location::geometry) AS lat,
         ST_X(location::geometry) AS lng
       FROM incidents
       WHERE id = $1
       FOR UPDATE`,
      [incidentId],
    );

    if ((incidentRes.rowCount ?? 0) === 0) {
      throw new NotFoundError('Incident not found');
    }

    const incident = incidentRes.rows[0];
    let updatedIncidentStatus: IncidentStatus = incident.status;

    if (responderRole === 'AMBULANCE') {
      assignmentRole = 'PRIMARY_AMBULANCE';
      if (incident.status !== 'ALERTING' || incident.assigned_ambulance_id !== null) {
        throw new ConflictError(
          'Incident has already been claimed by another ambulance.',
          'CONFLICT_ALREADY_CLAIMED',
        );
      }

      // Protected by uniq_active_primary_ambulance partial unique index
      await client.query(
        `INSERT INTO incident_assignments (incident_id, responder_id, assignment_role, status)
         VALUES ($1, $2, 'PRIMARY_AMBULANCE', 'ACTIVE')`,
        [incidentId, responderId],
      );

      const upd = await client.query<{ status: IncidentStatus }>(
        `UPDATE incidents
         SET status = 'DISPATCHED',
             assigned_ambulance_id = $2,
             dispatched_at = NOW(),
             version = version + 1
         WHERE id = $1 AND version = $3
         RETURNING status`,
        [incidentId, responderId, incident.version],
      );

      if ((upd.rowCount ?? 0) === 0) {
        throw new ConflictError(
          'Concurrent state modification.',
          'CONFLICT_ALREADY_CLAIMED',
        );
      }
      updatedIncidentStatus = upd.rows[0].status;
    } else {
      assignmentRole = 'FIRST_RESPONDER_PRO';
      if (['RESOLVED', 'CANCELLED', 'FALSE_ALARM'].includes(incident.status)) {
        throw new ConflictError('Cannot accept a closed incident.', 'INVALID_STATE_TRANSITION');
      }

      const countRes = await client.query<{ active_pros: number }>(
        `SELECT COUNT(*)::int AS active_pros
         FROM incident_assignments
         WHERE incident_id = $1
           AND assignment_role = 'FIRST_RESPONDER_PRO'
           AND status = 'ACTIVE'`,
        [incidentId],
      );

      if (countRes.rows[0].active_pros >= MAX_PRO_RESPONDERS) {
        throw new ConflictError(
          'Maximum professional responders already assigned.',
          'CONFLICT_ALREADY_CLAIMED',
        );
      }

      await client.query(
        `INSERT INTO incident_assignments (incident_id, responder_id, assignment_role, status)
         VALUES ($1, $2, 'FIRST_RESPONDER_PRO', 'ACTIVE')`,
        [incidentId, responderId],
      );
    }

    // 3. Mark responder DISPATCHED
    await client.query(
      `UPDATE responder_profiles
       SET operational_status = 'DISPATCHED'
       WHERE user_id = $1`,
      [responderId],
    );

    // 4. Write audit log inside the same transaction
    await insertAuditLog(client, {
      actorId: responderId,
      actorRole: responderRole,
      action: 'INCIDENT_ACCEPTED',
      targetType: 'INCIDENT',
      targetId: incidentId,
      metadata: { assignmentRole },
      ipAddress,
    });

    await client.query('COMMIT');

    responsePayload = AcceptIncidentResponseSchema.parse({
      incidentId: incident.id,
      assignmentRole,
      incidentStatus: updatedIncidentStatus,
      responderStatus: 'DISPATCHED',
      incidentLocation: {
        latitude: Number(incident.lat),
        longitude: Number(incident.lng),
      },
      bystanderPhone: incident.bystander_phone_temp ?? null,
      optionalDetails: incident.optional_details ?? null,
    });
  } catch (err: any) {
    await client.query('ROLLBACK');
    if (err?.code === '23505') {
      params.onConflictMetric?.();
      throw new ConflictError(
        'Incident was already claimed by another unit.',
        'CONFLICT_ALREADY_CLAIMED',
      );
    }
    if (err instanceof ConflictError) {
      params.onConflictMetric?.();
    }
    throw err;
  } finally {
    client.release();
  }

  // 5. Post-commit side effects (isolated so transient failures don't fail committed 200)
  params.onClaimedBroadcast(incidentId, assignmentRole);
  if (responderRole === 'AMBULANCE') {
    try {
      await params.onGridReadinessCheck();
    } catch (err) {
      params.logger?.error({ err, incidentId }, 'Post-accept grid readiness check failed');
    }
  }

  return responsePayload;
}
