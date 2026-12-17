import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { MediaService } from '../src/modules/media/mediaService.js';
import {
  createAdminToken,
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

describe('RBAC, Auth Security & Privacy Boundaries', () => {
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
    vi.restoreAllMocks();
    await resetTestData(app.pool);
  });

  afterAll(async () => {
    await app.close();
  });

  it('blocks public ADMIN registration (403) and enforces refresh token rotation with reuse detection', async () => {
    const adminReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Rogue Admin',
        phone: '+919988776655',
        password: 'Password123!',
        role: 'ADMIN',
        consentLocationShare: true,
      },
    });
    expect(adminReg.statusCode).toBe(403);

    const userReg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Token User',
        phone: '+919988776644',
        password: 'Password123!',
        role: 'BYSTANDER',
        consentLocationShare: true,
      },
    });
    expect(userReg.statusCode).toBe(201);
    const firstRefresh = userReg.json().refreshToken;

    // First refresh succeeds and rotates token
    const rotatedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: firstRefresh },
    });
    expect(rotatedRes.statusCode).toBe(200);
    const secondRefresh = rotatedRes.json().refreshToken;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Replaying the old refresh token returns 401 AND revokes the entire token family
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: firstRefresh },
    });
    expect(replayRes.statusCode).toBe(401);

    // The newly rotated token must also be revoked now
    const compromisedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken: secondRefresh },
    });
    expect(compromisedRes.statusCode).toBe(401);
  });

  it('rejects bystander attempting to accept (403), masks data for unassigned ambulances, and validates S3 HeadObject on media confirm', async () => {
    const exactLat = 12.9176123;
    const exactLng = 77.6238456;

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

    // Reject confirm when object does not exist in S3/MinIO
    const verifySpy = vi.spyOn(MediaService.prototype, 'verifyUploadedObject');
    verifySpy.mockResolvedValueOnce({ exists: false, reason: 'OBJECT_NOT_FOUND' });

    const missingConfirm = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/media/confirm`,
      headers: { authorization: `Bearer ${bystanderToken}` },
      payload: { mediaId, uploadStatus: 'UPLOADED' },
    });
    expect(missingConfirm.statusCode).toBe(400);

    // Succeed confirm when object exists in S3/MinIO
    verifySpy.mockResolvedValueOnce({
      exists: true,
      sizeBytes: 2048,
      contentType: 'image/jpeg',
    });

    const confirmRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incidentId}/media/confirm`,
      headers: { authorization: `Bearer ${bystanderToken}` },
      payload: { mediaId, uploadStatus: 'UPLOADED' },
    });
    expect(confirmRes.statusCode).toBe(200);

    // Bystander user cannot accept an incident -> 403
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

    // Unassigned ambulance gets masked location, null bystanderContact, and empty media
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

    // Creator gets exact location, phone, and signed media URL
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

    // Assigned ambulance accepts and then gets exact details + signed media URL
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

  it('allows ADMIN verification & suspension of responders and blocks suspended responders from refreshing or accepting', async () => {
    const admin = await createAdminToken(app, app.pool);

    const regRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Pending Ambulance',
        phone: '+919877665544',
        password: 'Password123!',
        role: 'AMBULANCE',
        consentLocationShare: true,
        responderProfile: {
          responderType: 'AMBULANCE',
          vehicleNumber: 'KA01-PEND',
          licenseOrCertId: 'LIC-PEND-1',
        },
      },
    });
    expect(regRes.statusCode).toBe(201);
    const { user, accessToken, refreshToken } = regRes.json();

    // Admin lists pending responders
    const pendingList = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/responders?verificationStatus=PENDING',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(pendingList.statusCode).toBe(200);
    expect(pendingList.json().items.some((r: any) => r.userId === user.id)).toBe(true);

    // Admin suspends responder
    const suspendRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/responders/${user.id}/verification`,
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { verificationStatus: 'SUSPENDED', reason: 'Expired license' },
    });
    expect(suspendRes.statusCode).toBe(200);

    // Suspended responder cannot refresh token
    const refreshAfterSuspend = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      payload: { refreshToken },
    });
    expect(refreshAfterSuspend.statusCode).toBe(401);

    // Suspended responder cannot accept incident
    const incRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9716, longitude: 77.5946 },
        severityEstimate: 'MEDIUM',
      },
    });
    const acceptSuspended = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${incRes.json().incidentId}/accept`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(acceptSuspended.statusCode).toBe(403);
  });
});
