import { describe, expect, it } from 'vitest';
import {
  CreateIncidentRequestSchema,
  GridCoverageResponseSchema,
  IncidentDetailResponseSchema,
  ResponderSummarySchema,
  WsServerEventSchema,
} from '../src/contracts.js';
import { selectRespondersForIncident } from '../src/allocation.js';
import {
  BENGALURU_FIXTURE_FLEET,
  createMockAllocatableResponder,
  createMockCreateIncidentRequest,
  createMockGridCoverageResponse,
  createMockIncidentDetail,
  createMockResponderSummary,
  createMockWsGridUnderstaffed,
  createMockWsIncidentAlert,
  FIXTURE_NOW,
  PAN_INDIA_CITY_CENTERS,
} from '../src/fixtures.js';
import {
  evaluateGridReadiness,
  getGridCenter,
  getGridId,
  getGridRing,
  type GridResponderSnapshot,
  type GridZoneConfig,
} from '../src/grid.js';
import { getBengaluruSeedGrids } from '../src/seed-presets.js';

describe('Shared Mock Fixtures', () => {
  it('produces Zod-valid contracts for frontend and backend consumers', () => {
    expect(() =>
      CreateIncidentRequestSchema.parse(createMockCreateIncidentRequest()),
    ).not.toThrow();
    expect(() =>
      IncidentDetailResponseSchema.parse(createMockIncidentDetail()),
    ).not.toThrow();
    expect(() =>
      ResponderSummarySchema.parse(createMockResponderSummary()),
    ).not.toThrow();
    expect(() =>
      WsServerEventSchema.parse(createMockWsIncidentAlert()),
    ).not.toThrow();
    expect(() =>
      WsServerEventSchema.parse(createMockWsGridUnderstaffed()),
    ).not.toThrow();
    expect(() =>
      GridCoverageResponseSchema.parse(createMockGridCoverageResponse()),
    ).not.toThrow();
  });
});

describe('Grid-Depletion-Aware Dispatch & Sequential Readiness', () => {
  it('prefers pulling from a surplus grid when travel distance difference is below penalty', () => {
    const incidentLoc = PAN_INDIA_CITY_CENTERS.BENGALURU;
    const incidentGrid = getGridId(incidentLoc);
    const ring1 = getGridRing(incidentGrid, 1).filter((g) => g !== incidentGrid);
    const depletingGrid = ring1[0]!;
    const surplusGrid = ring1[1]!;

    const depletingCenter = getGridCenter(depletingGrid);
    const surplusCenter = getGridCenter(surplusGrid);

    const responders = [
      // 2 units in depletingGrid -> dispatching 1 drops it below min=2
      createMockAllocatableResponder({
        userId: 'amb-depleting-1',
        currentLocation: depletingCenter,
        currentGridId: depletingGrid,
      }),
      createMockAllocatableResponder({
        userId: 'amb-depleting-2',
        currentLocation: depletingCenter,
        currentGridId: depletingGrid,
      }),
      // 3 units in surplusGrid -> dispatching 1 keeps >= 2 available
      createMockAllocatableResponder({
        userId: 'amb-surplus-1',
        currentLocation: surplusCenter,
        currentGridId: surplusGrid,
      }),
      createMockAllocatableResponder({
        userId: 'amb-surplus-2',
        currentLocation: surplusCenter,
        currentGridId: surplusGrid,
      }),
      createMockAllocatableResponder({
        userId: 'amb-surplus-3',
        currentLocation: surplusCenter,
        currentGridId: surplusGrid,
      }),
    ];

    const plan = selectRespondersForIncident(incidentLoc, responders, {
      now: FIXTURE_NOW,
      gridDepletionPenaltyMeters: 800,
    });

    expect(plan.ambulanceCandidates[0]?.depletesGrid).toBe(false);
    expect(plan.ambulanceCandidates[0]?.userId.startsWith('amb-surplus-')).toBe(true);
  });

  it('never blocks urgent dispatch even when only 1 ambulance is available in the grid', () => {
    const incidentLoc = PAN_INDIA_CITY_CENTERS.BENGALURU;
    const soleResponder = createMockAllocatableResponder({
      userId: 'amb-sole-unit',
      currentLocation: incidentLoc,
    });

    const plan = selectRespondersForIncident(incidentLoc, [soleResponder], {
      now: FIXTURE_NOW,
    });

    expect(plan.ambulanceCandidates).toHaveLength(1);
    expect(plan.ambulanceCandidates[0]?.userId).toBe('amb-sole-unit');
    expect(plan.ambulanceCandidates[0]?.wave).toBe(0);
    expect(plan.ambulanceCandidates[0]?.depletesGrid).toBe(true);
  });

  it('flags grid as understaffed immediately after 1 of 2 available ambulances is dispatched', () => {
    const zones = getBengaluruSeedGrids();
    const silkBoardZone = zones[0]!;
    const beforeFleet: GridResponderSnapshot[] = BENGALURU_FIXTURE_FLEET.map(
      (r) => ({
        responderType: r.responderType,
        operationalStatus: r.operationalStatus,
        currentGridId: r.currentGridId,
      }),
    );

    const beforeReport = evaluateGridReadiness([silkBoardZone], beforeFleet);
    expect(beforeReport[0]?.availableAmbulances).toBe(2);
    expect(beforeReport[0]?.isUnderstaffed).toBe(false);

    // Simulate dispatching the first ambulance
    const afterFleet: GridResponderSnapshot[] = beforeFleet.map((r, idx) =>
      idx === 0 ? { ...r, operationalStatus: 'DISPATCHED' } : r,
    );
    const afterReport = evaluateGridReadiness([silkBoardZone], afterFleet);

    expect(afterReport[0]?.availableAmbulances).toBe(1);
    expect(afterReport[0]?.isUnderstaffed).toBe(true);
    expect(afterReport[0]?.deficit).toBe(1);
    expect(afterReport[0]?.statusBreakdown.DISPATCHED).toBe(1);
  });
});

describe('Pan-India Scale & Multi-City Isolation', () => {
  it('assigns distinct H3 resolution-8 cells across major Indian cities and handles 600+ responders quickly', () => {
    const cityEntries = Object.entries(PAN_INDIA_CITY_CENTERS);
    const cityGrids = cityEntries.map(([city, coords]) => ({
      city,
      coords,
      gridId: getGridId(coords),
    }));

    const uniqueGridIds = new Set(cityGrids.map((c) => c.gridId));
    expect(uniqueGridIds.size).toBe(cityEntries.length);

    // Build 60 monitored grid zones (10 per city ring) and 600 responders
    const zones: GridZoneConfig[] = [];
    const fleet: ReturnType<typeof createMockAllocatableResponder>[] = [];

    for (const { city, gridId } of cityGrids) {
      const ringCells = getGridRing(gridId, 2).slice(0, 10);
      for (let i = 0; i < ringCells.length; i++) {
        const cellId = ringCells[i]!;
        const center = getGridCenter(cellId);
        zones.push({
          gridId: cellId,
          name: `${city}-zone-${i}`,
          riskLevel: i < 3 ? 'HIGH' : 'MEDIUM',
          minAmbulances: 2,
        });

        // 10 responders per zone (600 total)
        for (let j = 0; j < 10; j++) {
          fleet.push(
            createMockAllocatableResponder({
              userId: `${city}-amb-${i}-${j}`,
              currentLocation: center,
              currentGridId: cellId,
              operationalStatus: j < 3 ? 'AVAILABLE' : 'ON_BREAK',
            }),
          );
        }
      }
    }

    const start = performance.now();
    const readiness = evaluateGridReadiness(
      zones,
      fleet.map((r) => ({
        responderType: r.responderType,
        operationalStatus: r.operationalStatus,
        currentGridId: r.currentGridId,
      })),
    );
    const plan = selectRespondersForIncident(
      PAN_INDIA_CITY_CENTERS.MUMBAI,
      fleet,
      { now: FIXTURE_NOW, maxAmbulancesToAlert: 5 },
    );
    const elapsedMs = performance.now() - start;

    expect(readiness).toHaveLength(60);
    expect(readiness.every((z) => !z.isUnderstaffed)).toBe(true);
    expect(plan.ambulanceCandidates).toHaveLength(5);
    expect(
      plan.ambulanceCandidates.every((c) => c.userId.startsWith('MUMBAI-')),
    ).toBe(true);
    expect(plan.ambulanceCandidates[0]?.wave).toBe(0);
    expect(elapsedMs).toBeLessThan(500);
  });
});
