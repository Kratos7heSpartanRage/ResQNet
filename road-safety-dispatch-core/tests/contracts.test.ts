import { describe, expect, it } from 'vitest';
import {
  CreateIncidentRequestSchema,
  PresignMediaRequestSchema,
  WsServerEventSchema,
  canViewSensitiveIncidentDetails,
} from '../src/contracts.js';

describe('API Contracts & Privacy Rules', () => {
  it('accepts minimal Phase 1 SOS payload without optional details or media', () => {
    const parsed = CreateIncidentRequestSchema.safeParse({
      location: { latitude: 28.6139, longitude: 77.209 },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.severityEstimate).toBe('UNKNOWN');
      expect(parsed.data.consentContactShare).toBe(true);
    }
  });

  it('rejects invalid coordinates and oversized media uploads', () => {
    const badCoords = CreateIncidentRequestSchema.safeParse({
      location: { latitude: 120, longitude: 77.209 },
    });
    expect(badCoords.success).toBe(false);

    const badMedia = PresignMediaRequestSchema.safeParse({
      mediaType: 'VIDEO',
      mimeType: 'video/mp4',
      sizeBytes: 250 * 1024 * 1024, // 250 MB > 100 MB limit
    });
    expect(badMedia.success).toBe(false);
  });

  it('validates WebSocket server events', () => {
    const event = WsServerEventSchema.safeParse({
      type: 'grid.understaffed',
      gridId: '883da1091bfffff',
      riskLevel: 'HIGH',
      availableAmbulances: 1,
      minRequired: 2,
      detectedAt: '2026-12-15T12:00:00Z',
    });
    expect(event.success).toBe(true);
  });

  it('enforces privacy masking for unassigned responders and closed incidents', () => {
    expect(
      canViewSensitiveIncidentDetails({
        viewerRole: 'AMBULANCE',
        isCreator: false,
        isAssignedResponder: false,
        incidentStatus: 'ALERTING',
      }),
    ).toBe(false);

    expect(
      canViewSensitiveIncidentDetails({
        viewerRole: 'AMBULANCE',
        isCreator: false,
        isAssignedResponder: true,
        incidentStatus: 'DISPATCHED',
      }),
    ).toBe(true);

    expect(
      canViewSensitiveIncidentDetails({
        viewerRole: 'AMBULANCE',
        isCreator: false,
        isAssignedResponder: true,
        incidentStatus: 'RESOLVED',
      }),
    ).toBe(false);
  });
});
