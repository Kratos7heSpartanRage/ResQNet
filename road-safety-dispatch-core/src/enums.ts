import { z } from 'zod';

export const UserRoleSchema = z.enum([
  'BYSTANDER',
  'AMBULANCE',
  'PROFESSIONAL',
  'ADMIN',
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const ResponderTypeSchema = z.enum(['AMBULANCE', 'PROFESSIONAL']);
export type ResponderType = z.infer<typeof ResponderTypeSchema>;

export const VerificationStatusSchema = z.enum([
  'PENDING',
  'VERIFIED',
  'SUSPENDED',
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

/**
 * Granular operational status tags for ambulances and trained professionals.
 * Only `AVAILABLE` units count toward the minimum-2-per-grid readiness target.
 */
export const OperationalStatusSchema = z.enum([
  'AVAILABLE',
  'DISPATCHED',
  'EN_ROUTE_TO_SCENE',
  'ON_SCENE',
  'TRANSPORTING',
  'RETURNING',
  'ON_BREAK',
  'MAINTENANCE',
  'OFFLINE',
]);
export type OperationalStatus = z.infer<typeof OperationalStatusSchema>;

export const IncidentStatusSchema = z.enum([
  'REPORTED',
  'ALERTING',
  'DISPATCHED',
  'EN_ROUTE',
  'ARRIVED_ON_SCENE',
  'TRANSPORTING',
  'RESOLVED',
  'CANCELLED',
  'FALSE_ALARM',
]);
export type IncidentStatus = z.infer<typeof IncidentStatusSchema>;

export const AssignmentRoleSchema = z.enum([
  'PRIMARY_AMBULANCE',
  'FIRST_RESPONDER_PRO',
]);
export type AssignmentRole = z.infer<typeof AssignmentRoleSchema>;

export const AssignmentStatusSchema = z.enum([
  'ACTIVE',
  'CANCELLED',
  'COMPLETED',
]);
export type AssignmentStatus = z.infer<typeof AssignmentStatusSchema>;

export const SeverityEstimateSchema = z.enum([
  'CRITICAL',
  'HIGH',
  'MEDIUM',
  'LOW',
  'UNKNOWN',
]);
export type SeverityEstimate = z.infer<typeof SeverityEstimateSchema>;

export const GridRiskLevelSchema = z.enum(['HIGH', 'MEDIUM', 'NORMAL']);
export type GridRiskLevel = z.infer<typeof GridRiskLevelSchema>;

export const MediaTypeSchema = z.enum(['VIDEO', 'IMAGE']);
export type MediaType = z.infer<typeof MediaTypeSchema>;

export const UploadStatusSchema = z.enum(['PENDING', 'UPLOADED', 'FAILED']);
export type UploadStatus = z.infer<typeof UploadStatusSchema>;

export const ErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT_ALREADY_CLAIMED',
  'INVALID_STATE_TRANSITION',
  'STALE_VERSION',
  'RATE_LIMITED',
  'MEDIA_LIMIT_EXCEEDED',
  'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
