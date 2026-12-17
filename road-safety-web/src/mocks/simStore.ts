import {
  type AllocatableResponder,
  type AssignedResponderInfo,
  type AuthUser,
  type Coordinates,
  type CreateIncidentRequest,
  type CreateIncidentResponse,
  type GridCoverageResponse,
  type IncidentDetailResponse,
  type IncidentMedia,
  type IncidentStatus,
  type OperationalStatus,
  type PatchIncidentRequest,
  type ResponderSummary,
  type SeverityEstimate,
  type UserRole,
  type WsServerEvent,
  BENGALURU_DEFAULT_CENTER,
  FIXTURE_IDS,
  canViewSensitiveIncidentDetails,
  evaluateGridReadiness,
  getApproximateLocation,
  getBengaluruSeedGrids,
  getGridCenter,
  getGridId,
  mapIncidentStatusToResponderStatus,
  selectRespondersForIncident,
  transitionIncident,
  transitionResponderStatusManual,
} from '@samplewave-51bit/dispatch-core';

interface StoredUser extends AuthUser {
  password: string;
  responderType?: 'AMBULANCE' | 'PROFESSIONAL';
  vehicleNumber?: string | null;
  licenseOrCertId?: string;
  verificationStatus?: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
  operationalStatus?: OperationalStatus;
  currentLocation?: Coordinates | null;
  currentGridId?: string | null;
  lastSeenAt?: string;
}

interface StoredIncident {
  id: string;
  bystanderToken: string;
  creatorUserId: string | null;
  status: IncidentStatus;
  gridId: string;
  location: Coordinates;
  severityEstimate: SeverityEstimate;
  optionalDetails: IncidentDetailResponse['optionalDetails'];
  bystanderPhoneTemp: string | null;
  consentContactShare: boolean;
  assignedResponders: AssignedResponderInfo[];
  media: IncidentMedia[];
  version: number;
  reportedAt: string;
  dispatchedAt: string | null;
  arrivedAt: string | null;
  resolvedAt: string | null;
}

export type WsListener = (event: WsServerEvent) => void;

const SEED_GRIDS = getBengaluruSeedGrids();

function makeUuid(prefix: string, n: number): string {
  const hex = n.toString(16).padStart(12, '0');
  return `${prefix}-0000-4000-8000-${hex}`;
}

class SimStore {
  private users = new Map<string, StoredUser>();
  private incidents = new Map<string, StoredIncident>();
  private mediaRegistry = new Map<
    string,
    { incidentId: string; media: IncidentMedia }
  >();
  private wsListeners = new Set<WsListener>();
  private seq = 100;
  public simulateUploadFailureOnce = false;
  public simulateUploadAlwaysFail = false;

  constructor() {
    this.reset();
  }

  public reset(): void {
    this.users.clear();
    this.incidents.clear();
    this.mediaRegistry.clear();
    this.seq = 100;
    this.simulateUploadFailureOnce = false;
    this.simulateUploadAlwaysFail = false;

    const silkBoard = SEED_GRIDS[0]!;
    const hebbal = SEED_GRIDS[1]!;
    const krPuram = SEED_GRIDS[2]!;
    const marathahalli = SEED_GRIDS[3]!;
    const eCity = SEED_GRIDS[4]!;

    const nowIso = new Date().toISOString();

    const seedUsers: StoredUser[] = [
      {
        id: FIXTURE_IDS.ambulance1,
        role: 'AMBULANCE',
        name: 'KA-01-EM-1081 (Silk Board)',
        phone: '+919800001081',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1081',
        licenseOrCertId: 'KA-ALS-1081',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 12.9176, longitude: 77.6238 },
        currentGridId: silkBoard.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: FIXTURE_IDS.ambulance2,
        role: 'AMBULANCE',
        name: 'KA-01-EM-1082 (Silk Board)',
        phone: '+919800001082',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1082',
        licenseOrCertId: 'KA-ALS-1082',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 12.9182, longitude: 77.6244 },
        currentGridId: silkBoard.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: FIXTURE_IDS.ambulance3,
        role: 'AMBULANCE',
        name: 'KA-01-EM-1083 (Hebbal)',
        phone: '+919800001083',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1083',
        licenseOrCertId: 'KA-BLS-1083',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'ON_BREAK',
        currentLocation: { latitude: 13.0358, longitude: 77.597 },
        currentGridId: hebbal.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '22222222-2222-4222-8222-222222222204',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1084 (Hebbal)',
        phone: '+919800001084',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1084',
        licenseOrCertId: 'KA-ALS-1084',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 13.0362, longitude: 77.5974 },
        currentGridId: hebbal.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '22222222-2222-4222-8222-222222222205',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1085 (KR Puram)',
        phone: '+919800001085',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1085',
        licenseOrCertId: 'KA-ALS-1085',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 13.0012, longitude: 77.6956 },
        currentGridId: krPuram.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '22222222-2222-4222-8222-222222222206',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1086 (KR Puram)',
        phone: '+919800001086',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1086',
        licenseOrCertId: 'KA-BLS-1086',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 13.0018, longitude: 77.696 },
        currentGridId: krPuram.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '22222222-2222-4222-8222-222222222207',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1087 (Marathahalli)',
        phone: '+919800001087',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1087',
        licenseOrCertId: 'KA-ALS-1087',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 12.9591, longitude: 77.6974 },
        currentGridId: marathahalli.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '22222222-2222-4222-8222-222222222208',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1088 (Marathahalli)',
        phone: '+919800001088',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1088',
        licenseOrCertId: 'KA-ALS-1088',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 12.9595, longitude: 77.6979 },
        currentGridId: marathahalli.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '22222222-2222-4222-8222-222222222209',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1089 (Marathahalli Surplus)',
        phone: '+919800001089',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1089',
        licenseOrCertId: 'KA-BLS-1089',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 12.9585, longitude: 77.6968 },
        currentGridId: marathahalli.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '22222222-2222-4222-8222-222222222210',
        role: 'AMBULANCE',
        name: 'KA-01-EM-1090 (E-City)',
        phone: '+919800001090',
        password: 'demo-password',
        isVerified: true,
        responderType: 'AMBULANCE',
        vehicleNumber: 'KA-01-G-1090',
        licenseOrCertId: 'KA-ALS-1090',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 12.8452, longitude: 77.6602 },
        currentGridId: eCity.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: FIXTURE_IDS.professional1,
        role: 'PROFESSIONAL',
        name: 'Dr. Meera Nair (Trauma Pro)',
        phone: '+919800003301',
        password: 'demo-password',
        isVerified: true,
        responderType: 'PROFESSIONAL',
        vehicleNumber: null,
        licenseOrCertId: 'KMC-TRAUMA-9012',
        verificationStatus: 'VERIFIED',
        operationalStatus: 'AVAILABLE',
        currentLocation: { latitude: 12.921, longitude: 77.621 },
        currentGridId: silkBoard.gridId,
        lastSeenAt: nowIso,
      },
      {
        id: '99999999-9999-4999-8999-999999999901',
        role: 'ADMIN',
        name: 'Operations Admin',
        phone: '+919900000001',
        password: 'Admin@RoadSafety123!',
        isVerified: true,
      },
      {
        id: '99999999-9999-4999-8999-999999999902',
        role: 'ADMIN',
        name: 'Ops Commander (Bengaluru)',
        phone: '+919800009999',
        password: 'demo-password',
        isVerified: true,
      },
    ];

    for (const u of seedUsers) {
      this.users.set(u.id, u);
    }
  }

  public subscribeWs(listener: WsListener): () => void {
    this.wsListeners.add(listener);
    return () => {
      this.wsListeners.delete(listener);
    };
  }

  private emitWs(event: WsServerEvent): void {
    for (const listener of this.wsListeners) {
      listener(event);
    }
  }

  public registerUser(input: {
    name: string;
    phone: string;
    password: string;
    role: UserRole;
    responderProfile?: {
      responderType: 'AMBULANCE' | 'PROFESSIONAL';
      vehicleNumber?: string;
      licenseOrCertId: string;
    };
  }): { accessToken: string; refreshToken: string; user: AuthUser } {
    this.seq += 1;
    const id = makeUuid('aaaaaaaa', this.seq);
    const loc = BENGALURU_DEFAULT_CENTER;
    const user: StoredUser = {
      id,
      role: input.role,
      name: input.name,
      phone: input.phone,
      password: input.password,
      isVerified: true,
      responderType: input.responderProfile?.responderType ?? (input.role === 'PROFESSIONAL' ? 'PROFESSIONAL' : 'AMBULANCE'),
      vehicleNumber: input.responderProfile?.vehicleNumber ?? null,
      licenseOrCertId: input.responderProfile?.licenseOrCertId ?? 'CERT-NEW',
      verificationStatus: 'VERIFIED',
      operationalStatus: 'AVAILABLE',
      currentLocation: loc,
      currentGridId: getGridId(loc),
      lastSeenAt: new Date().toISOString(),
    };
    this.users.set(id, user);
    return {
      accessToken: `mock-jwt:${id}`,
      refreshToken: `mock-refresh:${id}`,
      user: {
        id: user.id,
        role: user.role,
        name: user.name,
        phone: user.phone,
        isVerified: user.isVerified,
      },
    };
  }

  public login(phoneOrEmail: string): {
    accessToken: string;
    refreshToken: string;
    user: AuthUser;
  } | null {
    const found = Array.from(this.users.values()).find(
      (u) => u.phone === phoneOrEmail || u.id === phoneOrEmail || u.name.toLowerCase().includes(phoneOrEmail.toLowerCase()),
    );
    if (!found) return null;
    return {
      accessToken: `mock-jwt:${found.id}`,
      refreshToken: `mock-refresh:${found.id}`,
      user: {
        id: found.id,
        role: found.role,
        name: found.name,
        phone: found.phone,
        isVerified: found.isVerified,
      },
    };
  }

  public getUserByToken(authHeader: string | null): StoredUser | null {
    if (!authHeader) return null;
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token.startsWith('mock-jwt:')) return null;
    const userId = token.slice('mock-jwt:'.length);
    return this.users.get(userId) ?? null;
  }

  public getResponders(): ResponderSummary[] {
    return Array.from(this.users.values())
      .filter((u) => u.role === 'AMBULANCE' || u.role === 'PROFESSIONAL')
      .map((u) => ({
        userId: u.id,
        name: u.name,
        responderType: u.responderType ?? 'AMBULANCE',
        vehicleNumber: u.vehicleNumber ?? null,
        verificationStatus: u.verificationStatus ?? 'VERIFIED',
        operationalStatus: u.operationalStatus ?? 'OFFLINE',
        currentLocation: u.currentLocation ?? null,
        currentGridId: u.currentGridId ?? null,
        lastSeenAt: u.lastSeenAt ?? new Date().toISOString(),
      }));
  }

  public getAdminResponders(): Array<{
    userId: string;
    name: string;
    phone: string;
    responderType: 'AMBULANCE' | 'PROFESSIONAL';
    vehicleNumber: string | null;
    licenseOrCertId: string;
    verificationStatus: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
    operationalStatus: OperationalStatus;
    currentGridId: string | null;
    lastSeenAt: string | null;
  }> {
    return Array.from(this.users.values())
      .filter((u) => u.role === 'AMBULANCE' || u.role === 'PROFESSIONAL')
      .map((u) => ({
        userId: u.id,
        name: u.name,
        phone: u.phone,
        responderType: u.responderType ?? 'AMBULANCE',
        vehicleNumber: u.vehicleNumber ?? null,
        licenseOrCertId: u.licenseOrCertId ?? 'CERT-001',
        verificationStatus: u.verificationStatus ?? 'VERIFIED',
        operationalStatus: u.operationalStatus ?? 'OFFLINE',
        currentGridId: u.currentGridId ?? null,
        lastSeenAt: u.lastSeenAt ?? null,
      }));
  }

  public updateResponderVerification(
    userId: string,
    verificationStatus: 'PENDING' | 'VERIFIED' | 'SUSPENDED',
  ): boolean {
    const user = this.users.get(userId);
    if (!user) return false;
    user.verificationStatus = verificationStatus;
    user.isVerified = verificationStatus === 'VERIFIED';
    if (verificationStatus === 'SUSPENDED') {
      user.operationalStatus = 'OFFLINE';
    }
    return true;
  }

  public createIncident(
    payload: CreateIncidentRequest,
    creatorUserId: string | null = null,
  ): CreateIncidentResponse {
    this.seq += 1;
    const id = makeUuid('11111111', this.seq);
    const gridId = getGridId(payload.location);
    const nowIso = new Date().toISOString();
    const bystanderToken = `bystander-tok:${id}`;

    const incident: StoredIncident = {
      id,
      bystanderToken,
      creatorUserId,
      status: 'ALERTING',
      gridId,
      location: payload.location,
      severityEstimate: payload.severityEstimate ?? 'UNKNOWN',
      optionalDetails: payload.optionalDetails ?? null,
      bystanderPhoneTemp: payload.bystanderPhoneTemp ?? null,
      consentContactShare: payload.consentContactShare ?? true,
      assignedResponders: [],
      media: [],
      version: 1,
      reportedAt: nowIso,
      dispatchedAt: null,
      arrivedAt: null,
      resolvedAt: null,
    };
    this.incidents.set(id, incident);

    const allocatable: AllocatableResponder[] = Array.from(this.users.values())
      .filter((u) => u.role === 'AMBULANCE' || u.role === 'PROFESSIONAL')
      .map((u) => ({
        userId: u.id,
        responderType: u.responderType ?? 'AMBULANCE',
        verificationStatus: u.verificationStatus ?? 'VERIFIED',
        operationalStatus: u.operationalStatus ?? 'OFFLINE',
        currentLocation: u.currentLocation ?? null,
        currentGridId: u.currentGridId ?? null,
        lastSeenAt: u.lastSeenAt ? new Date(u.lastSeenAt) : new Date(),
      }));

    const plan = selectRespondersForIncident(payload.location, allocatable);
    const approx = getApproximateLocation(payload.location);
    const topCandidate = plan.ambulanceCandidates[0] ?? plan.professionalCandidates[0];

    this.emitWs({
      type: 'incident.alert',
      incidentId: id,
      gridId,
      approximateLocation: approx,
      severityEstimate: incident.severityEstimate,
      distanceMeters: topCandidate?.distanceMeters ?? 450,
      estimatedEtaSeconds: topCandidate?.estimatedEtaSeconds ?? 42,
      wave: topCandidate?.wave ?? 0,
      reportedAt: nowIso,
    });

    return {
      incidentId: id,
      status: incident.status,
      gridId,
      bystanderToken,
      reportedAt: nowIso,
      alertedAmbulanceCount: plan.ambulanceCandidates.length,
      alertedProfessionalCount: plan.professionalCandidates.length,
    };
  }

  public listIncidents(): IncidentDetailResponse[] {
    return Array.from(this.incidents.values())
      .sort((a, b) => b.reportedAt.localeCompare(a.reportedAt))
      .map((inc) => this.toDetailResponse(inc, 'ADMIN', false, false));
  }

  public getIncidentDetail(
    incidentId: string,
    viewer: { role: UserRole; userId: string | null; bystanderToken: string | null },
  ): IncidentDetailResponse | null {
    const inc = this.incidents.get(incidentId);
    if (!inc) return null;
    const isCreator =
      (viewer.bystanderToken !== null && viewer.bystanderToken === inc.bystanderToken) ||
      (viewer.userId !== null && viewer.userId === inc.creatorUserId);
    const isAssigned =
      viewer.userId !== null &&
      inc.assignedResponders.some((r) => r.responderId === viewer.userId);
    return this.toDetailResponse(inc, viewer.role, isCreator, isAssigned);
  }

  private toDetailResponse(
    inc: StoredIncident,
    viewerRole: UserRole,
    isCreator: boolean,
    isAssignedResponder: boolean,
  ): IncidentDetailResponse {
    const canSeeSensitive = canViewSensitiveIncidentDetails({
      viewerRole,
      isCreator,
      isAssignedResponder,
      incidentStatus: inc.status,
    });

    const location =
      inc.status === 'ALERTING' && !canSeeSensitive
        ? getApproximateLocation(inc.location)
        : inc.location;

    return {
      id: inc.id,
      status: inc.status,
      gridId: inc.gridId,
      location,
      severityEstimate: inc.severityEstimate,
      optionalDetails: inc.optionalDetails,
      bystanderContact:
        canSeeSensitive && inc.bystanderPhoneTemp
          ? { phone: inc.bystanderPhoneTemp }
          : null,
      assignedResponders: inc.assignedResponders,
      media: inc.media.map((m) => ({
        ...m,
        signedReadUrl: canSeeSensitive ? m.signedReadUrl : undefined,
      })),
      version: inc.version,
      reportedAt: inc.reportedAt,
      dispatchedAt: inc.dispatchedAt,
      arrivedAt: inc.arrivedAt,
      resolvedAt: inc.resolvedAt,
    };
  }

  public patchIncident(
    incidentId: string,
    patch: PatchIncidentRequest,
    bystanderToken: string | null,
    userId: string | null,
  ): { ok: true; data: IncidentDetailResponse } | { ok: false; status: number; code: string; message: string } {
    const inc = this.incidents.get(incidentId);
    if (!inc) {
      return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Incident not found' };
    }
    const isCreator =
      bystanderToken === inc.bystanderToken || (userId !== null && userId === inc.creatorUserId);
    if (!isCreator) {
      return { ok: false, status: 403, code: 'FORBIDDEN', message: 'Not authorized to update incident' };
    }
    if (patch.severityEstimate) {
      inc.severityEstimate = patch.severityEstimate;
    }
    if (patch.bystanderPhoneTemp) {
      inc.bystanderPhoneTemp = patch.bystanderPhoneTemp;
    }
    if (patch.optionalDetails) {
      inc.optionalDetails = {
        ...(inc.optionalDetails ?? {}),
        ...patch.optionalDetails,
      };
    }
    inc.version += 1;
    this.emitWs({
      type: 'incident.updated',
      incidentId: inc.id,
      status: inc.status,
      version: inc.version,
      updatedAt: new Date().toISOString(),
    });
    return { ok: true, data: this.toDetailResponse(inc, 'BYSTANDER', true, false) };
  }

  public presignMedia(
    incidentId: string,
    input: { mediaType: 'VIDEO' | 'IMAGE'; mimeType: string; sizeBytes: number },
  ): { mediaId: string; uploadUrl: string; storageKey: string; expiresAt: string } | null {
    const inc = this.incidents.get(incidentId);
    if (!inc) return null;
    this.seq += 1;
    const mediaId = makeUuid('44444444', this.seq);
    const storageKey = `incidents/${incidentId}/${mediaId}`;
    const item: IncidentMedia = {
      id: mediaId,
      mediaType: input.mediaType,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploadStatus: 'PENDING',
      createdAt: new Date().toISOString(),
    };
    inc.media.push(item);
    this.mediaRegistry.set(mediaId, { incidentId, media: item });
    return {
      mediaId,
      uploadUrl: `/mock-storage/${encodeURIComponent(storageKey)}`,
      storageKey,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
  }

  public confirmMedia(
    incidentId: string,
    mediaId: string,
    uploadStatus: 'UPLOADED' | 'FAILED',
  ): IncidentMedia | null {
    const entry = this.mediaRegistry.get(mediaId);
    if (!entry || entry.incidentId !== incidentId) return null;
    entry.media.uploadStatus = uploadStatus;
    if (uploadStatus === 'UPLOADED') {
      entry.media.signedReadUrl = `https://storage.resqnet.local/signed/${mediaId}`;
    }
    const inc = this.incidents.get(incidentId);
    if (inc) {
      inc.version += 1;
      this.emitWs({
        type: 'incident.updated',
        incidentId: inc.id,
        status: inc.status,
        version: inc.version,
        updatedAt: new Date().toISOString(),
      });
    }
    return entry.media;
  }

  public acceptIncident(
    incidentId: string,
    responderUserId: string,
  ):
    | { ok: true; data: Record<string, unknown> }
    | { ok: false; status: number; code: string; message: string } {
    const inc = this.incidents.get(incidentId);
    if (!inc) {
      return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Incident not found' };
    }
    const responder = this.users.get(responderUserId);
    if (!responder || (responder.role !== 'AMBULANCE' && responder.role !== 'PROFESSIONAL')) {
      return { ok: false, status: 403, code: 'FORBIDDEN', message: 'Responder role required' };
    }

    const isAmbulance = responder.role === 'AMBULANCE';
    if (isAmbulance) {
      const alreadyClaimed = inc.assignedResponders.some(
        (r) => r.assignmentRole === 'PRIMARY_AMBULANCE',
      );
      if (alreadyClaimed || inc.status !== 'ALERTING') {
        return {
          ok: false,
          status: 409,
          code: 'CONFLICT_ALREADY_CLAIMED',
          message: 'Incident already claimed by another ambulance unit',
        };
      }
    }

    const assignmentRole = isAmbulance ? 'PRIMARY_AMBULANCE' : 'FIRST_RESPONDER_PRO';
    const nowIso = new Date().toISOString();

    if (isAmbulance) {
      inc.status = 'DISPATCHED';
      inc.dispatchedAt = nowIso;
    }
    inc.version += 1;

    const responderOpStatus: OperationalStatus = 'DISPATCHED';
    responder.operationalStatus = responderOpStatus;
    responder.lastSeenAt = nowIso;

    inc.assignedResponders.push({
      responderId: responder.id,
      assignmentRole,
      name: responder.name,
      phone: responder.phone,
      vehicleNumber: responder.vehicleNumber ?? undefined,
      operationalStatus: responderOpStatus,
      currentLocation: responder.currentLocation ?? undefined,
      acceptedAt: nowIso,
    });

    this.emitWs({
      type: 'incident.claimed',
      incidentId: inc.id,
      claimedByRole: assignmentRole,
    });
    this.emitWs({
      type: 'incident.updated',
      incidentId: inc.id,
      status: inc.status,
      version: inc.version,
      updatedAt: nowIso,
    });
    this.checkAndEmitGridUnderstaffed();

    return {
      ok: true,
      data: {
        incidentId: inc.id,
        assignmentRole,
        incidentStatus: inc.status,
        responderStatus: responderOpStatus,
        incidentLocation: inc.location,
        bystanderPhone: inc.consentContactShare ? inc.bystanderPhoneTemp : null,
        optionalDetails: inc.optionalDetails,
      },
    };
  }

  public updateIncidentStatus(
    incidentId: string,
    nextStatus: IncidentStatus,
    responderUserId: string,
  ):
    | { ok: true; data: IncidentDetailResponse }
    | { ok: false; status: number; code: string; message: string } {
    const inc = this.incidents.get(incidentId);
    if (!inc) {
      return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Incident not found' };
    }
    const transition = transitionIncident(inc.status, nextStatus);
    if (!transition.ok) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_STATE_TRANSITION',
        message: transition.error ?? 'Invalid state transition',
      };
    }

    const nowIso = new Date().toISOString();
    inc.status = nextStatus;
    inc.version += 1;
    if (nextStatus === 'ARRIVED_ON_SCENE') inc.arrivedAt = nowIso;
    if (nextStatus === 'RESOLVED' || nextStatus === 'CANCELLED' || nextStatus === 'FALSE_ALARM') {
      inc.resolvedAt = nowIso;
    }

    const mappedResponderStatus = mapIncidentStatusToResponderStatus(nextStatus, 'AVAILABLE');
    for (const ar of inc.assignedResponders) {
      ar.operationalStatus = mappedResponderStatus;
      const user = this.users.get(ar.responderId);
      if (user) {
        user.operationalStatus = mappedResponderStatus;
        user.lastSeenAt = nowIso;
      }
      if (ar.responderId === responderUserId || ar.currentLocation) {
        this.emitWs({
          type: 'responder.location',
          incidentId: inc.id,
          responderId: ar.responderId,
          operationalStatus: mappedResponderStatus,
          location: ar.currentLocation ?? inc.location,
          updatedAt: nowIso,
        });
      }
    }

    this.emitWs({
      type: 'incident.updated',
      incidentId: inc.id,
      status: inc.status,
      version: inc.version,
      updatedAt: nowIso,
    });
    this.checkAndEmitGridUnderstaffed();

    return { ok: true, data: this.toDetailResponse(inc, 'AMBULANCE', false, true) };
  }

  public hasActiveAssignment(userId: string): boolean {
    for (const inc of this.incidents.values()) {
      if (inc.status === 'RESOLVED' || inc.status === 'CANCELLED' || inc.status === 'FALSE_ALARM') {
        continue;
      }
      if (inc.assignedResponders.some((r) => r.responderId === userId)) {
        return true;
      }
    }
    return false;
  }

  public updateResponderStatus(
    userId: string,
    targetStatus: OperationalStatus,
  ):
    | { ok: true; operationalStatus: OperationalStatus }
    | { ok: false; status: number; code: string; message: string } {
    const user = this.users.get(userId);
    if (!user) {
      return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Responder not found' };
    }
    const active = this.hasActiveAssignment(userId);
    const res = transitionResponderStatusManual(
      user.operationalStatus ?? 'AVAILABLE',
      targetStatus,
      active,
    );
    if (!res.ok) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_STATE_TRANSITION',
        message: res.error ?? 'Cannot change responder status',
      };
    }
    user.operationalStatus = targetStatus;
    user.lastSeenAt = new Date().toISOString();
    this.checkAndEmitGridUnderstaffed();
    return { ok: true, operationalStatus: targetStatus };
  }

  public updateResponderLocation(userId: string, location: Coordinates): ResponderSummary | null {
    const user = this.users.get(userId);
    if (!user) return null;
    const nowIso = new Date().toISOString();
    user.currentLocation = location;
    user.currentGridId = getGridId(location);
    user.lastSeenAt = nowIso;

    for (const inc of this.incidents.values()) {
      const assigned = inc.assignedResponders.find((r) => r.responderId === userId);
      if (assigned && inc.status !== 'RESOLVED' && inc.status !== 'CANCELLED' && inc.status !== 'FALSE_ALARM') {
        assigned.currentLocation = location;
        this.emitWs({
          type: 'responder.location',
          incidentId: inc.id,
          responderId: userId,
          operationalStatus: user.operationalStatus ?? 'DISPATCHED',
          location,
          updatedAt: nowIso,
        });
      }
    }

    return {
      userId: user.id,
      name: user.name,
      responderType: user.responderType ?? 'AMBULANCE',
      vehicleNumber: user.vehicleNumber ?? null,
      verificationStatus: user.verificationStatus ?? 'VERIFIED',
      operationalStatus: user.operationalStatus ?? 'AVAILABLE',
      currentLocation: user.currentLocation,
      currentGridId: user.currentGridId,
      lastSeenAt: nowIso,
    };
  }

  public moveResponderToGrid(userId: string, targetGridId: string): void {
    const user = this.users.get(userId);
    if (!user) return;
    const center = getGridCenter(targetGridId);
    user.currentLocation = center;
    user.currentGridId = targetGridId;
    user.operationalStatus = 'AVAILABLE';
    user.lastSeenAt = new Date().toISOString();
    this.checkAndEmitGridUnderstaffed();
  }

  public getGridCoverage(): GridCoverageResponse {
    const snapshots = Array.from(this.users.values())
      .filter((u) => u.role === 'AMBULANCE' || u.role === 'PROFESSIONAL')
      .map((u) => ({
        responderType: u.responderType ?? ('AMBULANCE' as const),
        operationalStatus: u.operationalStatus ?? ('OFFLINE' as const),
        currentGridId: u.currentGridId ?? null,
      }));

    const grids = evaluateGridReadiness(SEED_GRIDS, snapshots);
    return {
      generatedAt: new Date().toISOString(),
      totalUnderstaffedGrids: grids.filter((g) => g.isUnderstaffed).length,
      grids,
    };
  }

  private checkAndEmitGridUnderstaffed(): void {
    const coverage = this.getGridCoverage();
    for (const g of coverage.grids) {
      if (g.isUnderstaffed) {
        this.emitWs({
          type: 'grid.understaffed',
          gridId: g.gridId,
          riskLevel: g.riskLevel,
          availableAmbulances: g.availableAmbulances,
          minRequired: g.minAmbulances,
          detectedAt: new Date().toISOString(),
        });
      }
    }
  }
}

export const simStore = new SimStore();
