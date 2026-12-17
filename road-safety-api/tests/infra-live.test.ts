import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import {
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

const hasLiveInfra = Boolean(process.env.REDIS_URL && process.env.S3_ENDPOINT);

function connectWs(baseUrl: string, token: string): Promise<{ ws: WebSocket; messages: any[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(baseUrl, ['bearer', token]);
    const messages: any[] = [];
    ws.on('message', (data) => {
      try {
        messages.push(JSON.parse(data.toString()));
      } catch {
        // ignore non-json
      }
    });
    ws.once('open', () => {
      setTimeout(() => resolve({ ws, messages }), 50);
    });
    ws.once('error', (err) => reject(err));
  });
}

function waitForEvent(
  messages: any[],
  predicate: (m: any) => boolean,
  timeoutMs = 5000,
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

describe.skipIf(!hasLiveInfra)('Live External Infrastructure (Redis Pub/Sub, BullMQ, MinIO S3, /ready & 429)', () => {
  const bucket = process.env.S3_BUCKET || 'incident-media';
  const s3Endpoint = process.env.S3_ENDPOINT!;

  beforeAll(async () => {
    if (!hasLiveInfra) return;
    await setupTestDb();

    const s3 = new S3Client({
      region: process.env.S3_REGION || 'ap-south-1',
      endpoint: s3Endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY || 'minioadmin',
        secretAccessKey: process.env.S3_SECRET_KEY || 'minioadmin_dev_password',
      },
    });

    try {
      await s3.send(new CreateBucketCommand({ Bucket: bucket }));
    } catch (err: any) {
      const code = err?.name || err?.Code;
      if (code !== 'BucketAlreadyOwnedByYou' && code !== 'BucketAlreadyExists') {
        throw err;
      }
    }
  });

  it('fans out WebSocket incident.claimed across two independent Fastify replicas via Redis pub/sub', async () => {
    const appA = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
      },
      enableLiveInfraInTest: true,
    });
    const appB = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
      },
      enableLiveInfraInTest: true,
    });

    try {
      await resetTestData(appA.pool);
      const addrA = await appA.listen({ port: 0, host: '127.0.0.1' });
      await appB.listen({ port: 0, host: '127.0.0.1' });
      const wsUrlA = addrA.replace('http://', 'ws://') + '/ws';

      const amb = await createVerifiedResponder(appB, appB.pool, { role: 'AMBULANCE' });

      const createRes = await appA.inject({
        method: 'POST',
        url: '/api/v1/incidents',
        payload: {
          location: { latitude: 12.9176, longitude: 77.6238 },
          severityEstimate: 'HIGH',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const { incidentId, bystanderToken } = createRes.json();

      // Bystander socket connected ONLY to appA
      const bystanderConn = await connectWs(wsUrlA, bystanderToken);
      try {
        // Ambulance accepts on appB -> must broadcast via Redis pub/sub to appA
        const acceptRes = await appB.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/accept`,
          headers: { authorization: `Bearer ${amb.accessToken}` },
        });
        expect(acceptRes.statusCode).toBe(200);

        const claimedMsg = await waitForEvent(
          bystanderConn.messages,
          (m) => m.type === 'incident.claimed' && m.incidentId === incidentId,
        );
        expect(claimedMsg.claimedByRole).toBe('PRIMARY_AMBULANCE');
      } finally {
        bystanderConn.ws.close();
      }
    } finally {
      await appA.close();
      await appB.close();
    }
  });

  it('executes delayed BullMQ Wave 1 escalation jobs and cancels pending BullMQ jobs on immediate accept', async () => {
    const app = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
      },
      enableLiveInfraInTest: true,
      escalationDelaysMs: [300, 1200],
    });

    try {
      await resetTestData(app.pool);
      const addr = await app.listen({ port: 0, host: '127.0.0.1' });
      const wsUrl = addr.replace('http://', 'ws://') + '/ws';

      const amb = await createVerifiedResponder(app, app.pool, {
        role: 'AMBULANCE',
        latitude: 12.9176,
        longitude: 77.6238,
      });
      const ambConn = await connectWs(wsUrl, amb.accessToken);

      try {
        // 1. Unclaimed incident -> BullMQ fires Wave 1 after ~300ms
        const inc1 = await app.inject({
          method: 'POST',
          url: '/api/v1/incidents',
          payload: {
            location: { latitude: 12.9176, longitude: 77.6238 },
            severityEstimate: 'CRITICAL',
          },
        });
        expect(inc1.statusCode).toBe(201);
        const inc1Id = inc1.json().incidentId;

        const wave1Alert = await waitForEvent(
          ambConn.messages,
          (m) => m.type === 'incident.alert' && m.incidentId === inc1Id && m.wave === 1,
          5000,
        );
        expect(wave1Alert.wave).toBe(1);

        // 2. Immediately accepted incident -> clearIncident removes BullMQ delayed job
        const inc2 = await app.inject({
          method: 'POST',
          url: '/api/v1/incidents',
          payload: {
            location: { latitude: 12.9176, longitude: 77.6238 },
            severityEstimate: 'MEDIUM',
          },
        });
        expect(inc2.statusCode).toBe(201);
        const inc2Id = inc2.json().incidentId;

        const accept2 = await app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${inc2Id}/accept`,
          headers: { authorization: `Bearer ${amb.accessToken}` },
        });
        expect(accept2.statusCode).toBe(200);

        await new Promise((r) => setTimeout(r, 700));
        const cancelledWave1 = ambConn.messages.find(
          (m) => m.type === 'incident.alert' && m.incidentId === inc2Id && m.wave === 1,
        );
        expect(cancelledWave1).toBeUndefined();
      } finally {
        ambConn.ws.close();
      }
    } finally {
      await app.close();
    }
  });

  it('uploads real JPEG bytes to private MinIO via presigned PUT, blocks unsigned GET (403), confirms via HeadObject, and reads via signed GET', async () => {
    const app = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
      },
      enableLiveInfraInTest: true,
    });

    try {
      await resetTestData(app.pool);
      await app.ready();

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/incidents',
        payload: {
          location: { latitude: 12.9716, longitude: 77.5946 },
          severityEstimate: 'HIGH',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const { incidentId, bystanderToken } = createRes.json();

      const jpegBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

      const presignRes = await app.inject({
        method: 'POST',
        url: `/api/v1/incidents/${incidentId}/media/presign`,
        headers: { authorization: `Bearer ${bystanderToken}` },
        payload: {
          mediaType: 'IMAGE',
          mimeType: 'image/jpeg',
          sizeBytes: jpegBytes.byteLength,
        },
      });
      expect(presignRes.statusCode).toBe(201);
      const { mediaId, uploadUrl, storageKey } = presignRes.json();

      // Upload directly to MinIO via presigned PUT
      const putResp = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': 'image/jpeg' },
        body: jpegBytes,
      });
      expect(putResp.status).toBe(200);

      // Direct unsigned GET against private MinIO bucket must fail with 403
      const unsignedResp = await fetch(`${s3Endpoint}/${bucket}/${storageKey}`);
      expect(unsignedResp.status).toBe(403);

      // Confirm triggers real HeadObjectCommand against MinIO
      const confirmRes = await app.inject({
        method: 'POST',
        url: `/api/v1/incidents/${incidentId}/media/confirm`,
        headers: { authorization: `Bearer ${bystanderToken}` },
        payload: { mediaId, uploadStatus: 'UPLOADED' },
      });
      expect(confirmRes.statusCode).toBe(200);

      // Fetch authorized incident detail and verify signed GET URL returns exact uploaded bytes
      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/v1/incidents/${incidentId}`,
        headers: { authorization: `Bearer ${bystanderToken}` },
      });
      expect(detailRes.statusCode).toBe(200);
      const signedUrl = detailRes.json().media[0].signedReadUrl;
      const getResp = await fetch(signedUrl);
      expect(getResp.status).toBe(200);
      const downloaded = new Uint8Array(await getResp.arrayBuffer());
      expect(Array.from(downloaded)).toEqual(Array.from(jpegBytes));
    } finally {
      await app.close();
    }
  });

  it('passes deep /ready (Postgres + Redis + MinIO) and enforces 429 rate limiting over Redis', async () => {
    const app = await buildApp({
      envOverrides: {
        NODE_ENV: 'test',
        TEST_DATABASE_URL: TEST_DB_URL,
      },
      enableLiveInfraInTest: true,
      rateLimitMaxOverride: 3,
    });

    try {
      await resetTestData(app.pool);
      await app.ready();

      const readyRes = await app.inject({ method: 'GET', url: '/ready' });
      expect(readyRes.statusCode).toBe(200);
      expect(readyRes.json()).toEqual({
        status: 'ready',
        checks: {
          database: 'connected',
          redis: 'connected',
          storage: 'connected',
        },
      });

      for (let i = 0; i < 3; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          remoteAddress: '203.0.113.77',
          payload: { phoneOrEmail: '+919900009999', password: 'WrongPassword1!' },
        });
        expect(res.statusCode).toBe(401);
      }

      const throttled = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: '203.0.113.77',
        payload: { phoneOrEmail: '+919900009999', password: 'WrongPassword1!' },
      });
      expect(throttled.statusCode).toBe(429);
      expect(throttled.json().code).toBe('RATE_LIMITED');
    } finally {
      await app.close();
    }
  });
});
