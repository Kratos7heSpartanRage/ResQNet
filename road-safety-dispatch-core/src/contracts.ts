import { z } from 'zod';
import {
  AssignmentRoleSchema,
  ErrorCodeSchema,
  GridRiskLevelSchema,
  IncidentStatusSchema,
  MediaTypeSchema,
  OperationalStatusSchema,
  ResponderTypeSchema,
  SeverityEstimateSchema,
  UploadStatusSchema,
  UserRoleSchema,
  VerificationStatusSchema,
} from './enums.js';

export const CoordinatesSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().nonnegative().optional(),
});
export type Coordinates = z.infer<typeof CoordinatesSchema>;

export const ApiErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  details: z.record(z.unknown()).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// --- Auth ---
export const RegisterRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20),
  email: z.string().email().optional(),
  password: z.string().min(8).max(128),
  role: UserRoleSchema,
  consentLocationShare: z.boolean().refine((v) => v === true, {
    message: 'Location sharing consent is required',
  }),
  responderProfile: z
    .object({
      responderType: ResponderTypeSchema,
      vehicleNumber: z.string().trim().max(40).optional(),
      licenseOrCertId: z.string().trim().min(2).max(80),
    })
    .optional(),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  phoneOrEmail: z.string().trim().min(3),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  role: UserRoleSchema,
  name: z.string(),
  phone: z.string(),
  isVerified: z.boolean(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthResponseSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  user: AuthUserSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// --- Incidents ---
export const OptionalIncidentDetailsSchema = z.object({
  vehicleCount: z.number().int().min(1).max(100).optional(),
  injuredCountEstimate: z.number().int().min(0).max(200).optional(),
  victimsTrapped: z.boolean().optional(),
  victimsUnconscious: z.boolean().optional(),
  fireOrFuelLeak: z.boolean().optional(),
  roadBlocked: z.boolean().optional(),
  landmarkDescription: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type OptionalIncidentDetails = z.infer<typeof OptionalIncidentDetailsSchema>;

/**
 * Phase 1 SOS payload: intentionally minimal so dispatch starts in < 2 seconds.
 */
export const CreateIncidentRequestSchema = z.object({
  location: CoordinatesSchema,
  reportedAtClient: z.string().datetime().optional(),
  severityEstimate: SeverityEstimateSchema.default('UNKNOWN'),
  bystanderPhoneTemp: z.string().trim().min(7).max(20).optional(),
  consentContactShare: z.boolean().default(true),
  optionalDetails: OptionalIncidentDetailsSchema.optional(),
});
export type CreateIncidentRequest = z.infer<typeof CreateIncidentRequestSchema>;

export const CreateIncidentResponseSchema = z.object({
  incidentId: z.string().uuid(),
  status: IncidentStatusSchema,
  gridId: z.string(),
  bystanderToken: z.string(),
  reportedAt: z.string().datetime(),
  alertedAmbulanceCount: z.number().int().nonnegative(),
  alertedProfessionalCount: z.number().int().nonnegative(),
});
export type CreateIncidentResponse = z.infer<typeof CreateIncidentResponseSchema>;

export const PatchIncidentRequestSchema = z.object({
  severityEstimate: SeverityEstimateSchema.optional(),
  optionalDetails: OptionalIncidentDetailsSchema.optional(),
  bystanderPhoneTemp: z.string().trim().min(7).max(20).optional(),
});
export type PatchIncidentRequest = z.infer<typeof PatchIncidentRequestSchema>;

export const IncidentMediaSchema = z.object({
  id: z.string().uuid(),
  mediaType: MediaTypeSchema,
  mimeType: z.string(),
  sizeBytes: z.number().int().positive(),
  uploadStatus: UploadStatusSchema,
  signedReadUrl: z.string().url().optional(),
  createdAt: z.string().datetime(),
});
export type IncidentMedia = z.infer<typeof IncidentMediaSchema>;

export const AssignedResponderInfoSchema = z.object({
  responderId: z.string().uuid(),
  assignmentRole: AssignmentRoleSchema,
  name: z.string(),
  phone: z.string(),
  vehicleNumber: z.string().optional(),
  operationalStatus: OperationalStatusSchema,
  currentLocation: CoordinatesSchema.optional(),
  acceptedAt: z.string().datetime(),
});
export type AssignedResponderInfo = z.infer<typeof AssignedResponderInfoSchema>;

export const IncidentDetailResponseSchema = z.object({
  id: z.string().uuid(),
  status: IncidentStatusSchema,
  gridId: z.string(),
  location: CoordinatesSchema,
  severityEstimate: SeverityEstimateSchema,
  optionalDetails: OptionalIncidentDetailsSchema.nullable(),
  bystanderContact: z
    .object({
      name: z.string().optional(),
      phone: z.string().optional(),
    })
    .nullable(),
  assignedResponders: z.array(AssignedResponderInfoSchema),
  media: z.array(IncidentMediaSchema),
  version: z.number().int().nonnegative(),
  reportedAt: z.string().datetime(),
  dispatchedAt: z.string().datetime().nullable(),
  arrivedAt: z.string().datetime().nullable(),
  resolvedAt: z.string().datetime().nullable(),
});
export type IncidentDetailResponse = z.infer<typeof IncidentDetailResponseSchema>;

export const AcceptIncidentResponseSchema = z.object({
  incidentId: z.string().uuid(),
  assignmentRole: AssignmentRoleSchema,
  incidentStatus: IncidentStatusSchema,
  responderStatus: OperationalStatusSchema,
  incidentLocation: CoordinatesSchema,
  bystanderPhone: z.string().nullable(),
  optionalDetails: OptionalIncidentDetailsSchema.nullable(),
});
export type AcceptIncidentResponse = z.infer<typeof AcceptIncidentResponseSchema>;

export const UpdateIncidentStatusRequestSchema = z.object({
  status: IncidentStatusSchema,
  expectedVersion: z.number().int().nonnegative().optional(),
  reason: z.string().trim().max(300).optional(),
});
export type UpdateIncidentStatusRequest = z.infer<
  typeof UpdateIncidentStatusRequestSchema
>;

// --- Media Pre-sign & Confirm ---
export const PresignMediaRequestSchema = z.object({
  mediaType: MediaTypeSchema,
  mimeType: z.enum([
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'image/jpeg',
    'image/png',
    'image/webp',
  ]),
  sizeBytes: z.number().int().positive().max(100 * 1024 * 1024), // 100 MB max
});
export type PresignMediaRequest = z.infer<typeof PresignMediaRequestSchema>;

export const PresignMediaResponseSchema = z.object({
  mediaId: z.string().uuid(),
  uploadUrl: z.string().url(),
  storageKey: z.string(),
  expiresAt: z.string().datetime(),
});
export type PresignMediaResponse = z.infer<typeof PresignMediaResponseSchema>;

export const ConfirmMediaRequestSchema = z.object({
  mediaId: z.string().uuid(),
  uploadStatus: z.enum(['UPLOADED', 'FAILED']),
});
export type ConfirmMediaRequest = z.infer<typeof ConfirmMediaRequestSchema>;

// --- Responders & Grids ---
export const UpdateResponderLocationRequestSchema = z.object({
  location: CoordinatesSchema,
});
export type UpdateResponderLocationRequest = z.infer<
  typeof UpdateResponderLocationRequestSchema
>;

export const UpdateResponderStatusRequestSchema = z.object({
  operationalStatus: OperationalStatusSchema,
});
export type UpdateResponderStatusRequest = z.infer<
  typeof UpdateResponderStatusRequestSchema
>;

export const ResponderSummarySchema = z.object({
  userId: z.string().uuid(),
  name: z.string(),
  responderType: ResponderTypeSchema,
  vehicleNumber: z.string().nullable(),
  verificationStatus: VerificationStatusSchema,
  operationalStatus: OperationalStatusSchema,
  currentLocation: CoordinatesSchema.nullable(),
  currentGridId: z.string().nullable(),
  lastSeenAt: z.string().datetime(),
});
export type ResponderSummary = z.infer<typeof ResponderSummarySchema>;

export const GridCoverageItemSchema = z.object({
  gridId: z.string(),
  name: z.string().nullable(),
  riskLevel: GridRiskLevelSchema,
  minAmbulances: z.number().int().nonnegative(),
  availableAmbulances: z.number().int().nonnegative(),
  isUnderstaffed: z.boolean(),
  deficit: z.number().int().nonnegative(),
  statusBreakdown: z.record(OperationalStatusSchema, z.number().int().nonnegative()),
  boundaryGeoJson: z.array(z.tuple([z.number(), z.number()])),
});
export type GridCoverageItem = z.infer<typeof GridCoverageItemSchema>;

export const GridCoverageResponseSchema = z.object({
  generatedAt: z.string().datetime(),
  totalUnderstaffedGrids: z.number().int().nonnegative(),
  grids: z.array(GridCoverageItemSchema),
});
export type GridCoverageResponse = z.infer<typeof GridCoverageResponseSchema>;

// --- WebSocket Events ---
export const WsClientEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('subscribe.incident'),
    incidentId: z.string().uuid(),
  }),
  z.object({
    type: z.literal('subscribe.responder'),
  }),
  z.object({
    type: z.literal('subscribe.ops'),
  }),
  z.object({
    type: z.literal('responder.heartbeat'),
    location: CoordinatesSchema,
  }),
]);
export type WsClientEvent = z.infer<typeof WsClientEventSchema>;

export const WsServerEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('incident.alert'),
    incidentId: z.string().uuid(),
    gridId: z.string(),
    approximateLocation: CoordinatesSchema,
    severityEstimate: SeverityEstimateSchema,
    distanceMeters: z.number().nonnegative(),
    estimatedEtaSeconds: z.number().nonnegative(),
    wave: z.number().int().nonnegative(),
    reportedAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('incident.claimed'),
    incidentId: z.string().uuid(),
    claimedByRole: AssignmentRoleSchema,
  }),
  z.object({
    type: z.literal('incident.updated'),
    incidentId: z.string().uuid(),
    status: IncidentStatusSchema,
    version: z.number().int().nonnegative(),
    updatedAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('responder.location'),
    incidentId: z.string().uuid(),
    responderId: z.string().uuid(),
    operationalStatus: OperationalStatusSchema,
    location: CoordinatesSchema,
    updatedAt: z.string().datetime(),
  }),
  z.object({
    type: z.literal('grid.understaffed'),
    gridId: z.string(),
    riskLevel: GridRiskLevelSchema,
    availableAmbulances: z.number().int().nonnegative(),
    minRequired: z.number().int().nonnegative(),
    detectedAt: z.string().datetime(),
  }),
]);
export type WsServerEvent = z.infer<typeof WsServerEventSchema>;

/**
 * Privacy helper: masks bystander contact details unless the viewer is the
 * bystander creator, an admin, or a responder actively assigned to the incident.
 */
export function canViewSensitiveIncidentDetails(params: {
  viewerRole: z.infer<typeof UserRoleSchema>;
  isCreator: boolean;
  isAssignedResponder: boolean;
  incidentStatus: z.infer<typeof IncidentStatusSchema>;
}): boolean {
  if (params.incidentStatus === 'RESOLVED' || params.incidentStatus === 'CANCELLED' || params.incidentStatus === 'FALSE_ALARM') {
    return params.viewerRole === 'ADMIN';
  }
  return params.viewerRole === 'ADMIN' || params.isCreator || params.isAssignedResponder;
}
