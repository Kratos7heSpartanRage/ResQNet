import { http, HttpResponse } from 'msw';
import {
  ConfirmMediaRequestSchema,
  CreateIncidentRequestSchema,
  LoginRequestSchema,
  PatchIncidentRequestSchema,
  PresignMediaRequestSchema,
  RegisterRequestSchema,
  UpdateIncidentStatusRequestSchema,
  UpdateResponderLocationRequestSchema,
  UpdateResponderStatusRequestSchema,
  VerificationStatusSchema,
} from '@samplewave-51bit/dispatch-core';
import { simStore } from './simStore';

function extractBystanderToken(request: Request): string | null {
  const auth = request.headers.get('authorization');
  if (auth) {
    const bearer = auth.replace(/^Bearer\s+/i, '').trim();
    if (bearer.startsWith('bystander-tok:')) {
      return bearer;
    }
  }
  return request.headers.get('x-bystander-token');
}

export const handlers = [
  http.post('/api/v1/auth/register', async ({ request }) => {
    const raw = await request.json();
    const parsed = RegisterRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid input' },
        { status: 400 },
      );
    }
    if (parsed.data.role === 'ADMIN') {
      return HttpResponse.json(
        { code: 'FORBIDDEN', message: 'Admin registration is not permitted via public signup' },
        { status: 403 },
      );
    }
    const auth = simStore.registerUser(parsed.data);
    return HttpResponse.json(auth, { status: 201 });
  }),

  http.post('/api/v1/auth/login', async ({ request }) => {
    const raw = await request.json();
    const parsed = LoginRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Invalid login payload' },
        { status: 400 },
      );
    }
    const emailAliases: Record<string, string> = {
      'admin@roadsafety.local': '+919900000001',
      'amb1@roadsafety.local': '+919800001081',
      '+919900000002': '+919800001081',
      'pro1@roadsafety.local': '+919800003301',
      '+919900000003': '+919800003301',
    };
    const target = emailAliases[parsed.data.phoneOrEmail] ?? parsed.data.phoneOrEmail;
    const auth = simStore.login(target);
    if (!auth) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Invalid credentials' },
        { status: 401 },
      );
    }
    return HttpResponse.json(auth);
  }),

  http.post('/api/v1/auth/refresh', async ({ request }) => {
    const body = (await request.json().catch(() => ({}))) as { refreshToken?: string };
    const id = body.refreshToken?.replace(/^mock-refresh:/, '') ?? '';
    const auth = simStore.login(id);
    if (!auth) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Invalid refresh token' },
        { status: 401 },
      );
    }
    return HttpResponse.json(auth);
  }),

  http.post('/api/v1/incidents', async ({ request }) => {
    const raw = await request.json();
    const parsed = CreateIncidentRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid SOS payload' },
        { status: 400 },
      );
    }
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    const created = simStore.createIncident(parsed.data, user?.id ?? null);
    return HttpResponse.json(created, { status: 201 });
  }),

  http.get('/api/v1/incidents', () => {
    const list = simStore.listIncidents();
    return HttpResponse.json({
      items: list.map((inc) => ({
        id: inc.id,
        status: inc.status,
        gridId: inc.gridId,
        severityEstimate: inc.severityEstimate,
        assignedAmbulanceId:
          inc.assignedResponders.find((r) => r.assignmentRole === 'PRIMARY_AMBULANCE')
            ?.responderId ?? null,
        location: inc.location,
        version: inc.version,
        reportedAt: inc.reportedAt,
        dispatchedAt: inc.dispatchedAt,
        resolvedAt: inc.resolvedAt,
      })),
      limit: 25,
      offset: 0,
    });
  }),

  http.get('/api/v1/incidents/:id', ({ params, request }) => {
    const id = String(params.id);
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    const bystanderToken = extractBystanderToken(request);
    const detail = simStore.getIncidentDetail(id, {
      role: user?.role ?? 'BYSTANDER',
      userId: user?.id ?? null,
      bystanderToken,
    });
    if (!detail) {
      return HttpResponse.json(
        { code: 'NOT_FOUND', message: 'Incident not found' },
        { status: 404 },
      );
    }
    return HttpResponse.json(detail);
  }),

  http.patch('/api/v1/incidents/:id', async ({ params, request }) => {
    const id = String(params.id);
    const raw = await request.json();
    const parsed = PatchIncidentRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Invalid patch payload' },
        { status: 400 },
      );
    }
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    const bystanderToken = extractBystanderToken(request);
    const res = simStore.patchIncident(id, parsed.data, bystanderToken, user?.id ?? null);
    if (!res.ok) {
      return HttpResponse.json(
        { code: res.code, message: res.message },
        { status: res.status },
      );
    }
    return HttpResponse.json({
      incidentId: res.data.id,
      status: res.data.status,
      version: res.data.version,
    });
  }),

  http.post('/api/v1/incidents/:id/media/presign', async ({ params, request }) => {
    const id = String(params.id);
    const raw = await request.json();
    const parsed = PresignMediaRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'MEDIA_LIMIT_EXCEEDED', message: parsed.error.issues[0]?.message ?? 'Invalid media file' },
        { status: 400 },
      );
    }
    const presigned = simStore.presignMedia(id, parsed.data);
    if (!presigned) {
      return HttpResponse.json(
        { code: 'NOT_FOUND', message: 'Incident not found' },
        { status: 404 },
      );
    }
    return HttpResponse.json(presigned, { status: 201 });
  }),

  http.put('/mock-storage/:storageKey', () => {
    if (simStore.simulateUploadAlwaysFail) {
      return HttpResponse.json(
        { code: 'INTERNAL_ERROR', message: 'Simulated 3G network drop' },
        { status: 503 },
      );
    }
    if (simStore.simulateUploadFailureOnce) {
      simStore.simulateUploadFailureOnce = false;
      return HttpResponse.json(
        { code: 'INTERNAL_ERROR', message: 'Transient 3G upload timeout' },
        { status: 503 },
      );
    }
    return new HttpResponse(null, { status: 200 });
  }),

  http.post('/api/v1/incidents/:id/media/confirm', async ({ params, request }) => {
    const id = String(params.id);
    const raw = await request.json();
    const parsed = ConfirmMediaRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Invalid confirm payload' },
        { status: 400 },
      );
    }
    const media = simStore.confirmMedia(id, parsed.data.mediaId, parsed.data.uploadStatus);
    if (!media) {
      return HttpResponse.json(
        { code: 'NOT_FOUND', message: 'Media record not found' },
        { status: 404 },
      );
    }
    return HttpResponse.json({
      mediaId: media.id,
      uploadStatus: media.uploadStatus,
    });
  }),

  http.post('/api/v1/incidents/:id/accept', ({ params, request }) => {
    const id = String(params.id);
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (!user) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Authentication required' },
        { status: 401 },
      );
    }
    const res = simStore.acceptIncident(id, user.id);
    if (!res.ok) {
      return HttpResponse.json(
        { code: res.code, message: res.message },
        { status: res.status },
      );
    }
    return HttpResponse.json(res.data);
  }),

  http.post('/api/v1/incidents/:id/status', async ({ params, request }) => {
    const id = String(params.id);
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (!user) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Authentication required' },
        { status: 401 },
      );
    }
    const raw = await request.json();
    const parsed = UpdateIncidentStatusRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Invalid status payload' },
        { status: 400 },
      );
    }
    const res = simStore.updateIncidentStatus(id, parsed.data.status, user.id);
    if (!res.ok) {
      return HttpResponse.json(
        { code: res.code, message: res.message },
        { status: res.status },
      );
    }
    const responderStatus =
      res.data.assignedResponders.find((r) => r.responderId === user.id)
        ?.operationalStatus ?? 'AVAILABLE';
    return HttpResponse.json({
      incidentId: res.data.id,
      status: res.data.status,
      version: res.data.version,
      responderStatus,
    });
  }),

  http.get('/api/v1/responders/me', ({ request }) => {
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (!user) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Authentication required' },
        { status: 401 },
      );
    }
    const found = simStore.getResponders().find((r) => r.userId === user.id);
    if (!found) {
      return HttpResponse.json(
        { code: 'NOT_FOUND', message: 'Responder profile not found' },
        { status: 404 },
      );
    }
    return HttpResponse.json(found);
  }),

  http.get('/api/v1/responders/me/assignments', ({ request }) => {
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (!user) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Authentication required' },
        { status: 401 },
      );
    }
    const items = simStore
      .listIncidents()
      .filter((inc) => inc.assignedResponders.some((r) => r.responderId === user.id))
      .map((inc) => {
        const mine = inc.assignedResponders.find((r) => r.responderId === user.id)!;
        return {
          assignmentId: `${inc.id}-${user.id}`,
          incidentId: inc.id,
          assignmentRole: mine.assignmentRole,
          assignmentStatus:
            inc.status === 'RESOLVED' ||
            inc.status === 'CANCELLED' ||
            inc.status === 'FALSE_ALARM'
              ? 'COMPLETED'
              : 'ACTIVE',
          acceptedAt: mine.acceptedAt,
          incidentStatus: inc.status,
          severityEstimate: inc.severityEstimate,
          gridId: inc.gridId,
          location: inc.location,
        };
      });
    return HttpResponse.json({ items });
  }),

  http.put('/api/v1/responders/me/location', async ({ request }) => {
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (!user) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Authentication required' },
        { status: 401 },
      );
    }
    const raw = await request.json();
    const parsed = UpdateResponderLocationRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Invalid coordinates' },
        { status: 400 },
      );
    }
    const summary = simStore.updateResponderLocation(user.id, parsed.data.location);
    return HttpResponse.json({
      userId: user.id,
      currentGridId: summary?.currentGridId ?? '',
      operationalStatus: summary?.operationalStatus ?? 'AVAILABLE',
      lastSeenAt: summary?.lastSeenAt ?? new Date().toISOString(),
    });
  }),

  http.put('/api/v1/responders/me/status', async ({ request }) => {
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (!user) {
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Authentication required' },
        { status: 401 },
      );
    }
    const raw = await request.json();
    const parsed = UpdateResponderStatusRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Invalid operational status' },
        { status: 400 },
      );
    }
    const res = simStore.updateResponderStatus(user.id, parsed.data.operationalStatus);
    if (!res.ok) {
      return HttpResponse.json(
        { code: res.code, message: res.message },
        { status: res.status },
      );
    }
    return HttpResponse.json({ userId: user.id, operationalStatus: res.operationalStatus });
  }),

  http.get('/api/v1/admin/responders', ({ request }) => {
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (user && user.role !== 'ADMIN') {
      return HttpResponse.json({ code: 'FORBIDDEN', message: 'Admin required' }, { status: 403 });
    }
    const items = simStore.getAdminResponders();
    return HttpResponse.json({ items, limit: 25, offset: 0 });
  }),

  http.patch('/api/v1/admin/responders/:id/verification', async ({ params, request }) => {
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    if (user && user.role !== 'ADMIN') {
      return HttpResponse.json({ code: 'FORBIDDEN', message: 'Admin required' }, { status: 403 });
    }
    const raw = await request.json();
    const parsed = VerificationStatusSchema.safeParse(
      (raw as { verificationStatus?: unknown }).verificationStatus,
    );
    if (!parsed.success) {
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Invalid verificationStatus' },
        { status: 400 },
      );
    }
    const ok = simStore.updateResponderVerification(String(params.id), parsed.data);
    if (!ok) {
      return HttpResponse.json({ code: 'NOT_FOUND', message: 'Responder not found' }, { status: 404 });
    }
    return HttpResponse.json({
      userId: String(params.id),
      verificationStatus: parsed.data,
    });
  }),

  http.get('/api/v1/responders', () => {
    return HttpResponse.json({ responders: simStore.getResponders() });
  }),

  http.get('/api/v1/grids/coverage', () => {
    return HttpResponse.json(simStore.getGridCoverage());
  }),
];
