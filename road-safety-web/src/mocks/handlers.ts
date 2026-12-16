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
} from '@samplewave-51bit/dispatch-core';
import { simStore } from './simStore';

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
    const auth = simStore.login(parsed.data.phoneOrEmail);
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
    return HttpResponse.json({ incidents: simStore.listIncidents() });
  }),

  http.get('/api/v1/incidents/:id', ({ params, request }) => {
    const id = String(params.id);
    const user = simStore.getUserByToken(request.headers.get('authorization'));
    const bystanderToken = request.headers.get('x-bystander-token');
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
    const bystanderToken = request.headers.get('x-bystander-token');
    const res = simStore.patchIncident(id, parsed.data, bystanderToken, user?.id ?? null);
    if (!res.ok) {
      return HttpResponse.json(
        { code: res.code, message: res.message },
        { status: res.status },
      );
    }
    return HttpResponse.json(res.data);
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
    return HttpResponse.json(presigned);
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
    return HttpResponse.json(media);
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
    return HttpResponse.json(res.data);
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
    return HttpResponse.json(summary);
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
    return HttpResponse.json({ operationalStatus: res.operationalStatus });
  }),

  http.get('/api/v1/responders', () => {
    return HttpResponse.json({ responders: simStore.getResponders() });
  }),

  http.get('/api/v1/grids/coverage', () => {
    return HttpResponse.json(simStore.getGridCoverage());
  }),
];
