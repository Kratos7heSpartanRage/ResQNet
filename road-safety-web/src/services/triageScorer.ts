import type {
  OptionalIncidentDetails,
  SeverityEstimate,
} from '@samplewave-51bit/dispatch-core';

/**
 * Fast client-side severity triage preview aligned with the ResQNet
 * RandomForest Triage Classifier risk factors (runs in < 1ms).
 */
export function inferTriageSeverity(
  details: OptionalIncidentDetails,
): { severity: SeverityEstimate; riskScore: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  if (details.victimsUnconscious) {
    score += 42;
    reasons.push('Unconscious victim(s)');
  }
  if (details.victimsTrapped) {
    score += 38;
    reasons.push('Victim(s) trapped');
  }
  if (details.fireOrFuelLeak) {
    score += 35;
    reasons.push('Fire / fuel leak hazard');
  }
  if ((details.injuredCountEstimate ?? 0) >= 3) {
    score += 22;
    reasons.push(`${details.injuredCountEstimate} estimated injured`);
  } else if ((details.injuredCountEstimate ?? 0) >= 1) {
    score += 10;
  }
  if ((details.vehicleCount ?? 1) >= 3) {
    score += 15;
    reasons.push(`${details.vehicleCount} vehicles involved`);
  } else if ((details.vehicleCount ?? 1) === 2) {
    score += 8;
  }
  if (details.roadBlocked) {
    score += 8;
    reasons.push('Corridor blocked');
  }

  let severity: SeverityEstimate = 'LOW';
  if (score >= 60) severity = 'CRITICAL';
  else if (score >= 32) severity = 'HIGH';
  else if (score >= 12) severity = 'MEDIUM';
  else if (reasons.length === 0 && !details.vehicleCount) severity = 'UNKNOWN';

  return { severity, riskScore: Math.min(100, score), reasons };
}
