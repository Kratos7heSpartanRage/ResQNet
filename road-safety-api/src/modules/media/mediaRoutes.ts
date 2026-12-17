import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  ConfirmMediaRequestSchema,
  PresignMediaRequestSchema,
  PresignMediaResponseSchema,
  type IncidentStatus,
} from '@samplewave-51bit/dispatch-core';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { insertAuditLog } from '../audit/auditRepo.js';
import type { MediaService } from './mediaService.js';

const MAX_MEDIA_PER_INCIDENT = 10;

const IncidentIdParamSchema = z.object({
  id: z.string().uuid(),
});

async function assertIncidentCreator(
  pool: Pool,
  incidentId: string,
  requestAuth: NonNullable<import('../../plugins/auth.js').AuthContext>,
): Promise<void> {
  const res = await pool.query<{ bystander_user_id: string | null }>(
    'SELECT bystander_user_id FROM incidents WHERE id = $1',
    [incidentId],
  );
  if ((res.rowCount ?? 0) === 0) {
    throw new NotFoundError('Incident not found');
  }

  const row = res.rows[0];
  const isCreator =
    (requestAuth.kind === 'BYSTANDER' && requestAuth.incidentId === incidentId) ||
    (requestAuth.kind === 'USER' &&
      row.bystander_user_id !== null &&
      row.bystander_user_id === requestAuth.userId);

  if (!isCreator) {
    throw new ForbiddenError('Only the incident creator can manage incident media');
  }
}

export function registerMediaRoutes(
  app: FastifyInstance,
  pool: Pool,
  mediaService: MediaService,
): void {
  app.post(
    '/api/v1/incidents/:id/media/presign',
    {
      preHandler: [app.authenticateUserOrBystander],
      config: {
        rateLimit: {
          max: process.env.NODE_ENV === 'test' ? 10000 : 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const paramsParsed = IncidentIdParamSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        throw new ValidationError('Invalid incident ID');
      }
      const { id: incidentId } = paramsParsed.data;

      const bodyParsed = PresignMediaRequestSchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new ValidationError('Invalid media presign payload', {
          issues: bodyParsed.error.issues,
        });
      }

      await assertIncidentCreator(pool, incidentId, request.authContext!);

      const countRes = await pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM incident_media
         WHERE incident_id = $1 AND upload_status IN ('PENDING', 'UPLOADED')`,
        [incidentId],
      );
      if (countRes.rows[0].count >= MAX_MEDIA_PER_INCIDENT) {
        throw new AppError(
          409,
          'MEDIA_LIMIT_EXCEEDED',
          `Maximum of ${MAX_MEDIA_PER_INCIDENT} media files per incident reached`,
        );
      }

      const { mediaType, mimeType, sizeBytes } = bodyParsed.data;
      const ext = mediaService.getExtensionForMime(mimeType);
      const mediaId = crypto.randomUUID();
      const storageKey = `incidents/${incidentId}/${mediaId}.${ext}`;

      const { uploadUrl, expiresAt } = await mediaService.createPresignedPut(
        storageKey,
        mimeType,
        sizeBytes,
      );

      await pool.query(
        `INSERT INTO incident_media (id, incident_id, storage_key, media_type, mime_type, size_bytes, upload_status)
         VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
        [mediaId, incidentId, storageKey, mediaType, mimeType, sizeBytes],
      );

      const responseBody = PresignMediaResponseSchema.parse({
        mediaId,
        uploadUrl,
        storageKey,
        expiresAt,
      });

      return reply.code(201).send(responseBody);
    },
  );

  app.post(
    '/api/v1/incidents/:id/media/confirm',
    {
      preHandler: [app.authenticateUserOrBystander],
    },
    async (request, reply) => {
      const paramsParsed = IncidentIdParamSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        throw new ValidationError('Invalid incident ID');
      }
      const { id: incidentId } = paramsParsed.data;

      const bodyParsed = ConfirmMediaRequestSchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new ValidationError('Invalid media confirm payload', {
          issues: bodyParsed.error.issues,
        });
      }

      await assertIncidentCreator(pool, incidentId, request.authContext!);

      const { mediaId, uploadStatus } = bodyParsed.data;
      const mediaRes = await pool.query<{
        id: string;
        storage_key: string;
      }>(
        `SELECT id, storage_key
         FROM incident_media
         WHERE id = $1 AND incident_id = $2`,
        [mediaId, incidentId],
      );

      if ((mediaRes.rowCount ?? 0) === 0) {
        throw new NotFoundError('Media record not found for this incident');
      }

      let verifiedSizeBytes: number | null = null;
      if (uploadStatus === 'UPLOADED') {
        const verification = await mediaService.verifyUploadedObject(
          mediaRes.rows[0].storage_key,
        );
        if (!verification.exists) {
          throw new ValidationError(
            verification.reason === 'OBJECT_NOT_FOUND'
              ? 'Uploaded object not found in storage'
              : 'Uploaded object has invalid size',
          );
        }
        verifiedSizeBytes = verification.sizeBytes;
      }

      const upd = await pool.query<{
        id: string;
        upload_status: string;
      }>(
        `UPDATE incident_media
         SET upload_status = $3,
             size_bytes = COALESCE($4, size_bytes)
         WHERE id = $1 AND incident_id = $2
         RETURNING id, upload_status`,
        [mediaId, incidentId, uploadStatus, verifiedSizeBytes],
      );

      const incRes = await pool.query<{
        status: IncidentStatus;
        version: number;
      }>('SELECT status, version FROM incidents WHERE id = $1', [incidentId]);

      const actorId =
        request.authContext!.kind === 'USER' ? request.authContext!.userId : null;

      await insertAuditLog(pool, {
        actorId,
        actorRole: request.authContext!.role,
        action: 'MEDIA_UPLOAD_CONFIRMED',
        targetType: 'INCIDENT_MEDIA',
        targetId: mediaId,
        metadata: { incidentId, uploadStatus },
        ipAddress: request.ip,
      });

      if ((incRes.rowCount ?? 0) > 0) {
        app.wsGateway.emitToIncident(incidentId, {
          type: 'incident.updated',
          incidentId,
          status: incRes.rows[0].status,
          version: incRes.rows[0].version,
          updatedAt: new Date().toISOString(),
        });
      }

      return reply.code(200).send({
        mediaId: upd.rows[0].id,
        uploadStatus: upd.rows[0].upload_status,
      });
    },
  );
}
