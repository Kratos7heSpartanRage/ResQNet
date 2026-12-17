import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  canViewSensitiveIncidentDetails,
  CreateIncidentRequestSchema,
  CreateIncidentResponseSchema,
  getApproximateLocation,
  getGridId,
  IncidentDetailResponseSchema,
  IncidentStatusSchema,
  isTerminalIncidentStatus,
  mapIncidentStatusToResponderStatus,
  PatchIncidentRequestSchema,
  selectRespondersForIncident,
  transitionIncident,
  UpdateIncidentStatusRequestSchema,
  type AllocatableResponder,
  type AssignmentRole,
  type IncidentStatus,
  type MediaType,
  type OperationalStatus,
  type OptionalIncidentDetails,
  type ResponderType,
  type SeverityEstimate,
  type UploadStatus,
  type VerificationStatus,
} from '@samplewave-51bit/dispatch-core';
import { withTransaction } from '../../db/pool.js';
import { requireRoles } from '../../plugins/rbac.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidStateTransitionError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors.js';
import { insertAuditLog, writeAuditNonBlocking } from '../audit/auditRepo.js';
import { runGridReadinessCheck } from '../grids/gridService.js';
import type { MediaService } from '../media/mediaService.js';
import { acceptIncidentAtomic } from './acceptService.js';
import type { EscalationScheduler } from './escalationScheduler.js';

const IncidentIdParamSchema = z.object({
  id: z.string().uuid(),
});

const ListIncidentsQuerySchema = z.object({
  status: IncidentStatusSchema.optional(),
  gridId: z.string().max(32).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

async function queryRespondersWithinRadius(
  pool: Pool,
  coords: { latitude: number; longitude: number },
  radiusMeters: number,
  limit: number,
): Promise<AllocatableResponder[]> {
  const res = await pool.query<{
    user_id: string;
    responder_type: ResponderType;
    verification_status: VerificationStatus;
    operational_status: OperationalStatus;
    current_grid_id: string | null;
    last_seen_at: Date | null;
    lat: number | null;
    lng: number | null;
  }>(
    `WITH nearest AS (
       SELECT
         rp.user_id,
         rp.responder_type,
         rp.verification_status,
         rp.operational_status,
         rp.current_grid_id,
         rp.last_seen_at,
         rp.current_location
       FROM responder_profiles rp
       WHERE rp.verification_status = 'VERIFIED'
         AND rp.operational_status = 'AVAILABLE'
         AND rp.current_location IS NOT NULL
       ORDER BY rp.current_location <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography
       LIMIT $4
     )
     SELECT
       user_id,
       responder_type,
       verification_status,
       operational_status,
       current_grid_id,
       last_seen_at,
       ST_Y(current_location::geometry) AS lat,
       ST_X(current_location::geometry) AS lng
     FROM nearest
     WHERE ST_DWithin(
       current_location,
       ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
       $3,
       false
     )`,
    [coords.longitude, coords.latitude, radiusMeters, limit],
  );

  return res.rows.map((r) => ({
    userId: r.user_id,
    responderType: r.responder_type,
    verificationStatus: r.verification_status,
    operationalStatus: r.operational_status,
    currentLocation:
      r.lat !== null && r.lng !== null
        ? { latitude: Number(r.lat), longitude: Number(r.lng) }
        : null,
    currentGridId: r.current_grid_id,
    lastSeenAt: r.last_seen_at ?? new Date(0),
  }));
}

export async function loadAllocatableResponders(
  pool: Pool,
  coords: { latitude: number; longitude: number },
  radiusMeters = 20_000,
  limit = 50,
): Promise<AllocatableResponder[]> {
  const near = await queryRespondersWithinRadius(pool, coords, radiusMeters, limit);
  if (near.length >= 5) {
    return near;
  }
  return queryRespondersWithinRadius(pool, coords, radiusMeters * 2.5, limit);
}

export function registerIncidentRoutes(
  app: FastifyInstance,
  pool: Pool,
  mediaService: MediaService,
  escalationScheduler: EscalationScheduler,
  options: { escalationDelaysMs?: number[] } = {},
): void {
  const escalationDelays = options.escalationDelaysMs ?? [15_000, 35_000];
  // Register unified escalation handler for both BullMQ and fallback timers
  escalationScheduler.setHandler(async (incidentId: string, wave: number) => {
    const statusRes = await pool.query<{ status: IncidentStatus }>(
      'SELECT status FROM incidents WHERE id = $1',
      [incidentId],
    );
    if ((statusRes.rowCount ?? 0) === 0 || statusRes.rows[0].status !== 'ALERTING') {
      await escalationScheduler.clearIncident(incidentId);
      return;
    }

    const incRes = await pool.query<{
      status: IncidentStatus;
      grid_id: string;
      severity_estimate: SeverityEstimate;
      reported_at: Date;
      lat: number;
      lng: number;
    }>(
      `SELECT status, grid_id, severity_estimate, reported_at,
              ST_Y(location::geometry) AS lat,
              ST_X(location::geometry) AS lng
       FROM incidents
       WHERE id = $1`,
      [incidentId],
    );

    if ((incRes.rowCount ?? 0) === 0 || incRes.rows[0].status !== 'ALERTING') {
      await escalationScheduler.clearIncident(incidentId);
      return;
    }

    const inc = incRes.rows[0];
    const coords = { latitude: Number(inc.lat), longitude: Number(inc.lng) };
    const approximateLocation = getApproximateLocation(coords);
    const freshResponders = await loadAllocatableResponders(pool, coords);
    const freshPlan = selectRespondersForIncident(coords, freshResponders);
    const reportedAtIso = inc.reported_at.toISOString();

    for (const c of freshPlan.ambulanceCandidates.filter((x) => x.wave <= wave)) {
      app.wsGateway.emitToResponder(c.userId, {
        type: 'incident.alert',
        incidentId,
        gridId: inc.grid_id,
        approximateLocation,
        severityEstimate: inc.severity_estimate ?? 'UNKNOWN',
        distanceMeters: c.distanceMeters,
        estimatedEtaSeconds: c.estimatedEtaSeconds,
        wave,
        reportedAt: reportedAtIso,
      });
    }
    for (const c of freshPlan.professionalCandidates.filter((x) => x.wave <= wave)) {
      app.wsGateway.emitToResponder(c.userId, {
        type: 'incident.alert',
        incidentId,
        gridId: inc.grid_id,
        approximateLocation,
        severityEstimate: inc.severity_estimate ?? 'UNKNOWN',
        distanceMeters: c.distanceMeters,
        estimatedEtaSeconds: c.estimatedEtaSeconds,
        wave,
        reportedAt: reportedAtIso,
      });
    }
  });

  // 0. GET /api/v1/incidents (ADMIN paginated feed)
  app.get(
    '/api/v1/incidents',
    {
      preHandler: [app.authenticateUser, requireRoles(['ADMIN'])],
    },
    async (request, reply) => {
      const queryParsed = ListIncidentsQuerySchema.safeParse(request.query);
      if (!queryParsed.success) {
        throw new ValidationError('Invalid query parameters', {
          issues: queryParsed.error.issues,
        });
      }

      const { status, gridId, limit, offset } = queryParsed.data;
      const res = await pool.query<{
        id: string;
        status: IncidentStatus;
        grid_id: string;
        severity_estimate: SeverityEstimate;
        assigned_ambulance_id: string | null;
        version: number;
        reported_at: Date;
        dispatched_at: Date | null;
        resolved_at: Date | null;
        lat: number;
        lng: number;
      }>(
        `SELECT
           id, status, grid_id, severity_estimate, assigned_ambulance_id,
           version, reported_at, dispatched_at, resolved_at,
           ST_Y(location::geometry) AS lat,
           ST_X(location::geometry) AS lng
         FROM incidents
         WHERE ($1::text IS NULL OR status = $1)
           AND ($2::text IS NULL OR grid_id = $2)
         ORDER BY reported_at DESC
         LIMIT $3 OFFSET $4`,
        [status ?? null, gridId ?? null, limit, offset],
      );

      return reply.code(200).send({
        items: res.rows.map((r) => ({
          id: r.id,
          status: r.status,
          gridId: r.grid_id,
          severityEstimate: r.severity_estimate ?? 'UNKNOWN',
          assignedAmbulanceId: r.assigned_ambulance_id,
          location: { latitude: Number(r.lat), longitude: Number(r.lng) },
          version: r.version,
          reportedAt: r.reported_at.toISOString(),
          dispatchedAt: r.dispatched_at ? r.dispatched_at.toISOString() : null,
          resolvedAt: r.resolved_at ? r.resolved_at.toISOString() : null,
        })),
        limit,
        offset,
      });
    },
  );

  // 1. POST /api/v1/incidents (Anonymous/guest allowed)
  app.post(
    '/api/v1/incidents',
    {
      preHandler: [app.optionalAuth],
      config: {
        rateLimit: {
          max:
            app.env.RATE_LIMIT_GLOBAL_MAX ??
            (process.env.NODE_ENV === 'test' ? 10000 : 15),
          timeWindow: '1 minute',
        },
      },
    },
    async (request, reply) => {
      const parsed = CreateIncidentRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid incident payload', {
          issues: parsed.error.issues,
        });
      }

      const data = parsed.data;
      const gridId = getGridId(data.location);
      const sessionHash = crypto.randomBytes(24).toString('hex');
      const bystanderUserId =
        request.authContext?.kind === 'USER' ? request.authContext.userId : null;

      const phoneToStore =
        data.consentContactShare && data.bystanderPhoneTemp
          ? data.bystanderPhoneTemp
          : null;

      const [inserted, responders] = await Promise.all([
        pool.query<{
          id: string;
          status: IncidentStatus;
          reported_at: Date;
        }>(
          `WITH ins AS (
             INSERT INTO incidents (
               bystander_user_id, bystander_session_hash, bystander_phone_temp,
               location, grid_id, status, severity_estimate, optional_details
             )
             VALUES (
               $1, $2, $3,
               ST_SetSRID(ST_MakePoint($4, $5), 4326)::geography,
               $6, 'ALERTING', $7, $8::jsonb
             )
             RETURNING id, status, reported_at
           ),
           aud AS (
             INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, metadata, ip_address)
             SELECT $1, $9, 'INCIDENT_CREATED', 'INCIDENT', ins.id::text, $10::jsonb, $11
             FROM ins
           )
           SELECT id, status, reported_at FROM ins`,
          [
            bystanderUserId,
            sessionHash,
            phoneToStore,
            data.location.longitude,
            data.location.latitude,
            gridId,
            data.severityEstimate,
            JSON.stringify(data.optionalDetails ?? {}),
            request.authContext?.role ?? 'BYSTANDER',
            JSON.stringify({ gridId, severityEstimate: data.severityEstimate }),
            request.ip,
          ],
        ),
        loadAllocatableResponders(pool, data.location),
      ]);

      const incident = inserted.rows[0];
      const bystanderToken = app.signBystanderToken({
        incidentId: incident.id,
        sessionHash,
      });

      const plan = selectRespondersForIncident(data.location, responders);
      const approximateLocation = getApproximateLocation(data.location);
      const reportedAtIso = incident.reported_at.toISOString();

      const wave0Ambulances = plan.ambulanceCandidates.filter((c) => c.wave === 0);
      const wave0Pros = plan.professionalCandidates.filter((c) => c.wave === 0);
      const initialAmbulances =
        wave0Ambulances.length > 0 ? wave0Ambulances : plan.ambulanceCandidates;
      const initialPros =
        wave0Pros.length > 0 ? wave0Pros : plan.professionalCandidates;

      const emitCandidates = (
        candidates: typeof plan.ambulanceCandidates,
        waveNumber: number,
      ) => {
        for (const c of candidates) {
          app.wsGateway.emitToResponder(c.userId, {
            type: 'incident.alert',
            incidentId: incident.id,
            gridId,
            approximateLocation,
            severityEstimate: data.severityEstimate,
            distanceMeters: c.distanceMeters,
            estimatedEtaSeconds: c.estimatedEtaSeconds,
            wave: waveNumber,
            reportedAt: reportedAtIso,
          });
        }
      };

      emitCandidates(initialAmbulances, 0);
      emitCandidates(initialPros, 0);

      await escalationScheduler.schedule(incident.id, escalationDelays);

      const responseBody = CreateIncidentResponseSchema.parse({
        incidentId: incident.id,
        status: incident.status,
        gridId,
        bystanderToken,
        reportedAt: reportedAtIso,
        alertedAmbulanceCount: initialAmbulances.length,
        alertedProfessionalCount: initialPros.length,
      });

      return reply.code(201).send(responseBody);
    },
  );

  // 2. PATCH /api/v1/incidents/:id (Creator only; blocked on terminal incidents)
  app.patch(
    '/api/v1/incidents/:id',
    {
      preHandler: [app.authenticateUserOrBystander],
    },
    async (request, reply) => {
      const paramsParsed = IncidentIdParamSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        throw new ValidationError('Invalid incident ID');
      }
      const { id: incidentId } = paramsParsed.data;

      const bodyParsed = PatchIncidentRequestSchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new ValidationError('Invalid incident patch payload', {
          issues: bodyParsed.error.issues,
        });
      }

      const incRes = await pool.query<{
        status: IncidentStatus;
        bystander_user_id: string | null;
        optional_details: OptionalIncidentDetails;
        severity_estimate: SeverityEstimate;
        bystander_phone_temp: string | null;
      }>(
        `SELECT status, bystander_user_id, optional_details, severity_estimate, bystander_phone_temp
         FROM incidents
         WHERE id = $1`,
        [incidentId],
      );

      if ((incRes.rowCount ?? 0) === 0) {
        throw new NotFoundError('Incident not found');
      }

      const inc = incRes.rows[0];
      const auth = request.authContext!;
      const isCreator =
        (auth.kind === 'BYSTANDER' && auth.incidentId === incidentId) ||
        (auth.kind === 'USER' &&
          inc.bystander_user_id !== null &&
          inc.bystander_user_id === auth.userId);

      if (!isCreator) {
        throw new ForbiddenError('Only the incident creator can update incident details');
      }

      if (isTerminalIncidentStatus(inc.status)) {
        throw new InvalidStateTransitionError(
          `Cannot modify incident in terminal status ${inc.status}`,
        );
      }

      const mergedDetails = bodyParsed.data.optionalDetails
        ? { ...(inc.optional_details ?? {}), ...bodyParsed.data.optionalDetails }
        : inc.optional_details;

      const upd = await pool.query<{
        id: string;
        status: IncidentStatus;
        version: number;
      }>(
        `UPDATE incidents
         SET severity_estimate = COALESCE($2, severity_estimate),
             optional_details = $3::jsonb,
             bystander_phone_temp = COALESCE($4, bystander_phone_temp),
             version = version + 1
         WHERE id = $1
         RETURNING id, status, version`,
        [
          incidentId,
          bodyParsed.data.severityEstimate ?? null,
          JSON.stringify(mergedDetails ?? {}),
          bodyParsed.data.bystanderPhoneTemp ?? null,
        ],
      );

      await insertAuditLog(pool, {
        actorId: auth.kind === 'USER' ? auth.userId : null,
        actorRole: auth.role,
        action: 'INCIDENT_UPDATED',
        targetType: 'INCIDENT',
        targetId: incidentId,
        metadata: { version: upd.rows[0].version },
        ipAddress: request.ip,
      });

      app.wsGateway.emitToIncident(incidentId, {
        type: 'incident.updated',
        incidentId,
        status: upd.rows[0].status,
        version: upd.rows[0].version,
        updatedAt: new Date().toISOString(),
      });

      return reply.code(200).send({
        incidentId,
        status: upd.rows[0].status,
        version: upd.rows[0].version,
      });
    },
  );

  // 3. GET /api/v1/incidents/:id (Privacy-masked via canViewSensitiveIncidentDetails)
  app.get(
    '/api/v1/incidents/:id',
    {
      preHandler: [app.authenticateUserOrBystander],
    },
    async (request, reply) => {
      const paramsParsed = IncidentIdParamSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        throw new ValidationError('Invalid incident ID');
      }
      const { id: incidentId } = paramsParsed.data;

      const detailRes = await pool.query<{
        id: string;
        bystander_user_id: string | null;
        bystander_phone_temp: string | null;
        grid_id: string;
        status: IncidentStatus;
        severity_estimate: SeverityEstimate;
        optional_details: OptionalIncidentDetails | null;
        version: number;
        reported_at: Date;
        dispatched_at: Date | null;
        arrived_at: Date | null;
        resolved_at: Date | null;
        lat: number;
        lng: number;
        creator_name: string | null;
        assignments_json: Array<{
          responder_id: string;
          assignment_role: AssignmentRole;
          name: string;
          phone: string;
          vehicle_number: string | null;
          operational_status: OperationalStatus;
          accepted_at: string;
          lat: number | null;
          lng: number | null;
        }>;
        media_json: Array<{
          id: string;
          storage_key: string;
          media_type: MediaType;
          mime_type: string;
          size_bytes: number;
          upload_status: UploadStatus;
          created_at: string;
        }>;
      }>(
        `SELECT
           i.id, i.bystander_user_id, i.bystander_phone_temp, i.grid_id,
           i.status, i.severity_estimate, i.optional_details, i.version,
           i.reported_at, i.dispatched_at, i.arrived_at, i.resolved_at,
           ST_Y(i.location::geometry) AS lat,
           ST_X(i.location::geometry) AS lng,
           u.name AS creator_name,
           COALESCE((
             SELECT json_agg(json_build_object(
               'responder_id', ia.responder_id,
               'assignment_role', ia.assignment_role,
               'name', ru.name,
               'phone', ru.phone,
               'vehicle_number', rp.vehicle_number,
               'operational_status', rp.operational_status,
               'accepted_at', ia.accepted_at,
               'lat', ST_Y(rp.current_location::geometry),
               'lng', ST_X(rp.current_location::geometry)
             ))
             FROM incident_assignments ia
             JOIN users ru ON ru.id = ia.responder_id
             JOIN responder_profiles rp ON rp.user_id = ia.responder_id
             WHERE ia.incident_id = i.id AND ia.status = 'ACTIVE'
           ), '[]'::json) AS assignments_json,
           COALESCE((
             SELECT json_agg(json_build_object(
               'id', im.id,
               'storage_key', im.storage_key,
               'media_type', im.media_type,
               'mime_type', im.mime_type,
               'size_bytes', im.size_bytes,
               'upload_status', im.upload_status,
               'created_at', im.created_at
             ) ORDER BY im.created_at ASC)
             FROM incident_media im
             WHERE im.incident_id = i.id AND im.upload_status = 'UPLOADED'
           ), '[]'::json) AS media_json
         FROM incidents i
         LEFT JOIN users u ON u.id = i.bystander_user_id
         WHERE i.id = $1`,
        [incidentId],
      );

      if ((detailRes.rowCount ?? 0) === 0) {
        throw new NotFoundError('Incident not found');
      }

      const inc = detailRes.rows[0];
      const assignmentRows = inc.assignments_json ?? [];
      const mediaRows = inc.media_json ?? [];
      const auth = request.authContext!;

      const isCreator =
        (auth.kind === 'BYSTANDER' && auth.incidentId === incidentId) ||
        (auth.kind === 'USER' &&
          inc.bystander_user_id !== null &&
          inc.bystander_user_id === auth.userId);

      const isAssignedResponder =
        auth.kind === 'USER' &&
        assignmentRows.some((a) => a.responder_id === auth.userId);

      const canViewSensitive = canViewSensitiveIncidentDetails({
        viewerRole: auth.role,
        isCreator,
        isAssignedResponder,
        incidentStatus: inc.status,
      });

      const exactLocation = {
        latitude: Number(inc.lat),
        longitude: Number(inc.lng),
      };
      const location = canViewSensitive
        ? exactLocation
        : getApproximateLocation(exactLocation);

      let media: Array<{
        id: string;
        mediaType: MediaType;
        mimeType: string;
        sizeBytes: number;
        uploadStatus: UploadStatus;
        signedReadUrl?: string;
        createdAt: string;
      }> = [];

      if (canViewSensitive && mediaRows.length > 0) {
        media = await Promise.all(
          mediaRows.map(async (m) => ({
            id: m.id,
            mediaType: m.media_type,
            mimeType: m.mime_type,
            sizeBytes: Number(m.size_bytes),
            uploadStatus: m.upload_status,
            signedReadUrl: await mediaService.createPresignedGet(m.storage_key),
            createdAt: new Date(m.created_at).toISOString(),
          })),
        );

        writeAuditNonBlocking(pool, request.log, {
          actorId: auth.kind === 'USER' ? auth.userId : null,
          actorRole: auth.role,
          action: 'MEDIA_SIGNED_URLS_ACCESSED',
          targetType: 'INCIDENT',
          targetId: incidentId,
          metadata: { mediaCount: media.length },
          ipAddress: request.ip,
        });
      }

      const assignedResponders = assignmentRows.map((a) => ({
        responderId: a.responder_id,
        assignmentRole: a.assignment_role,
        name: a.name,
        phone: canViewSensitive ? a.phone : 'REDACTED',
        vehicleNumber: a.vehicle_number ?? undefined,
        operationalStatus: a.operational_status,
        currentLocation:
          canViewSensitive && a.lat !== null && a.lng !== null
            ? { latitude: Number(a.lat), longitude: Number(a.lng) }
            : undefined,
        acceptedAt: new Date(a.accepted_at).toISOString(),
      }));

      const bystanderContact =
        canViewSensitive && (inc.bystander_phone_temp || inc.creator_name)
          ? {
              name: inc.creator_name ?? undefined,
              phone: inc.bystander_phone_temp ?? undefined,
            }
          : null;

      const responseBody = IncidentDetailResponseSchema.parse({
        id: inc.id,
        status: inc.status,
        gridId: inc.grid_id,
        location,
        severityEstimate: inc.severity_estimate ?? 'UNKNOWN',
        optionalDetails: inc.optional_details ?? null,
        bystanderContact,
        assignedResponders,
        media,
        version: inc.version,
        reportedAt: inc.reported_at.toISOString(),
        dispatchedAt: inc.dispatched_at ? inc.dispatched_at.toISOString() : null,
        arrivedAt: inc.arrived_at ? inc.arrived_at.toISOString() : null,
        resolvedAt: inc.resolved_at ? inc.resolved_at.toISOString() : null,
      });

      return reply.code(200).send(responseBody);
    },
  );

  // 4. POST /api/v1/incidents/:id/accept (Atomic double-lock concurrency guard)
  app.post(
    '/api/v1/incidents/:id/accept',
    {
      preHandler: [
        app.authenticateUser,
        requireRoles(['AMBULANCE', 'PROFESSIONAL']),
      ],
    },
    async (request, reply) => {
      const paramsParsed = IncidentIdParamSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        throw new ValidationError('Invalid incident ID');
      }
      const { id: incidentId } = paramsParsed.data;

      if (request.authContext?.kind !== 'USER') {
        throw new ForbiddenError('Responder account required');
      }

      const role = request.authContext.role as 'AMBULANCE' | 'PROFESSIONAL';

      const result = await acceptIncidentAtomic({
        pool,
        incidentId,
        responderId: request.authContext.userId,
        responderRole: role,
        ipAddress: request.ip,
        logger: request.log,
        onConflictMetric: () => app.metrics.incidentAcceptConflictsTotal.inc(),
        onClaimedBroadcast: (id, claimedByRole) => {
          if (claimedByRole === 'PRIMARY_AMBULANCE') {
            void escalationScheduler.clearIncident(id);
          }
          app.wsGateway.emitToIncident(id, {
            type: 'incident.claimed',
            incidentId: id,
            claimedByRole,
          });
        },
        onGridReadinessCheck: async () => {
          await runGridReadinessCheck(pool, app.wsGateway.emitToOps, (count) =>
            app.metrics.gridUnderstaffedGauge.set(count),
          );
        },
      });

      return reply.code(200).send(result);
    },
  );

  // 5. POST /api/v1/incidents/:id/status (Atomic incident + responder status sync)
  app.post(
    '/api/v1/incidents/:id/status',
    {
      preHandler: [
        app.authenticateUser,
        requireRoles(['AMBULANCE', 'PROFESSIONAL', 'ADMIN']),
      ],
    },
    async (request, reply) => {
      const paramsParsed = IncidentIdParamSchema.safeParse(request.params);
      if (!paramsParsed.success) {
        throw new ValidationError('Invalid incident ID');
      }
      const { id: incidentId } = paramsParsed.data;

      const bodyParsed = UpdateIncidentStatusRequestSchema.safeParse(request.body);
      if (!bodyParsed.success) {
        throw new ValidationError('Invalid status update payload', {
          issues: bodyParsed.error.issues,
        });
      }

      if (request.authContext?.kind !== 'USER') {
        throw new ForbiddenError('User authentication required');
      }

      const { userId, role } = request.authContext;
      const { status: targetStatus, expectedVersion, reason } = bodyParsed.data;

      const updated = await withTransaction(pool, async (client) => {
        const incRes = await client.query<{
          id: string;
          status: IncidentStatus;
          version: number;
        }>(
          `SELECT id, status, version
           FROM incidents
           WHERE id = $1
           FOR UPDATE`,
          [incidentId],
        );

        if ((incRes.rowCount ?? 0) === 0) {
          throw new NotFoundError('Incident not found');
        }

        const incident = incRes.rows[0];

        if (role !== 'ADMIN') {
          const assignRes = await client.query(
            `SELECT 1 FROM incident_assignments
             WHERE incident_id = $1 AND responder_id = $2 AND status = 'ACTIVE'`,
            [incidentId, userId],
          );
          if ((assignRes.rowCount ?? 0) === 0) {
            throw new ForbiddenError(
              'Only assigned responders or admins can update incident status',
            );
          }
        }

        if (expectedVersion !== undefined && incident.version !== expectedVersion) {
          throw new ConflictError('Incident version mismatch', 'STALE_VERSION');
        }

        const transition = transitionIncident(incident.status, targetStatus);
        if (!transition.ok || !transition.nextStatus) {
          throw new InvalidStateTransitionError(
            transition.error ?? 'Invalid incident state transition',
          );
        }

        const nextStatus = transition.nextStatus;
        const setArrived = nextStatus === 'ARRIVED_ON_SCENE';
        const setResolved = isTerminalIncidentStatus(nextStatus);

        const updInc = await client.query<{
          status: IncidentStatus;
          version: number;
        }>(
          `UPDATE incidents
           SET status = $2,
               version = version + 1,
               arrived_at = CASE WHEN $3 AND arrived_at IS NULL THEN NOW() ELSE arrived_at END,
               resolved_at = CASE WHEN $4 AND resolved_at IS NULL THEN NOW() ELSE resolved_at END
           WHERE id = $1
           RETURNING status, version`,
          [incidentId, nextStatus, setArrived, setResolved],
        );

        const nextResponderStatus = mapIncidentStatusToResponderStatus(nextStatus);

        await client.query(
          `UPDATE responder_profiles rp
           SET operational_status = $2
           FROM incident_assignments ia
           WHERE ia.incident_id = $1
             AND ia.status = 'ACTIVE'
             AND rp.user_id = ia.responder_id`,
          [incidentId, nextResponderStatus],
        );

        if (setResolved || nextStatus === 'ALERTING') {
          const assignmentFinalStatus =
            nextStatus === 'CANCELLED' || nextStatus === 'FALSE_ALARM'
              ? 'CANCELLED'
              : 'COMPLETED';
          await client.query(
            `UPDATE incident_assignments
             SET status = $2
             WHERE incident_id = $1 AND status = 'ACTIVE'`,
            [incidentId, assignmentFinalStatus],
          );
        }

        await insertAuditLog(client, {
          actorId: userId,
          actorRole: role,
          action: 'INCIDENT_STATUS_UPDATED',
          targetType: 'INCIDENT',
          targetId: incidentId,
          metadata: {
            from: incident.status,
            to: nextStatus,
            responderStatus: nextResponderStatus,
            reason: reason ?? null,
          },
          ipAddress: request.ip,
        });

        return {
          incidentId,
          status: updInc.rows[0].status,
          version: updInc.rows[0].version,
          responderStatus: nextResponderStatus,
          isTerminal: setResolved,
        };
      });

      if (updated.isTerminal) {
        await escalationScheduler.clearIncident(incidentId);
      }

      app.wsGateway.emitToIncident(incidentId, {
        type: 'incident.updated',
        incidentId,
        status: updated.status,
        version: updated.version,
        updatedAt: new Date().toISOString(),
      });

      try {
        await runGridReadinessCheck(pool, app.wsGateway.emitToOps, (count) =>
          app.metrics.gridUnderstaffedGauge.set(count),
        );
      } catch (err) {
        request.log.error({ err, incidentId }, 'Post-status grid readiness check failed');
      }

      return reply.code(200).send({
        incidentId: updated.incidentId,
        status: updated.status,
        version: updated.version,
        responderStatus: updated.responderStatus,
      });
    },
  );
}
