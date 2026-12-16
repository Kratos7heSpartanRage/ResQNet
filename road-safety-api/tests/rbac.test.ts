import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import {
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

describe('RBAC & Privacy Boundaries', () => {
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

  it('rejects bystander attempting to accept an incident (403) and masks sensitive data for unassigned ambulances', async () => {
    const exactLat = 12.9176123;
    const exactLng = 77.6238456;

    // 1. Anonymous bystander creates an incident
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: exactLat, longitude: exactLng },
        severityEstimate: 'HIGH',
        bystanderPhoneTemp: '+919876543210',
        consentContactShare: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { incidentId, bystanderToken } = createRes.json();

    // 2. Upload & confirm media as creator
    const presignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/media/presign`,
      headers: { authorization: `Bearer ${bystanderToken}` },
      payload: {
        mediaType: 'IMAGE',
        mimeType: 'image/jpeg',
        sizeBytes: 2048,
      },
    });
    expect(presignRes.statusCode).toBe(201);
    const { mediaId } = presignRes.json();

    const confirmRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/media/confirm`,
      headers: { authorization: `Bearer ${bystanderToken}` },
      payload: { mediaId, uploadStatus: 'UPLOADED' },
    });
    expect(confirmRes.statusCode).toBe(200);

    // 3. Bystander user cannot accept an incident -> 403
    const bystanderUserReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Bystander User',
        phone: '+919800001111',
        password: 'Password123!',
        role: 'BYSTANDER',
        consentLocationShare: true,
      },
    });
    expect(bystanderUserReg.statusCode).toBe(201);
    const bystanderUserToken = bystanderUserReg.json().accessToken;

    const acceptAsBystander = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/accept`,
      headers: { authorization: `Bearer ${bystanderUserToken}` },
    });
    expect(acceptAsBystander.statusCode).toBe(403);

    // 4. Unassigned ambulance gets masked location, null bystanderContact, and empty media
    const unassignedAmb = await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
      name: 'Unassigned Ambulance',
    });
    const unassignedView = await app.inject({
      method: 'GET',
      url: `/api/v1/incidents/${incidentId}`,
      headers: { authorization: `Bearer ${unassignedAmb.accessToken}` },
    });
    expect(unassignedView.statusCode).toBe(200);
    const maskedBody = unassignedView.json();
    expect(maskedBody.bystanderContact).toBeNull();
    expect(maskedBody.media).toEqual([]);
    expect(maskedBody.location.latitude).not.toBe(exactLat);

    // 5. Creator gets exact location, phone, and signed media URL
    const creatorView = await app.inject({
      method: 'GET',
      url: `/api/v1/incidents/${incidentId}`,
      headers: { authorization: `Bearer ${bystanderToken}` },
    });
    expect(creatorView.statusCode).toBe(200);
    const creatorBody = creatorView.json();
    expect(creatorBody.location.latitude).toBeCloseTo(exactLat, 5);
    expect(creatorBody.bystanderContact?.phone).toBe('+919876543210');
    expect(creatorBody.media).toHaveLength(1);
    expect(creatorBody.media[0].signedReadUrl).toContain('http');

    // 6. Assigned ambulance accepts and then gets exact details + signed media URL
    const assignedAmb = await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
      name: 'Assigned Ambulance',
    });
    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/accept`,
      headers: { authorization: `Bearer ${assignedAmb.accessToken}` },
    });
    expect(acceptRes.statusCode).toBe(200);

    const assignedView = await app.inject({
      method: 'GET',
      url: `/api/v1/incidents/${incidentId}`,
      headers: { authorization: `Bearer ${assignedAmb.accessToken}` },
    });
    expect(assignedView.statusCode).toBe(200);
    const assignedBody = assignedView.json();
    expect(assignedBody.location.latitude).toBeCloseTo(exactLat, 5);
    expect(assignedBody.bystanderContact?.phone).toBe('+919876543210');
    expect(assignedBody.media).toHaveLength(1);
    expect(assignedBody.media[0].signedReadUrl).toContain('http');
  });
});
