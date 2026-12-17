import type {
  AcceptIncidentResponse,
  ApiError,
  AuthResponse,
  Coordinates,
  CreateIncidentRequest,
  CreateIncidentResponse,
  GridCoverageResponse,
  IncidentDetailResponse,
  IncidentStatus,
  LoginRequest,
  OperationalStatus,
  PatchIncidentRequest,
  PresignMediaRequest,
  PresignMediaResponse,
  RegisterRequest,
  ResponderSummary,
  ResponderType,
  SeverityEstimate,
  UploadStatus,
  VerificationStatus,
} from '@samplewave-51bit/dispatch-core';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

export class ApiRequestError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

export interface PatchIncidentResponse {
  incidentId: string;
  status: IncidentStatus;
  version: number;
}

export interface UpdateIncidentStatusResponse {
  incidentId: string;
  status: IncidentStatus;
  version: number;
  responderStatus: OperationalStatus;
}

export interface ConfirmMediaResponse {
  mediaId: string;
  uploadStatus: UploadStatus;
}

export interface ResponderAssignmentItem {
  assignmentId: string;
  incidentId: string;
  assignmentRole: string;
  assignmentStatus: string;
  acceptedAt: string;
  incidentStatus: IncidentStatus;
  severityEstimate: SeverityEstimate;
  gridId: string;
  location: Coordinates;
}

export interface AdminResponderItem {
  userId: string;
  name: string;
  phone: string;
  responderType: ResponderType;
  vehicleNumber: string | null;
  licenseOrCertId: string;
  verificationStatus: VerificationStatus;
  operationalStatus: OperationalStatus;
  currentGridId: string | null;
  lastSeenAt: string | null;
}

export interface AdminIncidentFeedItem {
  id: string;
  status: IncidentStatus;
  gridId: string;
  severityEstimate: SeverityEstimate;
  assignedAmbulanceId: string | null;
  location: Coordinates;
  version: number;
  reportedAt: string;
  dispatchedAt: string | null;
  resolvedAt: string | null;
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { token?: string | null; bystanderToken?: string | null } = {},
): Promise<T> {
  const { token, bystanderToken, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (rest.body && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  const effectiveBearer = token ?? bystanderToken;
  if (effectiveBearer) {
    mergedHeaders.set('Authorization', `Bearer ${effectiveBearer}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: mergedHeaders,
  });

  if (!response.ok) {
    const errBody = (await response.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(
      response.status,
      errBody?.code ?? 'INTERNAL_ERROR',
      errBody?.message ?? `Request failed (${response.status})`,
    );
  }

  return (await response.json()) as T;
}

export const apiClient = {
  register(payload: RegisterRequest): Promise<AuthResponse> {
    return requestJson<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: LoginRequest): Promise<AuthResponse> {
    return requestJson<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createIncident(payload: CreateIncidentRequest): Promise<CreateIncidentResponse> {
    return requestJson<CreateIncidentResponse>('/incidents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  listIncidents(
    token: string,
  ): Promise<{ items: AdminIncidentFeedItem[]; limit: number; offset: number }> {
    return requestJson<{ items: AdminIncidentFeedItem[]; limit: number; offset: number }>(
      '/incidents',
      { token },
    );
  },

  getIncident(
    incidentId: string,
    opts: { token?: string | null; bystanderToken?: string | null } = {},
  ): Promise<IncidentDetailResponse> {
    return requestJson<IncidentDetailResponse>(`/incidents/${incidentId}`, opts);
  },

  patchIncident(
    incidentId: string,
    payload: PatchIncidentRequest,
    opts: { token?: string | null; bystanderToken?: string | null },
  ): Promise<PatchIncidentResponse> {
    return requestJson<PatchIncidentResponse>(`/incidents/${incidentId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      ...opts,
    });
  },

  presignMedia(
    incidentId: string,
    payload: PresignMediaRequest,
    bystanderToken: string | null,
  ): Promise<PresignMediaResponse> {
    return requestJson<PresignMediaResponse>(`/incidents/${incidentId}/media/presign`, {
      method: 'POST',
      body: JSON.stringify(payload),
      bystanderToken,
    });
  },

  confirmMedia(
    incidentId: string,
    payload: { mediaId: string; uploadStatus: 'UPLOADED' | 'FAILED' },
    bystanderToken: string | null,
  ): Promise<ConfirmMediaResponse> {
    return requestJson<ConfirmMediaResponse>(`/incidents/${incidentId}/media/confirm`, {
      method: 'POST',
      body: JSON.stringify(payload),
      bystanderToken,
    });
  },

  acceptIncident(incidentId: string, token: string): Promise<AcceptIncidentResponse> {
    return requestJson<AcceptIncidentResponse>(`/incidents/${incidentId}/accept`, {
      method: 'POST',
      token,
    });
  },

  updateIncidentStatus(
    incidentId: string,
    status: IncidentStatus,
    token: string,
    expectedVersion?: number,
  ): Promise<UpdateIncidentStatusResponse> {
    return requestJson<UpdateIncidentStatusResponse>(`/incidents/${incidentId}/status`, {
      method: 'POST',
      token,
      body: JSON.stringify({ status, expectedVersion }),
    });
  },

  getMyResponderProfile(token: string): Promise<ResponderSummary> {
    return requestJson<ResponderSummary>('/responders/me', { token });
  },

  getMyAssignments(token: string): Promise<{ items: ResponderAssignmentItem[] }> {
    return requestJson<{ items: ResponderAssignmentItem[] }>('/responders/me/assignments', {
      token,
    });
  },

  updateResponderLocation(
    location: Coordinates,
    token: string,
  ): Promise<{
    userId: string;
    currentGridId: string;
    operationalStatus: OperationalStatus;
    lastSeenAt: string;
  }> {
    return requestJson('/responders/me/location', {
      method: 'PUT',
      token,
      body: JSON.stringify({ location }),
    });
  },

  updateResponderStatus(
    operationalStatus: OperationalStatus,
    token: string,
  ): Promise<{ userId?: string; operationalStatus: OperationalStatus }> {
    return requestJson('/responders/me/status', {
      method: 'PUT',
      token,
      body: JSON.stringify({ operationalStatus }),
    });
  },

  listAdminResponders(
    token: string,
  ): Promise<{ items: AdminResponderItem[]; limit: number; offset: number }> {
    return requestJson('/admin/responders', { token });
  },

  updateResponderVerification(
    responderId: string,
    verificationStatus: VerificationStatus,
    token: string,
  ): Promise<{ userId: string; verificationStatus: VerificationStatus }> {
    return requestJson(`/admin/responders/${responderId}/verification`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ verificationStatus }),
    });
  },

  listResponders(): Promise<{ responders: ResponderSummary[] }> {
    return requestJson<{ responders: ResponderSummary[] }>('/responders');
  },

  getGridCoverage(token?: string | null): Promise<GridCoverageResponse> {
    return requestJson<GridCoverageResponse>('/grids/coverage', { token });
  },
};
