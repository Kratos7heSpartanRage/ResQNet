-- Partial GIST index for live dispatch allocation
CREATE INDEX IF NOT EXISTS idx_responder_allocatable_geo
  ON responder_profiles USING GIST (current_location)
  WHERE verification_status = 'VERIFIED'
    AND operational_status = 'AVAILABLE'
    AND current_location IS NOT NULL;

-- Media lookup index for GET /api/v1/incidents/:id
CREATE INDEX IF NOT EXISTS idx_incident_media_incident_id
  ON incident_media (incident_id);

-- Active-assignment rejoin index for mobile WS reconnect storms
CREATE INDEX IF NOT EXISTS idx_assignments_responder_active
  ON incident_assignments (responder_id)
  WHERE status = 'ACTIVE';
