import { DEFAULT_H3_RESOLUTION, getGridId, type GridZoneConfig } from './grid.js';

export const BENGALURU_DEFAULT_CENTER = {
  latitude: 12.9716,
  longitude: 77.5946,
} as const;

const BENGALURU_HOTSPOTS = [
  { name: 'Silk Board Junction (ORR)', latitude: 12.9176, longitude: 77.6238, riskLevel: 'HIGH' as const },
  { name: 'Hebbal Flyover (NH-44)', latitude: 13.0358, longitude: 77.5970, riskLevel: 'HIGH' as const },
  { name: 'KR Puram Hanging Bridge', latitude: 13.0012, longitude: 77.6956, riskLevel: 'HIGH' as const },
  { name: 'Marathahalli Bridge (ORR)', latitude: 12.9591, longitude: 77.6974, riskLevel: 'HIGH' as const },
  { name: 'Electronic City Toll (Hosur Rd)', latitude: 12.8452, longitude: 77.6602, riskLevel: 'MEDIUM' as const },
] as const;

/**
 * Generates deduplicated H3 grid zone configurations for Bengaluru
 * accident-prone corridors, each requiring at least 2 AVAILABLE ambulances.
 */
export function getBengaluruSeedGrids(
  resolution: number = DEFAULT_H3_RESOLUTION,
): GridZoneConfig[] {
  const seen = new Set<string>();
  const zones: GridZoneConfig[] = [];

  for (const spot of BENGALURU_HOTSPOTS) {
    const gridId = getGridId(
      { latitude: spot.latitude, longitude: spot.longitude },
      resolution,
    );
    if (seen.has(gridId)) continue;
    seen.add(gridId);
    zones.push({
      gridId,
      name: spot.name,
      riskLevel: spot.riskLevel,
      minAmbulances: 2,
    });
  }

  return zones;
}
