import { describe, expect, it } from 'vitest';
import {
  evaluateGridReadiness,
  getApproximateLocation,
  getGridId,
  getGridRing,
  haversineDistanceMeters,
} from '../src/grid.js';
import {
  selectRespondersForIncident,
  type AllocatableResponder,
} from '../src/allocation.js';
import { getBengaluruSeedGrids } from '../src/seed-presets.js';

const NOW = new Date('2026-12-15T12:00:00Z');
const INCIDENT_LOC = { latitude: 28.6139, longitude: 77.209 }; // New Delhi center

describe('H3 Grid & Readiness Evaluation', () => {
  it('flags grids with fewer than 2 AVAILABLE ambulances and ignores ON_BREAK/MAINTENANCE', () => {
    const gridA = getGridId(INCIDENT_LOC);
    const report = evaluateGridReadiness(
      [
        {
          gridId: gridA,
          name: 'Central Highway Junction',
          riskLevel: 'HIGH',
          minAmbulances: 2,
        },
      ],
      [
        { responderType: 'AMBULANCE', operationalStatus: 'AVAILABLE', currentGridId: gridA },
        { responderType: 'AMBULANCE', operationalStatus: 'ON_BREAK', currentGridId: gridA },
        { responderType: 'AMBULANCE', operationalStatus: 'MAINTENANCE', currentGridId: gridA },
        { responderType: 'AMBULANCE', operationalStatus: 'TRANSPORTING', currentGridId: gridA },
        { responderType: 'PROFESSIONAL', operationalStatus: 'AVAILABLE', currentGridId: gridA },
      ],
    );

    expect(report).toHaveLength(1);
    const cell = report[0]!;
    expect(cell.availableAmbulances).toBe(1);
    expect(cell.isUnderstaffed).toBe(true);
    expect(cell.deficit).toBe(1);
    expect(cell.statusBreakdown.ON_BREAK).toBe(1);
    expect(cell.statusBreakdown.MAINTENANCE).toBe(1);
    expect(cell.statusBreakdown.TRANSPORTING).toBe(1);
    expect(cell.boundaryGeoJson.length).toBeGreaterThanOrEqual(6);
  });

  it('generates valid Bengaluru seed grid zones with minAmbulances = 2', () => {
    const grids = getBengaluruSeedGrids();
    expect(grids.length).toBe(5);
    for (const g of grids) {
      expect(g.minAmbulances).toBe(2);
      expect(g.gridId).toBeTruthy();
    }
  });

  it('computes reasonable Haversine distances', () => {
    const d = haversineDistanceMeters(
      { latitude: 28.6139, longitude: 77.209 },
      { latitude: 28.6239, longitude: 77.209 },
    );
    expect(d).toBeGreaterThan(1000);
    expect(d).toBeLessThan(1200);
  });

  it('masks exact coordinates to the enclosing H3 cell center', () => {
    const approx = getApproximateLocation(INCIDENT_LOC);
    expect(getGridId(approx)).toBe(getGridId(INCIDENT_LOC));
    expect(haversineDistanceMeters(INCIDENT_LOC, approx)).toBeLessThan(600);
  });
});

describe('Responder Allocation Engine', () => {
  it('filters out unverified, non-AVAILABLE, and stale-heartbeat responders', () => {
    const responders: AllocatableResponder[] = [
      {
        userId: 'amb-valid',
        responderType: 'AMBULANCE',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 28.6145, longitude: 77.2095 },
        currentGridId: null,
        lastSeenAt: new Date(NOW.getTime() - 10_000),
      },
      {
        userId: 'amb-unverified',
        responderType: 'AMBULANCE',
        verificationStatus: 'PENDING',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 28.614, longitude: 77.209 },
        currentGridId: null,
        lastSeenAt: NOW,
      },
      {
        userId: 'amb-break',
        responderType: 'AMBULANCE',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'ON_BREAK',
        currentLocation: { latitude: 28.614, longitude: 77.209 },
        currentGridId: null,
        lastSeenAt: NOW,
      },
      {
        userId: 'amb-stale',
        responderType: 'AMBULANCE',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 28.614, longitude: 77.209 },
        currentGridId: null,
        lastSeenAt: new Date(NOW.getTime() - 180_000),
      },
      {
        userId: 'pro-valid',
        responderType: 'PROFESSIONAL',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 28.6142, longitude: 77.2092 },
        currentGridId: null,
        lastSeenAt: NOW,
      },
    ];

    const plan = selectRespondersForIncident(INCIDENT_LOC, responders, { now: NOW });
    expect(plan.ambulanceCandidates.map((c) => c.userId)).toEqual(['amb-valid']);
    expect(plan.professionalCandidates.map((c) => c.userId)).toEqual(['pro-valid']);
  });

  it('includes adjacent-grid units in Wave 0 and escalates farther units to Wave 1/2', () => {
    const originGrid = getGridId(INCIDENT_LOC);
    const ring1 = getGridRing(originGrid, 1);
    expect(ring1.length).toBe(7);

    const responders: AllocatableResponder[] = [
      {
        userId: 'amb-nearby-same-ring',
        responderType: 'AMBULANCE',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 28.616, longitude: 77.211 },
        currentGridId: null,
        lastSeenAt: NOW,
      },
      {
        userId: 'amb-far-region',
        responderType: 'AMBULANCE',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 28.7041, longitude: 77.1025 }, // ~14 km away
        currentGridId: null,
        lastSeenAt: NOW,
      },
    ];

    const plan = selectRespondersForIncident(INCIDENT_LOC, responders, { now: NOW });
    expect(plan.ambulanceCandidates[0]!.userId).toBe('amb-nearby-same-ring');
    expect(plan.ambulanceCandidates[0]!.wave).toBe(0);
    expect(plan.ambulanceCandidates[1]!.userId).toBe('amb-far-region');
    expect(plan.ambulanceCandidates[1]!.wave).toBe(2);
  });
});
