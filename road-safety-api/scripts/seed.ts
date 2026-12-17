import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { Pool } from 'pg';
import {
  getBengaluruSeedGrids,
  getGridBoundary,
  getGridCenter,
} from '@samplewave-51bit/dispatch-core';

const __filename = fileURLToPath(import.meta.url);

export async function runSeed(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const grids = getBengaluruSeedGrids();
    for (const grid of grids) {
      const center = getGridCenter(grid.gridId);
      const boundary = getGridBoundary(grid.gridId);

      await client.query(
        `INSERT INTO grid_zones (grid_id, name, risk_level, min_ambulances, boundary_geojson, center_point)
         VALUES ($1, $2, $3, $4, $5::jsonb, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography)
         ON CONFLICT (grid_id) DO UPDATE
         SET name = EXCLUDED.name,
             risk_level = EXCLUDED.risk_level,
             min_ambulances = EXCLUDED.min_ambulances,
             boundary_geojson = EXCLUDED.boundary_geojson,
             center_point = EXCLUDED.center_point`,
        [
          grid.gridId,
          grid.name ?? grid.gridId,
          grid.riskLevel,
          grid.minAmbulances,
          JSON.stringify(boundary),
          center.longitude,
          center.latitude,
        ],
      );
    }

    const adminPasswordHash = await argon2.hash(
      process.env.SEED_ADMIN_PASSWORD || 'Admin@RoadSafety123!',
    );

    await client.query(
      `INSERT INTO users (role, name, phone, email, password_hash, is_verified, consent_location_share)
       VALUES ('ADMIN', 'Operations Admin', '+919900000001', 'admin@roadsafety.local', $1, TRUE, TRUE)
       ON CONFLICT (phone) DO NOTHING`,
      [adminPasswordHash],
    );

    if (process.env.NODE_ENV !== 'production' && grids.length > 0) {
      const demoPasswordHash = await argon2.hash(
        process.env.SEED_DEMO_PASSWORD || 'Responder@123!',
      );
      const firstGrid = grids[0];
      const firstCenter = getGridCenter(firstGrid.gridId);

      const ambRes = await client.query<{ id: string }>(
        `INSERT INTO users (role, name, phone, email, password_hash, is_verified, consent_location_share)
         VALUES ('AMBULANCE', 'Demo Ambulance 01', '+919900000002', 'amb1@roadsafety.local', $1, TRUE, TRUE)
         ON CONFLICT (phone) DO NOTHING
         RETURNING id`,
        [demoPasswordHash],
      );
      if ((ambRes.rowCount ?? 0) > 0) {
        await client.query(
          `INSERT INTO responder_profiles (
             user_id, responder_type, vehicle_number, license_or_cert_id,
             verification_status, operational_status, current_location, current_grid_id, last_seen_at
           )
           VALUES (
             $1, 'AMBULANCE', 'KA-01-EM-0001', 'AMB-LIC-001',
             'VERIFIED', 'AVAILABLE',
             ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, $4, NOW()
           )
           ON CONFLICT (user_id) DO NOTHING`,
          [ambRes.rows[0].id, firstCenter.longitude, firstCenter.latitude, firstGrid.gridId],
        );
      }

      const proRes = await client.query<{ id: string }>(
        `INSERT INTO users (role, name, phone, email, password_hash, is_verified, consent_location_share)
         VALUES ('PROFESSIONAL', 'Demo First Responder 01', '+919900000003', 'pro1@roadsafety.local', $1, TRUE, TRUE)
         ON CONFLICT (phone) DO NOTHING
         RETURNING id`,
        [demoPasswordHash],
      );
      if ((proRes.rowCount ?? 0) > 0) {
        await client.query(
          `INSERT INTO responder_profiles (
             user_id, responder_type, vehicle_number, license_or_cert_id,
             verification_status, operational_status, current_location, current_grid_id, last_seen_at
           )
           VALUES (
             $1, 'PROFESSIONAL', NULL, 'PRO-CERT-001',
             'VERIFIED', 'AVAILABLE',
             ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, $4, NOW()
           )
           ON CONFLICT (user_id) DO NOTHING`,
          [proRes.rows[0].id, firstCenter.longitude, firstCenter.latitude, firstGrid.gridId],
        );
      }
    }

    await client.query('COMMIT');
    await client.query('ANALYZE responder_profiles; ANALYZE incidents; ANALYZE incident_media;');
    console.log(`Seeded ${grids.length} Bengaluru grid zones and default admin.`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  runSeed(dbUrl)
    .then(() => {
      console.log('Seed complete.');
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
