import type {
  AcceptIncidentResponse,
  ApiError,
  AuthResponse,
  Coordinates,
  CreateIncidentRequest,
  CreateIncidentResponse,
  GridCoverageResponse,
  IncidentDetailResponse,
  IncidentMedia,
  IncidentStatus,
  LoginRequest,
  OperationalStatus,
  PatchIncidentRequest,
  PresignMediaRequest,
  PresignMediaResponse,
  RegisterRequest,
  ResponderSummary,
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

async function requestJson<T>(
  path: string,
  options: RequestInit & { token?: string | null; bystanderToken?: string | null } = {},
): Promise<T> {
  const { token, bystanderToken, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (rest.body && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }
  if (bystanderToken) {
    mergedHeaders.set('X-Bystander-Token', bystanderToken);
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

  listIncidents(token?: string | null): Promise<{ incidents: IncidentDetailResponse[] }> {
    return requestJson<{ incidents: IncidentDetailResponse[] }>('/incidents', {
      token,
    });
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
  ): Promise<IncidentDetailResponse> {
    return requestJson<IncidentDetailResponse>(`/incidents/${incidentId}`, {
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
  ): Promise<IncidentMedia> {
    return requestJson<IncidentMedia>(`/incidents/${incidentId}/media/confirm`, {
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
  ): Promise<IncidentDetailResponse> {
    return requestJson<IncidentDetailResponse>(`/incidents/${incidentId}/status`, {
      method: 'POST',
      token,
      body: JSON.stringify({ status, expectedVersion }),
    });
  },

  updateResponderLocation(location: Coordinates, token: string): Promise<ResponderSummary> {
    return requestJson<ResponderSummary>('/responders/me/location', {
      method: 'PUT',
      token,
      body: JSON.stringify({ location }),
    });
  },

  updateResponderStatus(
    operationalStatus: OperationalStatus,
    token: string,
  ): Promise<{ operationalStatus: OperationalStatus }> {
    return requestJson<{ operationalStatus: OperationalStatus }>('/responders/me/status', {
      method: 'PUT',
      token,
      body: JSON.stringify({ operationalStatus }),
    });
  },

  listResponders(): Promise<{ responders: ResponderSummary[] }> {
    return requestJson<{ responders: ResponderSummary[] }>('/responders');
  },

  getGridCoverage(): Promise<GridCoverageResponse> {
    return requestJson<GridCoverageResponse>('/grids/coverage');
  },
};
