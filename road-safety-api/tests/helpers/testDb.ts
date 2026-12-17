import crypto from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { getGridId } from '@samplewave-51bit/dispatch-core';
import { runMigrations } from '../../scripts/migrate.js';
import { runSeed } from '../../scripts/seed.js';
import { resetGridAlertCooldowns } from '../../src/modules/grids/gridService.js';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://roadsafety:roadsafety_test_password@localhost:5433/roadsafety_test';

export async function setupTestDb(): Promise<void> {
  await runMigrations(TEST_DB_URL);
  await runSeed(TEST_DB_URL);
}

export async function resetTestData(pool: Pool): Promise<void> {
  resetGridAlertCooldowns();
  await pool.query(`
    TRUNCATE TABLE
      refresh_tokens,
      audit_logs,
      incident_media,
      incident_assignments,
      incidents,
      responder_profiles,
      users
    RESTART IDENTITY CASCADE;
  `);
}

export async function createVerifiedResponder(
  app: FastifyInstance,
  pool: Pool,
  opts: {
    role?: 'AMBULANCE' | 'PROFESSIONAL';
    name?: string;
    phone?: string;
    latitude?: number;
    longitude?: number;
    operationalStatus?: string;
  } = {},
): Promise<{ userId: string; accessToken: string; refreshToken: string; gridId: string }> {
  const role = opts.role ?? 'AMBULANCE';
  const suffix = crypto.randomInt(100000, 999999);
  const phone = opts.phone ?? `+9198${suffix}${crypto.randomInt(10, 99)}`;
  const latitude = opts.latitude ?? 12.9176;
  const longitude = opts.longitude ?? 77.6238;
  const gridId = getGridId({ latitude, longitude });

  const regRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: {
      name: opts.name ?? `Responder ${suffix}`,
      phone,
      email: `resp-${suffix}-${crypto.randomUUID().slice(0, 6)}@test.local`,
      password: 'Password123!',
      role,
      consentLocationShare: true,
      responderProfile: {
        responderType: role,
        vehicleNumber: role === 'AMBULANCE' ? `KA01-${suffix}` : undefined,
        licenseOrCertId: `CERT-${suffix}`,
      },
    },
  });

  if (regRes.statusCode !== 201) {
    throw new Error(`Failed to register responder: ${regRes.body}`);
  }

  const body = regRes.json();
  const userId: string = body.user.id;

  await pool.query(`UPDATE users SET is_verified = TRUE WHERE id = $1`, [userId]);
  await pool.query(
    `UPDATE responder_profiles
     SET verification_status = 'VERIFIED',
         operational_status = $2,
         current_location = ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography,
         current_grid_id = $5,
         last_seen_at = NOW()
     WHERE user_id = $1`,
    [userId, opts.operationalStatus ?? 'AVAILABLE', longitude, latitude, gridId],
  );

  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { phoneOrEmail: phone, password: 'Password123!' },
  });

  return {
    userId,
    accessToken: loginRes.json().accessToken,
    refreshToken: loginRes.json().refreshToken,
    gridId,
  };
}

export async function createAdminToken(
  app: FastifyInstance,
  pool: Pool,
): Promise<{ userId: string; accessToken: string }> {
  const suffix = crypto.randomInt(100000, 999999);
  const phone = `+9197${suffix}${crypto.randomInt(10, 99)}`;
  const passwordHash = await argon2.hash('AdminPassword123!');

  const ins = await pool.query<{ id: string }>(
    `INSERT INTO users (role, name, phone, email, password_hash, is_verified, consent_location_share)
     VALUES ('ADMIN', 'Test Admin', $1, $2, $3, TRUE, TRUE)
     RETURNING id`,
    [phone, `admin-${suffix}@test.local`, passwordHash],
  );

  const userId = ins.rows[0].id;
  const accessToken = app.signAccessToken({
    sub: userId,
    role: 'ADMIN',
    isVerified: true,
  });

  return {
    userId,
    accessToken,
  };
}
