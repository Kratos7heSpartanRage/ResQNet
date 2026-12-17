import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  VerificationStatusSchema,
  type OperationalStatus,
  type ResponderType,
  type VerificationStatus,
} from '@samplewave-51bit/dispatch-core';
import { withTransaction } from '../../db/pool.js';
import { requireRoles } from '../../plugins/rbac.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { insertAuditLog } from '../audit/auditRepo.js';

const ListRespondersQuerySchema = z.object({
  verificationStatus: VerificationStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

const ResponderIdParamSchema = z.object({
  id: z.string().uuid(),
});

const UpdateVerificationBodySchema = z.object({
  verificationStatus: VerificationStatusSchema,
  reason: z.string().trim().max(300).optional(),
});

const ListAuditLogsQuerySchema = z.object({
  targetType: z.string().max(32).optional(),
  targetId: z.string().max(64).optional(),
  action: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export function registerAdminRoutes(app: FastifyInstance, pool: Pool): void {
  app.get(
    '/api/v1/admin/responders',
    {
      preHandler: [app.authenticateUser, requireRoles(['ADMIN'])],
    },
    async (request, reply) => {
      const queryParsed = ListRespondersQuerySchema.safeParse(request.query);
      if (!queryParsed.success) {
        throw new ValidationError('Invalid query parameters', {
          issues: queryParsed.error.issues,
        });
      }

      const { verificationStatus, limit, offset } = queryParsed.data;
      const res = await pool.query<{
        user_id: string;
        name: string;
        phone: string;
        responder_type: ResponderType;
        vehicle_number: string | null;
        license_or_cert_id: string;
        verification_status: VerificationStatus;
        operational_status: OperationalStatus;
        current_grid_id: string | null;
        last_seen_at: Date | null;
      }>(
        `SELECT
           rp.user_id, u.name, u.phone, rp.responder_type, rp.vehicle_number,
           rp.license_or_cert_id, rp.verification_status, rp.operational_status,
           rp.current_grid_id, rp.last_seen_at
         FROM responder_profiles rp
         JOIN users u ON u.id = rp.user_id
         WHERE ($1::text IS NULL OR rp.verification_status = $1)
         ORDER BY u.created_at DESC
         LIMIT $2 OFFSET $3`,
        [verificationStatus ?? null, limit, offset],
      );

      return reply.code(200).send({
        items: res.rows.map((r) => ({
          userId: r.user_id,
          name: r.name,
          phone: r.phone,
          responderType: r.responder_type,
          vehicleNumber: r.vehicle_number,
          licenseOrCertId: r.license_or_cert_id,
          verificationStatus: r.verification_status,
          operationalStatus: r.operational_status,
          currentGridId: r.current_grid_id,
          lastSeenAt: r.last_seen_at ? r.last_seen_at.toISOString() : null,
        })),
        limit,
        offset,
      });
    },
  );

  app.patch(
    '/api/v1/admin/responders/:id/verification',
    {
      preHandler: [app.authenticateUser, requireRoles(['ADMIN'])],
    },
    async (request, reply) => {
      const paramsParsed = ResponderIdParamSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        throw new ValidationError('Invalid responder ID');
      }
      const { id: responderId } = paramsParsed.data;

      const bodyParsed = UpdateVerificationBodySchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new ValidationError('Invalid verification status payload', {
          issues: bodyParsed.error.issues,
        });
      }

      if (request.authContext?.kind !== 'USER') {
        throw new ForbiddenError('Admin authentication required');
      }

      const { verificationStatus, reason } = bodyParsed.data;
      const adminId = request.authContext.userId;

      const updated = await withTransaction(pool, async (client) => {
        const rpRes = await client.query<{ verification_status: VerificationStatus }>(
          `SELECT verification_status FROM responder_profiles WHERE user_id = $1 FOR UPDATE`,
          [responderId],
        );
        if ((rpRes.rowCount ?? 0) === 0) {
          throw new NotFoundError('Responder profile not found');
        }

        const prevStatus = rpRes.rows[0].verification_status;
        await client.query(
          `UPDATE responder_profiles
           SET verification_status = $2::varchar,
               operational_status = CASE WHEN $2::varchar = 'SUSPENDED' THEN 'OFFLINE' ELSE operational_status END
           WHERE user_id = $1`,
          [responderId, verificationStatus],
        );

        await client.query(
          `UPDATE users SET is_verified = $2 WHERE id = $1`,
          [responderId, verificationStatus === 'VERIFIED'],
        );

        if (verificationStatus === 'SUSPENDED') {
          await client.query(
            `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, NOW()) WHERE user_id = $1`,
            [responderId],
          );
        }

        await insertAuditLog(client, {
          actorId: adminId,
          actorRole: 'ADMIN',
          action: 'RESPONDER_VERIFICATION_UPDATED',
          targetType: 'RESPONDER',
          targetId: responderId,
          metadata: { from: prevStatus, to: verificationStatus, reason: reason ?? null },
          ipAddress: request.ip,
        });

        return { userId: responderId, verificationStatus };
      });

      return reply.code(200).send(updated);
    },
  );

  app.get(
    '/api/v1/admin/audit-logs',
    {
      preHandler: [app.authenticateUser, requireRoles(['ADMIN'])],
    },
    async (request, reply) => {
      const queryParsed = ListAuditLogsQuerySchema.safeParse(request.query);
      if (!queryParsed.success) {
        throw new ValidationError('Invalid audit log query', {
          issues: queryParsed.error.issues,
        });
      }

      const { targetType, targetId, action, limit, offset } = queryParsed.data;
      const res = await pool.query<{
        id: string;
        actor_id: string | null;
        actor_role: string;
        action: string;
        target_type: string;
        target_id: string;
        metadata: Record<string, unknown>;
        ip_address: string | null;
        created_at: Date;
      }>(
        `SELECT id, actor_id, actor_role, action, target_type, target_id, metadata, ip_address, created_at
         FROM audit_logs
         WHERE ($1::text IS NULL OR target_type = $1)
           AND ($2::text IS NULL OR target_id = $2)
           AND ($3::text IS NULL OR action = $3)
         ORDER BY created_at DESC
         LIMIT $4 OFFSET $5`,
        [targetType ?? null, targetId ?? null, action ?? null, limit, offset],
      );

      return reply.code(200).send({
        items: res.rows.map((r) => ({
          id: r.id,
          actorId: r.actor_id,
          actorRole: r.actor_role,
          action: r.action,
          targetType: r.target_type,
          targetId: r.target_id,
          metadata: r.metadata,
          ipAddress: r.ip_address,
          createdAt: r.created_at.toISOString(),
        })),
        limit,
        offset,
      });
    },
  );
}
