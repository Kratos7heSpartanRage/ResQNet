import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import {
  createVerifiedResponder,
  resetTestData,
  setupTestDb,
  TEST_DB_URL,
} from './helpers/testDb.js';

describe('POST /api/v1/incidents/:id/accept concurrency guard', () => {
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

  it('allows exactly 1 of 10 parallel ambulance accept requests to win (200) and rejects 9 with 409', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/incidents',
      payload: {
        location: { latitude: 12.9716, longitude: 77.5946 },
        severityEstimate: 'CRITICAL',
        bystanderPhoneTemp: '+919876543210',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { incidentId } = createRes.json();

    const ambulanceTokens: string[] = [];
    for (let i = 0; i < 10; i++) {
      const amb = await createVerifiedResponder(app, app.pool, {
        role: 'AMBULANCE',
        name: `Ambulance-${i}`,
      });
      ambulanceTokens.push(amb.accessToken);
    }

    const responses = await Promise.all(
      ambulanceTokens.map((token) =>
        app.inject({
          method: 'POST',
          url: `/api/v1/incidents/${incidentId}/accept`,
          headers: { authorization: `Bearer ${token}` },
        }),
      ),
    );

    const winners = responses.filter((r) => r.statusCode === 200);
    const conflicts = responses.filter((r) => r.statusCode === 409);

    expect(winners).toHaveLength(1);
    expect(conflicts).toHaveLength(9);

    for (const conflict of conflicts) {
      expect(conflict.json().code).toBe('CONFLICT_ALREADY_CLAIMED');
    }

    const dbAssignments = await app.pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM incident_assignments
       WHERE incident_id = $1
         AND assignment_role = 'PRIMARY_AMBULANCE'
         AND status = 'ACTIVE'`,
      [incidentId],
    );
    expect(dbAssignments.rows[0].count).toBe(1);
  });
});
