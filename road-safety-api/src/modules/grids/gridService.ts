import type { Pool } from 'pg';
import {
  evaluateGridReadiness,
  type GridReadinessReport,
  type GridResponderSnapshot,
  type GridRiskLevel,
  type GridZoneConfig,
  type OperationalStatus,
  type ResponderType,
  type WsServerEvent,
} from '@samplewave-51bit/dispatch-core';

export async function getGridReadinessReport(pool: Pool): Promise<GridReadinessReport[]> {
  const [zonesRes, respondersRes] = await Promise.all([
    pool.query<{
      grid_id: string;
      name: string;
      risk_level: GridRiskLevel;
      min_ambulances: number;
    }>('SELECT grid_id, name, risk_level, min_ambulances FROM grid_zones ORDER BY grid_id'),
    pool.query<{
      responder_type: ResponderType;
      operational_status: OperationalStatus;
      current_grid_id: string | null;
    }>(
      `SELECT responder_type, operational_status, current_grid_id
       FROM responder_profiles
       WHERE verification_status = 'VERIFIED'`,
    ),
  ]);

  const zones: GridZoneConfig[] = zonesRes.rows.map((row) => ({
    gridId: row.grid_id,
    name: row.name,
    riskLevel: row.risk_level,
    minAmbulances: row.min_ambulances,
  }));

  const responders: GridResponderSnapshot[] = respondersRes.rows.map((row) => ({
    responderType: row.responder_type,
    operationalStatus: row.operational_status,
    currentGridId: row.current_grid_id,
  }));

  return evaluateGridReadiness(zones, responders);
}

export async function runGridReadinessCheck(
  pool: Pool,
  emitToOps: (event: WsServerEvent) => void,
): Promise<GridReadinessReport[]> {
  const report = await getGridReadinessReport(pool);
  const detectedAt = new Date().toISOString();

  for (const grid of report) {
    if (
      (grid.riskLevel === 'HIGH' || grid.riskLevel === 'MEDIUM') &&
      grid.isUnderstaffed
    ) {
      emitToOps({
        type: 'grid.understaffed',
        gridId: grid.gridId,
        riskLevel: grid.riskLevel,
        availableAmbulances: grid.availableAmbulances,
        minRequired: grid.minAmbulances,
        detectedAt,
      });
    }
  }

  return report;
}
