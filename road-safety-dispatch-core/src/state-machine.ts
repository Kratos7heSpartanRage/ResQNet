import type { IncidentStatus, OperationalStatus } from './enums.js';

const INCIDENT_TRANSITIONS: Record<IncidentStatus, readonly IncidentStatus[]> = {
  REPORTED: ['ALERTING', 'CANCELLED', 'FALSE_ALARM'],
  ALERTING: ['DISPATCHED', 'CANCELLED', 'FALSE_ALARM'],
  DISPATCHED: ['EN_ROUTE', 'ARRIVED_ON_SCENE', 'ALERTING', 'CANCELLED', 'FALSE_ALARM'],
  EN_ROUTE: ['ARRIVED_ON_SCENE', 'ALERTING', 'CANCELLED', 'FALSE_ALARM'],
  ARRIVED_ON_SCENE: ['TRANSPORTING', 'RESOLVED', 'FALSE_ALARM'],
  TRANSPORTING: ['RESOLVED'],
  RESOLVED: [],
  CANCELLED: [],
  FALSE_ALARM: [],
};

const TERMINAL_INCIDENT_STATUSES: ReadonlySet<IncidentStatus> = new Set([
  'RESOLVED',
  'CANCELLED',
  'FALSE_ALARM',
]);

export function isTerminalIncidentStatus(status: IncidentStatus): boolean {
  return TERMINAL_INCIDENT_STATUSES.has(status);
}

export function canTransitionIncident(
  from: IncidentStatus,
  to: IncidentStatus,
): boolean {
  if (from === to) return false;
  return INCIDENT_TRANSITIONS[from].includes(to);
}

export interface TransitionResult<T extends string> {
  ok: boolean;
  nextStatus?: T;
  error?: string;
}

export function transitionIncident(
  from: IncidentStatus,
  to: IncidentStatus,
): TransitionResult<IncidentStatus> {
  if (!canTransitionIncident(from, to)) {
    return {
      ok: false,
      error: `Invalid incident state transition from ${from} to ${to}`,
    };
  }
  return { ok: true, nextStatus: to };
}

/**
 * Manual operational status transitions allowed when a responder is NOT
 * actively assigned to an incident. Assignment-driven statuses (DISPATCHED,
 * EN_ROUTE_TO_SCENE, ON_SCENE, TRANSPORTING) are managed by incident transitions.
 */
const MANUAL_RESPONDER_STATUSES: ReadonlySet<OperationalStatus> = new Set([
  'AVAILABLE',
  'RETURNING',
  'ON_BREAK',
  'MAINTENANCE',
  'OFFLINE',
]);

export function canManuallySetResponderStatus(
  target: OperationalStatus,
  hasActiveAssignment: boolean,
): boolean {
  if (hasActiveAssignment) {
    return false;
  }
  return MANUAL_RESPONDER_STATUSES.has(target);
}

export function transitionResponderStatusManual(
  from: OperationalStatus,
  to: OperationalStatus,
  hasActiveAssignment: boolean,
): TransitionResult<OperationalStatus> {
  if (hasActiveAssignment) {
    return {
      ok: false,
      error: `Cannot manually change status from ${from} to ${to} while assigned to an active incident`,
    };
  }
  if (!MANUAL_RESPONDER_STATUSES.has(to)) {
    return {
      ok: false,
      error: `Status ${to} can only be set via incident dispatch progression`,
    };
  }
  return { ok: true, nextStatus: to };
}

/**
 * Maps an incident's progression status to the assigned ambulance/responder's
 * operational status tag so fleet status is always synchronized.
 */
export function mapIncidentStatusToResponderStatus(
  incidentStatus: IncidentStatus,
  returnStatusAfterClose: 'AVAILABLE' | 'RETURNING' = 'AVAILABLE',
): OperationalStatus {
  switch (incidentStatus) {
    case 'DISPATCHED':
      return 'DISPATCHED';
    case 'EN_ROUTE':
      return 'EN_ROUTE_TO_SCENE';
    case 'ARRIVED_ON_SCENE':
      return 'ON_SCENE';
    case 'TRANSPORTING':
      return 'TRANSPORTING';
    case 'RESOLVED':
    case 'CANCELLED':
    case 'FALSE_ALARM':
    case 'ALERTING':
      return returnStatusAfterClose;
    case 'REPORTED':
      return 'AVAILABLE';
  }
}

/**
 * Only AVAILABLE responders count toward the grid's minimum-2-ambulance rule.
 */
export function isCountedTowardGridReadiness(status: OperationalStatus): boolean {
  return status === 'AVAILABLE';
}

export function isHeartbeatStale(
  lastSeenAt: Date,
  now: Date = new Date(),
  thresholdMs: number = 90_000,
): boolean {
  return now.getTime() - lastSeenAt.getTime() > thresholdMs;
}
