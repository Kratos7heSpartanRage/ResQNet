import type { AllocatableResponder } from './allocation.js';
import type {
  CreateIncidentRequest,
  GridCoverageResponse,
  IncidentDetailResponse,
  ResponderSummary,
  WsServerEvent,
} from './contracts.js';
import { evaluateGridReadiness, getGridId } from './grid.js';
import { BENGALURU_DEFAULT_CENTER, getBengaluruSeedGrids } from './seed-presets.js';

export const FIXTURE_NOW_ISO = '2026-12-15T12:00:00.000Z';
export const FIXTURE_NOW = new Date(FIXTURE_NOW_ISO);

export const PAN_INDIA_CITY_CENTERS = {
  BENGALURU: BENGALURU_DEFAULT_CENTER,
  DELHI: { latitude: 28.6139, longitude: 77.209 },
  MUMBAI: { latitude: 19.076, longitude: 72.8777 },
  CHENNAI: { latitude: 13.0827, longitude: 80.2707 },
  HYDERABAD: { latitude: 17.385, longitude: 78.4867 },
  KOLKATA: { latitude: 22.5726, longitude: 88.3639 },
} as const;

export const FIXTURE_IDS = {
  incidentSilkBoard: '11111111-1111-4111-8111-111111111101',
  ambulance1: '22222222-2222-4222-8222-222222222201',
  ambulance2: '22222222-2222-4222-8222-222222222202',
  ambulance3: '22222222-2222-4222-8222-222222222203',
  professional1: '33333333-3333-4333-8333-333333333301',
  media1: '44444444-4444-4444-8444-444444444401',
} as const;

/**
 * Creates a schema-valid `CreateIncidentRequest` payload for frontend/backend tests.
 */
export function createMockCreateIncidentRequest(
  overrides: Partial<CreateIncidentRequest> = {},
): CreateIncidentRequest {
  return {
    location: {
      latitude: 12.9176,
      longitude: 77.6238,
      accuracyMeters: 12,
    },
    reportedAtClient: FIXTURE_NOW_ISO,
    severityEstimate: 'HIGH',
    bystanderPhoneTemp: '+919876543210',
    consentContactShare: true,
    optionalDetails: {
      vehicleCount: 2,
      victimsTrapped: false,
      victimsUnconscious: true,
      fireOrFuelLeak: false,
      landmarkDescription: 'Near Silk Board flyover ramp',
    },
    ...overrides,
  };
}

/**
 * Creates a schema-valid `IncidentDetailResponse` fixture.
 */
export function createMockIncidentDetail(
  overrides: Partial<IncidentDetailResponse> = {},
): IncidentDetailResponse {
  const location = overrides.location ?? {
    latitude: 12.9176,
    longitude: 77.6238,
    accuracyMeters: 10,
  };

  return {
    id: FIXTURE_IDS.incidentSilkBoard,
    status: 'ALERTING',
    gridId: getGridId(location),
    location,
    severityEstimate: 'HIGH',
    optionalDetails: {
      vehicleCount: 2,
      victimsTrapped: false,
      victimsUnconscious: true,
      fireOrFuelLeak: false,
      landmarkDescription: 'Near Silk Board flyover ramp',
    },
    bystanderContact: {
      phone: '+919876543210',
    },
    assignedResponders: [],
    media: [],
    version: 1,
    reportedAt: FIXTURE_NOW_ISO,
    dispatchedAt: null,
    arrivedAt: null,
    resolvedAt: null,
    ...overrides,
  };
}

/**
 * Creates a schema-valid `ResponderSummary` fixture.
 */
export function createMockResponderSummary(
  overrides: Partial<ResponderSummary> = {},
): ResponderSummary {
  const currentLocation =
    overrides.currentLocation === undefined
      ? { latitude: 12.9182, longitude: 77.6245 }
      : overrides.currentLocation;

  return {
    userId: FIXTURE_IDS.ambulance1,
    name: 'KA-01-EM-1081',
    responderType: 'AMBULANCE',
    vehicleNumber: 'KA-01-G-1081',
    verificationStatus: 'VERIFIED',
    operationalStatus: 'AVAILABLE',
    currentLocation,
    currentGridId: currentLocation ? getGridId(currentLocation) : null,
    lastSeenAt: FIXTURE_NOW_ISO,
    ...overrides,
  };
}

/**
 * Creates an `AllocatableResponder` fixture for allocation engine tests.
 */
export function createMockAllocatableResponder(
  overrides: Partial<AllocatableResponder> = {},
): AllocatableResponder {
  const currentLocation =
    overrides.currentLocation === undefined
      ? { latitude: 12.9182, longitude: 77.6245 }
      : overrides.currentLocation;

  return {
    userId: FIXTURE_IDS.ambulance1,
    responderType: 'AMBULANCE',
    verificationStatus: 'VERIFIED',
    operationalStatus: 'AVAILABLE',
    currentLocation,
    currentGridId: currentLocation ? getGridId(currentLocation) : null,
    lastSeenAt: FIXTURE_NOW,
    ...overrides,
  };
}

/**
 * Creates a schema-valid `incident.alert` WebSocket server event.
 */
export function createMockWsIncidentAlert(
  overrides: Partial<Extract<WsServerEvent, { type: 'incident.alert' }>> = {},
): Extract<WsServerEvent, { type: 'incident.alert' }> {
  const approximateLocation = overrides.approximateLocation ?? {
    latitude: 12.9176,
    longitude: 77.6238,
  };

  return {
    type: 'incident.alert',
    incidentId: FIXTURE_IDS.incidentSilkBoard,
    gridId: getGridId(approximateLocation),
    approximateLocation,
    severityEstimate: 'HIGH',
    distanceMeters: 420,
    estimatedEtaSeconds: 38,
    wave: 0,
    reportedAt: FIXTURE_NOW_ISO,
    ...overrides,
  };
}

/**
 * Creates a schema-valid `grid.understaffed` WebSocket server event.
 */
export function createMockWsGridUnderstaffed(
  overrides: Partial<Extract<WsServerEvent, { type: 'grid.understaffed' }>> = {},
): Extract<WsServerEvent, { type: 'grid.understaffed' }> {
  const fallbackGrid = getGridId(BENGALURU_DEFAULT_CENTER);
  return {
    type: 'grid.understaffed',
    gridId: fallbackGrid,
    riskLevel: 'HIGH',
    availableAmbulances: 1,
    minRequired: 2,
    detectedAt: FIXTURE_NOW_ISO,
    ...overrides,
  };
}

/**
 * Sample Bengaluru fleet spanning Silk Board, Hebbal, and Marathahalli.
 */
export const BENGALURU_FIXTURE_FLEET: readonly AllocatableResponder[] = [
  createMockAllocatableResponder({
    userId: FIXTURE_IDS.ambulance1,
    currentLocation: { latitude: 12.9176, longitude: 77.6238 },
  }),
  createMockAllocatableResponder({
    userId: FIXTURE_IDS.ambulance2,
    currentLocation: { latitude: 12.918, longitude: 77.624 },
  }),
  createMockAllocatableResponder({
    userId: FIXTURE_IDS.ambulance3,
    operationalStatus: 'ON_BREAK',
    currentLocation: { latitude: 13.0358, longitude: 77.597 },
  }),
  createMockAllocatableResponder({
    userId: FIXTURE_IDS.professional1,
    responderType: 'PROFESSIONAL',
    currentLocation: { latitude: 12.9591, longitude: 77.6974 },
  }),
];

/**
 * Creates a schema-valid `GridCoverageResponse` for Bengaluru seed grids.
 */
export function createMockGridCoverageResponse(
  overrides: Partial<GridCoverageResponse> = {},
): GridCoverageResponse {
  const zones = getBengaluruSeedGrids();
  const grids = evaluateGridReadiness(
    zones,
    BENGALURU_FIXTURE_FLEET.map((r) => ({
      responderType: r.responderType,
      operationalStatus: r.operationalStatus,
      currentGridId: r.currentGridId,
    })),
  );
  const totalUnderstaffedGrids = grids.filter((g) => g.isUnderstaffed).length;

  return {
    generatedAt: FIXTURE_NOW_ISO,
    totalUnderstaffedGrids,
    grids,
    ...overrides,
  };
}
