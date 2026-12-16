import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AcceptIncidentResponseSchema,
  AuthResponseSchema,
  CreateIncidentResponseSchema,
  GridCoverageResponseSchema,
  IncidentDetailResponseSchema,
  PresignMediaResponseSchema,
} from '@samplewave-51bit/dispatch-core';
import { buildApp } from '../src/app.js';
import {
  createAdminToken,
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

describe('dispatch-core Zod contract validation', () => {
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

  it('validates auth, incident, accept, presign, and grid coverage responses against dispatch-core schemas', async () => {
    const regRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        name: 'Contract User',
        phone: '+919911223344',
        password: 'Password123!',
        role: 'BYSTANDER',
        consentLocationShare: true,
      },
    });
    expect(regRes.statusCode).toBe(201);
    expect(() => AuthResponseSchema.parse(regRes.json())).not.toThrow();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9716, longitude: 77.5946 },
        severityEstimate: 'MEDIUM',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = CreateIncidentResponseSchema.parse(createRes.json());

    const presignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${created.incidentId}/media/presign`,
      headers: { authorization: `Bearer ${created.bystanderToken}` },
      payload: {
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        sizeBytes: 1024 * 512,
      },
    });
    expect(presignRes.statusCode).toBe(201);
    expect(() => PresignMediaResponseSchema.parse(presignRes.json())).not.toThrow();

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/incidents/${created.incidentId}`,
      headers: { authorization: `Bearer ${created.bystanderToken}` },
    });
    expect(detailRes.statusCode).toBe(200);
    expect(() => IncidentDetailResponseSchema.parse(detailRes.json())).not.toThrow();

    const amb = await createVerifiedResponder(app, app.pool, {
      role: 'AMBULANCE',
    });
    const acceptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/incidents/${created.incidentId}/accept`,
      headers: { authorization: `Bearer ${amb.accessToken}` },
    });
    expect(acceptRes.statusCode).toBe(200);
    expect(() => AcceptIncidentResponseSchema.parse(acceptRes.json())).not.toThrow();

    const admin = await createAdminToken(app, app.pool);
    const coverageRes = await app.inject({
      method: 'GET',
      url: '/api/v1/grids/coverage',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(coverageRes.statusCode).toBe(200);
    expect(() => GridCoverageResponseSchema.parse(coverageRes.json())).not.toThrow();
  });
});
