import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { WsServerEvent } from '@samplewave-51bit/dispatch-core';
import { buildApp } from '../src/app.js';
import {
  resetGridAlertCooldowns,
  runGridReadinessCheck,
} from '../src/modules/grids/gridService.js';
import { sweepStaleResponders } from '../src/workers/heartbeatWorker.js';
import {
  createAdminToken,
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

describe('Incident Lifecycle, Grid Readiness & Heartbeat Worker', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    await setupTestDb();
    app = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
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

  it('syncs incident status transitions with responder operational_status and blocks manual override while assigned', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9176, longitude: 77.6238 },
        severityEstimate: 'HIGH',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { incidentId } = createRes.json();

    const amb = await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
      latitude: 12.9176,
      longitude: 77.6238,
    });

    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/accept`,
      headers: { authorization: `Bearer ${amb.accessToken}` },
    });
    expect(acceptRes.statusCode).toBe(200);

    // Manual override must be blocked while assigned
    const manualOverride = await app.inject({
      method: 'PUT',
      url: '/api/v1/responders/me/status',
      headers: { authorization: `Bearer ${amb.accessToken}` },
      payload: { operationalStatus: 'ON_BREAK' },
    });
    expect(manualOverride.statusCode).toBe(409);

    // Transition to EN_ROUTE -> responder becomes EN_ROUTE_TO_SCENE
    const enRouteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/status`,
      headers: { authorization: `Bearer ${amb.accessToken}` },
      payload: { status: 'EN_ROUTE' },
    });
    expect(enRouteRes.statusCode).toBe(200);
    expect(enRouteRes.json().responderStatus).toBe('EN_ROUTE_TO_SCENE');

    // Transition to ARRIVED_ON_SCENE -> responder becomes ON_SCENE
    const arrivedRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/status`,
      headers: { authorization: `Bearer ${amb.accessToken}` },
      payload: { status: 'ARRIVED_ON_SCENE' },
    });
    expect(arrivedRes.statusCode).toBe(200);
    expect(arrivedRes.json().responderStatus).toBe('ON_SCENE');

    // Transition to RESOLVED -> responder returns to AVAILABLE and assignment COMPLETED
    const resolvedRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/status`,
      headers: { authorization: `Bearer ${amb.accessToken}` },
      payload: { status: 'RESOLVED' },
    });
    expect(resolvedRes.statusCode).toBe(200);
    expect(resolvedRes.json().responderStatus).toBe('AVAILABLE');

    // PATCH on a RESOLVED incident is rejected with 409
    const patchTerminal = await app.inject({
      method: 'PATCH',
      url: `/api/v1/incidents/${incidentId}`,
      headers: { authorization: `Bearer ${createRes.json().bystanderToken}` },
      payload: { severityEstimate: 'CRITICAL' },
    });
    expect(patchTerminal.statusCode).toBe(409);

    // Responder assignments & profile endpoints return expected history
    const myAssignments = await app.inject({
      method: 'GET',
      url: '/api/v1/responders/me/assignments',
      headers: { authorization: `Bearer ${amb.accessToken}` },
    });
    expect(myAssignments.statusCode).toBe(200);
    expect(myAssignments.json().items).toHaveLength(1);
    expect(myAssignments.json().items[0].incidentStatus).toBe('RESOLVED');

    const admin = await createAdminToken(app, app.pool);
    const incidentsList = await app.inject({
      method: 'GET',
      url: '/api/v1/incidents?status=RESOLVED',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(incidentsList.statusCode).toBe(200);
    expect(incidentsList.json().items.some((i: any) => i.id === incidentId)).toBe(true);

    const profileRes = await app.pool.query<{ operational_status: string }>(
      'SELECT operational_status FROM responder_profiles WHERE user_id = $1',
      [amb.userId],
    );
    expect(profileRes.rows[0].operational_status).toBe('AVAILABLE');
  });

  it('marks stale responders (>90s) OFFLINE and emits grid.understaffed when a HIGH grid drops below 2 ambulances', async () => {
    const admin = await createAdminToken(app, app.pool);

    // Seed 2 ambulances in Silk Board Junction (HIGH risk, min_ambulances = 2)
    const amb1 = await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
      latitude: 12.9176,
      longitude: 77.6238,
    });
    await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
      latitude: 12.9176,
      longitude: 77.6238,
    });

    // Coverage endpoint reports Silk Board grid with 2 available ambulances
    const covBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/grids/coverage',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(covBefore.statusCode).toBe(200);
    const silkGridBefore = covBefore
      .json()
      .grids.find((g: any) => g.gridId === amb1.gridId);
    expect(silkGridBefore.availableAmbulances).toBe(2);
    expect(silkGridBefore.isUnderstaffed).toBe(false);

    // Simulate amb1 heartbeat becoming stale (> 90s ago)
    await app.pool.query(
      `UPDATE responder_profiles
       SET last_seen_at = NOW() - INTERVAL '120 seconds'
       WHERE user_id = $1`,
      [amb1.userId],
    );

    const emittedEvents: WsServerEvent[] = [];
    const swept = await sweepStaleResponders(app.pool, (ev) => emittedEvents.push(ev));
    expect(swept).toBe(1);

    const prof = await app.pool.query<{ operational_status: string }>(
      'SELECT operational_status FROM responder_profiles WHERE user_id = $1',
      [amb1.userId],
    );
    expect(prof.rows[0].operational_status).toBe('OFFLINE');

    // Verify grid.understaffed emitted for Silk Board grid
    const understaffedForSilk = emittedEvents.find(
      (e) => e.type === 'grid.understaffed' && e.gridId === amb1.gridId,
    );
    expect(understaffedForSilk).toBeDefined();
    if (understaffedForSilk && understaffedForSilk.type === 'grid.understaffed') {
      expect(understaffedForSilk.availableAmbulances).toBe(1);
      expect(understaffedForSilk.minRequired).toBe(2);
    }

    // Verify cooldown deduplicates immediate repeat, then emits after cooldown reset
    const dedupEvents: WsServerEvent[] = [];
    await runGridReadinessCheck(app.pool, (ev) => dedupEvents.push(ev));
    expect(dedupEvents.some((e) => e.type === 'grid.understaffed')).toBe(false);

    resetGridAlertCooldowns();
    const directEvents: WsServerEvent[] = [];
    await runGridReadinessCheck(app.pool, (ev) => directEvents.push(ev));
    expect(directEvents.some((e) => e.type === 'grid.understaffed')).toBe(true);
  });
});
