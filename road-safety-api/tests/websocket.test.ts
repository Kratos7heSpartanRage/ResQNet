import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { resetGridAlertCooldowns } from '../src/modules/grids/gridService.js';
import { sweepStaleResponders } from '../src/workers/heartbeatWorker.js';
import {
  createAdminToken,
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

function connectWs(
  baseUrl: string,
  token?: string,
  useQueryParam = false,
): Promise<{ ws: WebSocket; messages: any[] }> {
  return new Promise((resolve, reject) => {
    const url = useQueryParam && token ? `${baseUrl}?token=${token}` : baseUrl;
    const ws = token && !useQueryParam
      ? new WebSocket(url, ['bearer', token])
      : new WebSocket(url);

    const messages: any[] = [];
    ws.on('message', (data) => {
      try {
        messages.push(JSON.parse(data.toString()));
      } catch {
        // ignore non-json
      }
    });

    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', (err) => reject(err));
  });
}

function waitForEvent(
  messages: any[],
  predicate: (m: any) => boolean,
  timeoutMs = 3000,
): Promise<any> {
  const existing = messages.find(predicate);
  if (existing) return Promise.resolve(existing);

  return new Promise((resolve, reject) => {
    const start = Date.now();
    const iv = setInterval(() => {
      const match = messages.find(predicate);
      if (match) {
        clearInterval(iv);
        resolve(match);
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(iv);
        reject(new Error(`Timed out waiting for WS event. Received: ${JSON.stringify(messages)}`));
      }
    }, 25);
  });
}

describe('Live WebSocket Gateway End-to-End Integration', () => {
  let app: FastifyInstance;
  let wsUrl: string;

  beforeAll(async () => {
    await setupTestDb();
    app = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
      },
    });
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    wsUrl = address.replace('http://', 'ws://') + '/ws';
  });

  beforeEach(async () => {
    await resetTestData(app.pool);
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects unauthenticated and legacy ?token= query connections with close code 4001', async () => {
    const admin = await createAdminToken(app, app.pool);

    const closeCodeNoToken = await new Promise<number>((resolve) => {
      const ws = new WebSocket(wsUrl);
      ws.once('close', (code) => resolve(code));
    });
    expect(closeCodeNoToken).toBe(4001);

    const closeCodeQueryToken = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${wsUrl}?token=${admin.accessToken}`);
      ws.once('close', (code) => resolve(code));
    });
    expect(closeCodeQueryToken).toBe(4001);
  });

  it('delivers incident.alert, incident.claimed, responder.location, incident.updated, and grid.understaffed across live WS rooms', async () => {
    const admin = await createAdminToken(app, app.pool);
    const amb1 = await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
      latitude: 12.9176,
      longitude: 77.6238,
    });
    const amb2 = await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
      latitude: 12.9176,
      longitude: 77.6238,
    });

    const adminConn = await connectWs(wsUrl, admin.accessToken);
    const amb1Conn = await connectWs(wsUrl, amb1.accessToken);

    try {
      // 1. Anonymous bystander reports incident near Silk Board Junction
      const exactLat = 12.9176543;
      const exactLng = 77.6238543;
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/incidents',
        payload: {
          location: { latitude: exactLat, longitude: exactLng },
          severityEstimate: 'CRITICAL',
          bystanderPhoneTemp: '+919876543210',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const { incidentId, bystanderToken } = createRes.json();

      // 2. Ambulance receives masked incident.alert over WS
      const alertMsg = await waitForEvent(
        amb1Conn.messages,
        (m) => m.type === 'incident.alert' && m.incidentId === incidentId,
      );
      expect(alertMsg.approximateLocation.latitude).not.toBe(exactLat);
      expect(JSON.stringify(alertMsg)).not.toContain('+919876543210');

      // 3. Bystander connects with bystanderToken to incident room
      const bystanderConn = await connectWs(wsUrl, bystanderToken);
      try {
        // 4. Ambulance accepts -> bystander receives incident.claimed
        const acceptRes = await app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/accept`,
          headers: { authorization: `Bearer ${amb1.accessToken}` },
        });
        expect(acceptRes.statusCode).toBe(200);

        const claimedMsg = await waitForEvent(
          bystanderConn.messages,
          (m) => m.type === 'incident.claimed' && m.incidentId === incidentId,
        );
        expect(claimedMsg.claimedByRole).toBe('PRIMARY_AMBULANCE');

        // 5. Ambulance sends responder.heartbeat over WS -> bystander receives responder.location
        amb1Conn.ws.send(
          JSON.stringify({
            type: 'responder.heartbeat',
            location: { latitude: 12.918, longitude: 77.624 },
          }),
        );
        const locMsg = await waitForEvent(
          bystanderConn.messages,
          (m) => m.type === 'responder.location' && m.responderId === amb1.userId,
        );
        expect(locMsg.location.latitude).toBeCloseTo(12.918, 4);

        // 6. Ambulance updates status -> bystander receives incident.updated
        const statusRes = await app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/status`,
          headers: { authorization: `Bearer ${amb1.accessToken}` },
          payload: { status: 'EN_ROUTE' },
        });
        expect(statusRes.statusCode).toBe(200);

        const updatedMsg = await waitForEvent(
          bystanderConn.messages,
          (m) => m.type === 'incident.updated' && m.status === 'EN_ROUTE',
        );
        expect(updatedMsg.incidentId).toBe(incidentId);

        // 7. amb1 accepting already dropped Silk Board from 2 -> 1 available ambulance
        const firstUnderstaffed = await waitForEvent(
          adminConn.messages,
          (m) => m.type === 'grid.understaffed' && m.gridId === amb1.gridId && m.availableAmbulances === 1,
        );
        expect(firstUnderstaffed.availableAmbulances).toBe(1);

        // 8. Reset cooldown & make amb2 stale -> sweepStaleResponders emits grid.understaffed (0 available)
        resetGridAlertCooldowns();
        await app.pool.query(
          `UPDATE responder_profiles SET last_seen_at = NOW() - INTERVAL '120 seconds' WHERE user_id = $1`,
          [amb2.userId],
        );
        await sweepStaleResponders(app.pool, app.wsGateway.emitToOps);

        const zeroUnderstaffed = await waitForEvent(
          adminConn.messages,
          (m) => m.type === 'grid.understaffed' && m.gridId === amb1.gridId && m.availableAmbulances === 0,
        );
        expect(zeroUnderstaffed.availableAmbulances).toBe(0);
      } finally {
        bystanderConn.ws.close();
      }
    } finally {
      adminConn.ws.close();
      amb1Conn.ws.close();
    }
  });
});
