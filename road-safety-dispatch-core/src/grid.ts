import { cellToBoundary, cellToLatLng, gridDisk, latLngToCell } from 'h3-js';
import type { Coordinates } from './contracts.js';
import type { GridRiskLevel, OperationalStatus, ResponderType } from './enums.js';
import { isCountedTowardGridReadiness } from './state-machine.js';

/**
 * H3 resolution 8 (~0.74 km^2 area, ~461m edge length) balances urban/highway
 * granularity with the minimum-2-ambulances-per-grid readiness policy.
 */
export const DEFAULT_H3_RESOLUTION = 8;
export const DEFAULT_MIN_AMBULANCES_PER_GRID = 2;

export function getGridId(
  coords: Pick<Coordinates, 'latitude' | 'longitude'>,
  resolution: number = DEFAULT_H3_RESOLUTION,
): string {
  return latLngToCell(coords.latitude, coords.longitude, resolution);
}

/**
 * Returns all H3 cells within k rings of `originGridId` (including origin).
 * k=0 -> [origin], k=1 -> origin + 6 neighbors, k=2 -> origin + 18 neighbors.
 */
export function getGridRing(originGridId: string, k: number): string[] {
  if (k < 0) return [];
  return gridDisk(originGridId, k);
}

export function getGridBoundary(gridId: string): Array<[number, number]> {
  return cellToBoundary(gridId);
}

export function getGridCenter(gridId: string): Coordinates {
  const [latitude, longitude] = cellToLatLng(gridId);
  return { latitude, longitude };
}

/**
 * Masks exact incident coordinates to the enclosing H3 cell center so
 * unaccepted `incident.alert` broadcasts do not expose precise bystander location.
 */
export function getApproximateLocation(
  coords: Pick<Coordinates, 'latitude' | 'longitude'>,
  resolution: number = DEFAULT_H3_RESOLUTION,
): Coordinates {
  return getGridCenter(getGridId(coords, resolution));
}

const EARTH_RADIUS_METERS = 6_371_000;

export function haversineDistanceMeters(
  a: Pick<Coordinates, 'latitude' | 'longitude'>,
  b: Pick<Coordinates, 'latitude' | 'longitude'>,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface GridZoneConfig {
  gridId: string;
  name: string | null;
  riskLevel: GridRiskLevel;
  minAmbulances: number;
}

export interface GridResponderSnapshot {
  responderType: ResponderType;
  operationalStatus: OperationalStatus;
  currentGridId: string | null;
}

export interface GridReadinessReport {
  gridId: string;
  name: string | null;
  riskLevel: GridRiskLevel;
  minAmbulances: number;
  availableAmbulances: number;
  isUnderstaffed: boolean;
  deficit: number;
  statusBreakdown: Record<OperationalStatus, number>;
  boundaryGeoJson: Array<[number, number]>;
}

function emptyStatusBreakdown(): Record<OperationalStatus, number> {
  return {
    AVAILABLE: 0,
    DISPATCHED: 0,
    EN_ROUTE_TO_SCENE: 0,
    ON_SCENE: 0,
    TRANSPORTING: 0,
    RETURNING: 0,
    ON_BREAK: 0,
    MAINTENANCE: 0,
    OFFLINE: 0,
  };
}

/**
 * Evaluates each monitored grid zone to verify whether >= minAmbulances (default 2)
 * are currently AVAILABLE, while breaking down all other operational statuses.
 */
export function evaluateGridReadiness(
  zones: readonly GridZoneConfig[],
  responders: readonly GridResponderSnapshot[],
): GridReadinessReport[] {
  const byGrid = new Map<string, Record<OperationalStatus, number>>();

  for (const r of responders) {
    if (r.responderType !== 'AMBULANCE' || !r.currentGridId) continue;
    let breakdown = byGrid.get(r.currentGridId);
    if (!breakdown) {
      breakdown = emptyStatusBreakdown();
      byGrid.set(r.currentGridId, breakdown);
    }
    breakdown[r.operationalStatus] += 1;
  }

  return zones.map((zone) => {
    const breakdown = byGrid.get(zone.gridId) ?? emptyStatusBreakdown();
    const availableAmbulances = isCountedTowardGridReadiness('AVAILABLE')
      ? breakdown.AVAILABLE
      : 0;
    const minRequired = zone.minAmbulances;
    const deficit = Math.max(0, minRequired - availableAmbulances);

    return {
      gridId: zone.gridId,
      name: zone.name,
      riskLevel: zone.riskLevel,
      minAmbulances: minRequired,
      availableAmbulances,
      isUnderstaffed: availableAmbulances < minRequired,
      deficit,
      statusBreakdown: breakdown,
      boundaryGeoJson: getGridBoundary(zone.gridId),
    };
  });
}
