import { describe, expect, it } from 'vitest';
import {
  canManuallySetResponderStatus,
  canTransitionIncident,
  isCountedTowardGridReadiness,
  isHeartbeatStale,
  isTerminalIncidentStatus,
  mapIncidentStatusToResponderStatus,
  transitionIncident,
  transitionResponderStatusManual,
} from '../src/state-machine.js';

describe('Incident State Machine', () => {
  it('allows valid forward progression from REPORTED to RESOLVED', () => {
    expect(canTransitionIncident('REPORTED', 'ALERTING')).toBe(true);
    expect(canTransitionIncident('ALERTING', 'DISPATCHED')).toBe(true);
    expect(canTransitionIncident('DISPATCHED', 'EN_ROUTE')).toBe(true);
    expect(canTransitionIncident('EN_ROUTE', 'ARRIVED_ON_SCENE')).toBe(true);
    expect(canTransitionIncident('ARRIVED_ON_SCENE', 'TRANSPORTING')).toBe(true);
    expect(canTransitionIncident('TRANSPORTING', 'RESOLVED')).toBe(true);
  });

  it('rejects invalid jumps and self-transitions', () => {
    expect(canTransitionIncident('REPORTED', 'RESOLVED')).toBe(false);
    expect(canTransitionIncident('ALERTING', 'ALERTING')).toBe(false);
    const res = transitionIncident('REPORTED', 'TRANSPORTING');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('Invalid incident state transition');
  });

  it('allows re-alerting fallback if dispatched ambulance drops out', () => {
    expect(canTransitionIncident('DISPATCHED', 'ALERTING')).toBe(true);
    expect(canTransitionIncident('EN_ROUTE', 'ALERTING')).toBe(true);
  });

  it('prevents transitions out of terminal states', () => {
    expect(isTerminalIncidentStatus('RESOLVED')).toBe(true);
    expect(isTerminalIncidentStatus('CANCELLED')).toBe(true);
    expect(isTerminalIncidentStatus('FALSE_ALARM')).toBe(true);
    expect(canTransitionIncident('RESOLVED', 'ALERTING')).toBe(false);
    expect(canTransitionIncident('CANCELLED', 'DISPATCHED')).toBe(false);
  });
});

describe('Responder Operational Tags & Sync', () => {
  it('maps incident statuses to granular ambulance operational tags', () => {
    expect(mapIncidentStatusToResponderStatus('DISPATCHED')).toBe('DISPATCHED');
    expect(mapIncidentStatusToResponderStatus('EN_ROUTE')).toBe('EN_ROUTE_TO_SCENE');
    expect(mapIncidentStatusToResponderStatus('ARRIVED_ON_SCENE')).toBe('ON_SCENE');
    expect(mapIncidentStatusToResponderStatus('TRANSPORTING')).toBe('TRANSPORTING');
    expect(mapIncidentStatusToResponderStatus('RESOLVED')).toBe('AVAILABLE');
    expect(mapIncidentStatusToResponderStatus('RESOLVED', 'RETURNING')).toBe('RETURNING');
  });

  it('blocks manual status changes while assigned to an active incident', () => {
    expect(canManuallySetResponderStatus('ON_BREAK', true)).toBe(false);
    const res = transitionResponderStatusManual('EN_ROUTE_TO_SCENE', 'AVAILABLE', true);
    expect(res.ok).toBe(false);
  });

  it('allows manual operational tags like ON_BREAK and MAINTENANCE when idle', () => {
    expect(transitionResponderStatusManual('AVAILABLE', 'ON_BREAK', false).ok).toBe(true);
    expect(transitionResponderStatusManual('ON_BREAK', 'MAINTENANCE', false).ok).toBe(true);
    expect(transitionResponderStatusManual('MAINTENANCE', 'AVAILABLE', false).ok).toBe(true);
    // Cannot manually spoof EN_ROUTE_TO_SCENE without an incident
    expect(transitionResponderStatusManual('AVAILABLE', 'EN_ROUTE_TO_SCENE', false).ok).toBe(false);
  });

  it('counts only AVAILABLE toward grid readiness', () => {
    expect(isCountedTowardGridReadiness('AVAILABLE')).toBe(true);
    expect(isCountedTowardGridReadiness('ON_BREAK')).toBe(false);
    expect(isCountedTowardGridReadiness('MAINTENANCE')).toBe(false);
    expect(isCountedTowardGridReadiness('TRANSPORTING')).toBe(false);
    expect(isCountedTowardGridReadiness('OFFLINE')).toBe(false);
  });

  it('detects stale heartbeats beyond 90 seconds', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    const fresh = new Date('2026-12-15T11:59:00Z');
    const stale = new Date('2026-12-15T11:58:00Z');
    expect(isHeartbeatStale(fresh, now)).toBe(false);
    expect(isHeartbeatStale(stale, now)).toBe(true);
  });
});
