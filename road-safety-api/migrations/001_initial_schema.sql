CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role VARCHAR(24) NOT NULL CHECK (role IN ('BYSTANDER', 'AMBULANCE', 'PROFESSIONAL', 'ADMIN')),
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) UNIQUE,
  email VARCHAR(255) UNIQUE,
  password_hash TEXT NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  consent_location_share BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS responder_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  responder_type VARCHAR(24) NOT NULL CHECK (responder_type IN ('AMBULANCE', 'PROFESSIONAL')),
  vehicle_number VARCHAR(64),
  license_or_cert_id VARCHAR(128) NOT NULL,
  verification_status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (verification_status IN ('PENDING', 'VERIFIED', 'SUSPENDED')),
  operational_status VARCHAR(32) NOT NULL DEFAULT 'OFFLINE'
    CHECK (operational_status IN (
      'AVAILABLE', 'DISPATCHED', 'EN_ROUTE_TO_SCENE', 'ON_SCENE',
      'TRANSPORTING', 'RETURNING', 'ON_BREAK', 'MAINTENANCE', 'OFFLINE'
    )),
  current_location GEOGRAPHY(Point, 4326),
  current_grid_id VARCHAR(32),
  last_seen_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_responder_location
  ON responder_profiles USING GIST (current_location);
CREATE INDEX IF NOT EXISTS idx_responder_status_grid
  ON responder_profiles (responder_type, operational_status, current_grid_id);

CREATE TABLE IF NOT EXISTS grid_zones (
  grid_id VARCHAR(32) PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  risk_level VARCHAR(16) NOT NULL CHECK (risk_level IN ('HIGH', 'MEDIUM', 'NORMAL')),
  min_ambulances INT NOT NULL DEFAULT 2,
  boundary_geojson JSONB NOT NULL,
  center_point GEOGRAPHY(Point, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bystander_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  bystander_session_hash VARCHAR(128),
  bystander_phone_temp VARCHAR(32),
  location GEOGRAPHY(Point, 4326) NOT NULL,
  grid_id VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'ALERTING',
  severity_estimate VARCHAR(32),
  optional_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_ambulance_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  version INT NOT NULL DEFAULT 0,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at TIMESTAMPTZ,
  arrived_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents (status);
CREATE INDEX IF NOT EXISTS idx_incidents_grid ON incidents (grid_id);
CREATE INDEX IF NOT EXISTS idx_incidents_location ON incidents USING GIST (location);

CREATE TABLE IF NOT EXISTS incident_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  responder_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_role VARCHAR(32) NOT NULL CHECK (assignment_role IN ('PRIMARY_AMBULANCE', 'FIRST_RESPONDER_PRO')),
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CANCELLED', 'COMPLETED')),
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (incident_id, responder_id, status)
);

-- CRITICAL CONCURRENCY GUARD: Physically blocks two active primary ambulances
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_primary_ambulance
  ON incident_assignments (incident_id)
  WHERE assignment_role = 'PRIMARY_AMBULANCE' AND status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS incident_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id UUID NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  storage_key VARCHAR(512) NOT NULL UNIQUE,
  media_type VARCHAR(16) NOT NULL CHECK (media_type IN ('VIDEO', 'IMAGE')),
  mime_type VARCHAR(128) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 104857600),
  upload_status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (upload_status IN ('PENDING', 'UPLOADED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NULL,
  actor_role VARCHAR(32) NOT NULL,
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON audit_logs (target_type, target_id, created_at DESC);
