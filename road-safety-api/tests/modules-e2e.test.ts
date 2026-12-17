import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { LOCK_KEYS, withAdvisoryLock } from '../src/db/advisoryLock.js';
import { runPeriodicMaintenance } from '../src/workers/heartbeatWorker.js';
import {
  createAdminToken,
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

describe('Comprehensive Module-by-Module Backend Integration', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    await setupTestDb();
    app = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
        METRICS_TOKEN: 'test-metrics-secret-token-1234',
      },
    });
    await app.ready();
  });

  beforeEach(async () => {
    await resetTestData(app.pool);
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves /health, deep /ready, and token-protected Prometheus /metrics', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().status).toBe('ok');
    expect(health.headers['x-request-id']).toBeTruthy();

    const ready = await app.inject({ method: 'GET', url: '/ready' });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().checks.database).toBe('connected');

    const metricsUnauth = await app.inject({ method: 'GET', url: '/metrics' });
    expect(metricsUnauth.statusCode).toBe(401);

    const metricsAuth = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { authorization: 'Bearer test-metrics-secret-token-1234' },
    });
    expect(metricsAuth.statusCode).toBe(200);
    expect(metricsAuth.body).toContain('http_request_duration_seconds');
    expect(metricsAuth.body).toContain('ws_active_connections');
  });

  it('revokes refresh token family on /auth/logout and logs USER_LOGOUT in /admin/audit-logs', async () => {
    const admin = await createAdminToken(app, app.pool);

    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Logout Tester',
        phone: '+919855443322',
        password: 'Password123!',
        role: 'BYSTANDER',
        consentLocationShare: true,
      },
    });
    expect(reg.statusCode).toBe(201);
    const { refreshToken, user } = reg.json();

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      payload: { refreshToken },
    });
    expect(logoutRes.statusCode).toBe(200);

    const refreshAfterLogout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken },
    });
    expect(refreshAfterLogout.statusCode).toBe(401);

    // Non-admin cannot access audit logs
    const nonAdminAudit = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs',
      headers: { authorization: `Bearer ${reg.json().accessToken}` },
    });
    expect(nonAdminAudit.statusCode).toBe(403);

    // Admin queries USER_LOGOUT audit log
    const adminAudit = await app.inject({
      method: 'GET',
      url: `/api/v1/admin/audit-logs?action=USER_LOGOUT&targetId=${user.id}`,
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(adminAudit.statusCode).toBe(200);
    expect(adminAudit.json().items).toHaveLength(1);
    expect(adminAudit.json().items[0].action).toBe('USER_LOGOUT');
  });

  it('supports up to 2 PROFESSIONAL responders alongside 1 AMBULANCE, blocks 3rd PRO, and enforces STALE_VERSION', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9176, longitude: 77.6238 },
        severityEstimate: 'CRITICAL',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { incidentId, bystanderToken } = createRes.json();

    const amb = await createVerifiedResponder(app, app.pool, { role: 'AMBULANCE' });
    const pro1 = await createVerifiedResponder(app, app.pool, { role: 'PROFESSIONAL' });
    const pro2 = await createVerifiedResponder(app, app.pool, { role: 'PROFESSIONAL' });
    const pro3 = await createVerifiedResponder(app, app.pool, { role: 'PROFESSIONAL' });

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/accept`,
          headers: { authorization: `Bearer ${amb.accessToken}` },
        })
      ).statusCode,
    ).toBe(200);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/accept`,
          headers: { authorization: `Bearer ${pro1.accessToken}` },
        })
      ).statusCode,
    ).toBe(200);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/accept`,
          headers: { authorization: `Bearer ${pro2.accessToken}` },
        })
      ).statusCode,
    ).toBe(200);

    const pro3Accept = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/accept`,
      headers: { authorization: `Bearer ${pro3.accessToken}` },
    });
    expect(pro3Accept.statusCode).toBe(409);

    // PATCH incident updates details and increments version (from 1 to 2)
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/incidents/${incidentId}`,
      headers: { authorization: `Bearer ${bystanderToken}` },
      payload: { optionalDetails: { vehicleCount: 2, roadBlocked: true } },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().version).toBe(2);

    // Stale expectedVersion returns 409 STALE_VERSION
    const staleStatus = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/status`,
      headers: { authorization: `Bearer ${amb.accessToken}` },
      payload: { status: 'EN_ROUTE', expectedVersion: 0 },
    });
    expect(staleStatus.statusCode).toBe(409);
    expect(staleStatus.json().code).toBe('STALE_VERSION');
  });

  it('enforces 10-file media presign cap, verified-only responder location, GET /responders/me, advisory locks, and maintenance worker', async () => {
    // 1. Responder profile & unverified location block
    const pendingReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Pending Pro',
        phone: '+919844332211',
        password: 'Password123!',
        role: 'PROFESSIONAL',
        consentLocationShare: true,
        responderProfile: {
          responderType: 'PROFESSIONAL',
          licenseOrCertId: 'PRO-CERT-99',
        },
      },
    });
    expect(pendingReg.statusCode).toBe(201);
    const pendingToken = pendingReg.json().accessToken;

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/responders/me',
      headers: { authorization: `Bearer ${pendingToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().verificationStatus).toBe('PENDING');

    const unverifiedLoc = await app.inject({
      method: 'PUT',
      url: '/api/v1/responders/me/location',
      headers: { authorization: `Bearer ${pendingToken}` },
      payload: { location: { latitude: 12.9716, longitude: 77.5946 } },
    });
    expect(unverifiedLoc.statusCode).toBe(403);

    // 2. 10-file media presign cap
    const incRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9716, longitude: 77.5946 },
        severityEstimate: 'HIGH',
      },
    });
    const { incidentId, bystanderToken } = incRes.json();

    for (let i = 0; i < 10; i++) {
      const p = await app.inject({
        method: 'POST',
        url: `/api/v1/incidents/${incidentId}/media/presign`,
        headers: { authorization: `Bearer ${bystanderToken}` },
        payload: { mediaType: 'IMAGE', mimeType: 'image/png', sizeBytes: 1024 },
      });
      expect(p.statusCode).toBe(201);
    }

    const eleventh = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/media/presign`,
      headers: { authorization: `Bearer ${bystanderToken}` },
      payload: { mediaType: 'IMAGE', mimeType: 'image/png', sizeBytes: 1024 },
    });
    expect(eleventh.statusCode).toBe(409);
    expect(eleventh.json().code).toBe('MEDIA_LIMIT_EXCEEDED');

    // 3. Advisory lock non-blocking contention test
    let innerAttemptAcquired = true;
    const outer = await withAdvisoryLock(
      app.pool,
      LOCK_KEYS.HEARTBEAT_WORKER,
      false,
      async () => {
        const inner = await withAdvisoryLock(
          app.pool,
          LOCK_KEYS.HEARTBEAT_WORKER,
          false,
          async () => 'should-not-run',
        );
        innerAttemptAcquired = inner.acquired;
        return 'held';
      },
    );
    expect(outer).toEqual({ acquired: true, result: 'held' });
    expect(innerAttemptAcquired).toBe(false);

    // 4. Maintenance worker cleans >1h PENDING media & >30d terminal PII only
    await app.pool.query(
      `UPDATE incident_media
       SET created_at = NOW() - INTERVAL '2 hours'
       WHERE incident_id = $1 AND id IN (
         SELECT id FROM incident_media WHERE incident_id = $1 LIMIT 1
       )`,
      [incidentId],
    );

    const oldInc = await app.pool.query<{ id: string }>(
      `INSERT INTO incidents (
         bystander_phone_temp, location, grid_id, status, resolved_at
       )
       VALUES (
         '+919900112233',
         ST_SetSRID(ST_MakePoint(77.5946, 12.9716), 4326)::geography,
         '8861892503fffff',
         'RESOLVED',
         NOW() - INTERVAL '31 days'
       )
       RETURNING id`,
    );

    const maint = await runPeriodicMaintenance(app.pool);
    expect(maint.orphanMediaCleaned).toBe(1);
    expect(maint.piiScrubbed).toBe(1);

    const scrubbed = await app.pool.query<{ bystander_phone_temp: string | null }>(
      'SELECT bystander_phone_temp FROM incidents WHERE id = $1',
      [oldInc.rows[0].id],
    );
    expect(scrubbed.rows[0].bystander_phone_temp).toBeNull();
  });
});
