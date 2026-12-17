-- Enforce valid severity_estimate values at the DB layer (matching dispatch-core SeverityEstimateSchema)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_incidents_severity_estimate'
  ) THEN
    ALTER TABLE incidents
      ADD CONSTRAINT chk_incidents_severity_estimate
      CHECK (
        severity_estimate IS NULL
        OR severity_estimate IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'UNKNOWN')
      );
  END IF;
END $$;

