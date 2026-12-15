import type { Coordinates } from './contracts.js';
import type {
  OperationalStatus,
  ResponderType,
  VerificationStatus,
} from './enums.js';
import {
  DEFAULT_H3_RESOLUTION,
  DEFAULT_MIN_AMBULANCES_PER_GRID,
  getGridId,
  getGridRing,
  haversineDistanceMeters,
} from './grid.js';
import {
  isCountedTowardGridReadiness,
  isHeartbeatStale,
} from './state-machine.js';

export interface AllocatableResponder {
  userId: string;
  responderType: ResponderType;
  verificationStatus: VerificationStatus;
  operationalStatus: OperationalStatus;
  currentLocation: Coordinates | null;
  currentGridId: string | null;
  lastSeenAt: Date;
}

export interface AllocationOptions {
  maxAmbulancesToAlert?: number;
  maxProfessionalsToAlert?: number;
  h3Resolution?: number;
  /**
   * Penalty in effective meters added when dispatching an ambulance would drop
   * its home grid below `minAmbulancesPerGrid`. Encourages pulling from surplus
   * grids when travel distances are similar, without blocking urgent dispatch.
   */
  gridDepletionPenaltyMeters?: number;
  minAmbulancesPerGrid?: number;
  assumedSpeedMetersPerSec?: number;
  heartbeatThresholdMs?: number;
  now?: Date;
}

export interface RankedResponderCandidate {
  userId: string;
  responderType: ResponderType;
  wave: number; // 0 = same/adjacent ring (k<=1), 1 = ring 2, 2 = regional fallback
  distanceMeters: number;
  estimatedEtaSeconds: number;
  score: number; // lower is better
  depletesGrid: boolean;
}

export interface AllocationPlan {
  incidentGridId: string;
  ambulanceCandidates: RankedResponderCandidate[];
  professionalCandidates: RankedResponderCandidate[];
}

function determineWave(
  candidateGridId: string,
  ring1Set: ReadonlySet<string>,
  ring2Set: ReadonlySet<string>,
): number {
  if (ring1Set.has(candidateGridId)) return 0;
  if (ring2Set.has(candidateGridId)) return 1;
  return 2;
}

/**
 * Selects and ranks nearby AVAILABLE & VERIFIED ambulances and trained
 * professionals using expanding H3 rings (never blocked by grid boundaries)
 * and grid-depletion-aware scoring.
 */
export function selectRespondersForIncident(
  incidentLocation: Coordinates,
  responders: readonly AllocatableResponder[],
  options: AllocationOptions = {},
): AllocationPlan {
  const {
    maxAmbulancesToAlert = 5,
    maxProfessionalsToAlert = 5,
    h3Resolution = DEFAULT_H3_RESOLUTION,
    gridDepletionPenaltyMeters = 800,
    minAmbulancesPerGrid = DEFAULT_MIN_AMBULANCES_PER_GRID,
    assumedSpeedMetersPerSec = 11.1, // ~40 km/h urban average
    heartbeatThresholdMs = 90_000,
    now = new Date(),
  } = options;

  const incidentGridId = getGridId(incidentLocation, h3Resolution);
  const ring1Set = new Set(getGridRing(incidentGridId, 1));
  const ring2Set = new Set(getGridRing(incidentGridId, 2));

  // Count available ambulances per grid to detect if dispatching depletes a cell
  const availableAmbulancesByGrid = new Map<string, number>();
  const eligible: Array<
    AllocatableResponder & { resolvedGridId: string; resolvedLocation: Coordinates }
  > = [];

  for (const r of responders) {
    if (r.verificationStatus !== 'VERIFIED') continue;
    if (!isCountedTowardGridReadiness(r.operationalStatus)) continue;
    if (!r.currentLocation) continue;
    if (isHeartbeatStale(r.lastSeenAt, now, heartbeatThresholdMs)) continue;

    const resolvedGridId =
      r.currentGridId ?? getGridId(r.currentLocation, h3Resolution);

    if (r.responderType === 'AMBULANCE') {
      availableAmbulancesByGrid.set(
        resolvedGridId,
        (availableAmbulancesByGrid.get(resolvedGridId) ?? 0) + 1,
      );
    }

    eligible.push({
      ...r,
      resolvedGridId,
      resolvedLocation: r.currentLocation,
    });
  }

  const ambulances: RankedResponderCandidate[] = [];
  const professionals: RankedResponderCandidate[] = [];

  for (const r of eligible) {
    const distanceMeters = Math.round(
      haversineDistanceMeters(incidentLocation, r.resolvedLocation),
    );
    const estimatedEtaSeconds = Math.max(
      1,
      Math.round(distanceMeters / assumedSpeedMetersPerSec),
    );
    const wave = determineWave(r.resolvedGridId, ring1Set, ring2Set);

    if (r.responderType === 'AMBULANCE') {
      const gridCount = availableAmbulancesByGrid.get(r.resolvedGridId) ?? 0;
      const depletesGrid = gridCount <= minAmbulancesPerGrid;
      const score =
        distanceMeters + (depletesGrid ? gridDepletionPenaltyMeters : 0);

      ambulances.push({
        userId: r.userId,
        responderType: 'AMBULANCE',
        wave,
        distanceMeters,
        estimatedEtaSeconds,
        score,
        depletesGrid,
      });
    } else {
      professionals.push({
        userId: r.userId,
        responderType: 'PROFESSIONAL',
        wave,
        distanceMeters,
        estimatedEtaSeconds,
        score: distanceMeters,
        depletesGrid: false,
      });
    }
  }

  const byWaveThenScore = (
    a: RankedResponderCandidate,
    b: RankedResponderCandidate,
  ) => a.wave - b.wave || a.score - b.score;

  ambulances.sort(byWaveThenScore);
  professionals.sort(byWaveThenScore);

  return {
    incidentGridId,
    ambulanceCandidates: ambulances.slice(0, maxAmbulancesToAlert),
    professionalCandidates: professionals.slice(0, maxProfessionalsToAlert),
  };
}
