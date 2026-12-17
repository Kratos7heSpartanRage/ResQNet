-- 1. Enforce valid incident states at the DB layer (matching dispatch-core IncidentStatusSchema)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_incidents_status'
  ) THEN
    ALTER TABLE incidents
      ADD CONSTRAINT chk_incidents_status
      CHECK (status IN (
        'REPORTED', 'ALERTING', 'DISPATCHED', 'EN_ROUTE',
        'ARRIVED_ON_SCENE', 'TRANSPORTING', 'RESOLVED', 'CANCELLED', 'FALSE_ALARM'
      ));
  END IF;
END $$;

-- 2. Missing hot-path indexes identified in audit
CREATE INDEX IF NOT EXISTS idx_assignments_responder_status
  ON incident_assignments (responder_id, status);

CREATE INDEX IF NOT EXISTS idx_incidents_reported_at_desc
  ON incidents (reported_at DESC);

CREATE INDEX IF NOT EXISTS idx_incidents_bystander_user
  ON incidents (bystander_user_id)
  WHERE bystander_user_id IS NOT NULL;

-- 3. Refresh token family table for rotation + reuse detection
CREATE TABLE IF NOT EXISTS refresh_tokens (
  jti UUID PRIMARY KEY,
  family_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  replaced_by_jti UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family ON refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens (user_id);
