import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ambulance,
  CheckCircle2,
  ExternalLink,
  HeartPulse,
  Image as ImageIcon,
  Lock,
  LogOut,
  MapPin,
  Phone,
  Radio,
  RefreshCw,
  ShieldCheck,
  Siren,
  UserPlus,
} from 'lucide-react';
import {
  type AcceptIncidentResponse,
  type AuthUser,
  type Coordinates,
  type IncidentDetailResponse,
  type IncidentStatus,
  type OperationalStatus,
  type ResponderType,
  type VerificationStatus,
  type WsServerEvent,
  BENGALURU_DEFAULT_CENTER,
  canTransitionIncident,
} from '@samplewave-51bit/dispatch-core';
import { LiveMap } from '../components/LiveMap';
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  StatusPill,
} from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';
import { simStore } from '../mocks/simStore';
import { playUrgentAlertTone } from '../services/alertAudio';
import { ApiRequestError, apiClient } from '../services/api';
import { wsClient } from '../services/ws';

const USE_MOCK = (import.meta.env.VITE_USE_MOCK_API ?? 'true') !== 'false';

const MANUAL_STATUSES: OperationalStatus[] = [
  'AVAILABLE',
  'RETURNING',
  'ON_BREAK',
  'MAINTENANCE',
  'OFFLINE',
];

const DEMO_ACCOUNTS = USE_MOCK
  ? [
      {
        label: 'Ambulance KA-01-EM-1081',
        phone: '+919800001081',
        password: 'demo-password',
      },
      {
        label: 'Ambulance KA-01-EM-1082',
        phone: '+919800001082',
        password: 'demo-password',
      },
      {
        label: 'Dr. Meera Nair (Pro)',
        phone: '+919800003301',
        password: 'demo-password',
      },
    ]
  : [
      {
        label: 'Demo Ambulance 01 (Seeded)',
        phone: '+919900000002',
        password: 'Responder@123!',
      },
      {
        label: 'Demo First Responder 01 (Seeded)',
        phone: '+919900000003',
        password: 'Responder@123!',
      },
    ];

type PendingAlert = Extract<WsServerEvent, { type: 'incident.alert' }>;

export default function ResponderView() {
  const { t } = useTranslation();

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  const [phoneOrEmail, setPhoneOrEmail] = useState(
    USE_MOCK ? '+919800001081' : 'amb1@roadsafety.local',
  );
  const [password, setPassword] = useState(
    USE_MOCK ? 'demo-password' : 'Responder@123!',
  );
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regType, setRegType] = useState<ResponderType>('AMBULANCE');
  const [regVehicle, setRegVehicle] = useState('');
  const [regLicense, setRegLicense] = useState('');
  const [regConsent, setRegConsent] = useState(true);

  const [operationalStatus, setOperationalStatus] =
    useState<OperationalStatus>('AVAILABLE');
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>('VERIFIED');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [myLocation, setMyLocation] = useState<Coordinates>(BENGALURU_DEFAULT_CENTER);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);

  const [alertModal, setAlertModal] = useState<PendingAlert | null>(null);
  const [alertCountdown, setAlertCountdown] = useState<number>(20);
  const [conflictState, setConflictState] = useState<boolean>(false);
  const [alertFeedback, setAlertFeedback] = useState<string | null>(null);
  const [activeIncident, setActiveIncident] = useState<IncidentDetailResponse | null>(null);
  const [acceptedMeta, setAcceptedMeta] = useState<AcceptIncidentResponse | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);

  const isAssigned = useMemo(() => {
    if (!activeIncident || !user) return false;
    if (
      activeIncident.status === 'RESOLVED' ||
      activeIncident.status === 'CANCELLED' ||
      activeIncident.status === 'FALSE_ALARM'
    ) {
      return false;
    }
    return activeIncident.assignedResponders.some((r) => r.responderId === user.id);
  }, [activeIncident, user]);

  useEffect(() => {
    if (!alertModal) return;
    setAlertCountdown(20);
    const timer = window.setInterval(() => {
      setAlertCountdown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [alertModal?.incidentId]);

  const signInWithPhone = async (phoneValue: string, pwdValue = 'demo-password') => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await apiClient.login({ phoneOrEmail: phoneValue, password: pwdValue });
      if (res.user.role !== 'AMBULANCE' && res.user.role !== 'PROFESSIONAL') {
        setAuthError('Please sign in with an AMBULANCE or PROFESSIONAL account.');
        return;
      }
      setToken(res.accessToken);
      setUser(res.user);
      wsClient.connect(USE_MOCK ? res.user.id : res.accessToken);
      wsClient.send({ type: 'subscribe.responder' });

      const [me, assignments] = await Promise.all([
        apiClient.getMyResponderProfile(res.accessToken),
        apiClient.getMyAssignments(res.accessToken),
      ]);
      setOperationalStatus(me.operationalStatus);
      setVerificationStatus(me.verificationStatus);
      if (me.currentLocation) setMyLocation(me.currentLocation);
      setLastHeartbeatAt(me.lastSeenAt);

      const activeAssignment = assignments.items.find(
        (a) => a.assignmentStatus === 'ACTIVE',
      );
      if (activeAssignment) {
        const detail = await apiClient.getIncident(activeAssignment.incidentId, {
          token: res.accessToken,
        });
        setActiveIncident(detail);
      } else if (USE_MOCK) {
        const alerting = simStore.listIncidents().find((inc) => inc.status === 'ALERTING');
        if (alerting) {
          setAlertModal({
            type: 'incident.alert',
            incidentId: alerting.id,
            gridId: alerting.gridId,
            approximateLocation: alerting.location,
            severityEstimate: alerting.severityEstimate,
            distanceMeters: 420,
            estimatedEtaSeconds: 38,
            wave: 0,
            reportedAt: alerting.reportedAt,
          });
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void signInWithPhone(phoneOrEmail, password);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await apiClient.register({
        name: regName,
        phone: regPhone,
        password,
        role: regType,
        consentLocationShare: regConsent,
        responderProfile: {
          responderType: regType,
          vehicleNumber: regType === 'AMBULANCE' ? regVehicle : undefined,
          licenseOrCertId: regLicense,
        },
      });
      setToken(res.accessToken);
      setUser(res.user);
      setOperationalStatus(USE_MOCK ? 'AVAILABLE' : 'OFFLINE');
      setVerificationStatus(USE_MOCK ? 'VERIFIED' : 'PENDING');
      wsClient.connect(USE_MOCK ? res.user.id : res.accessToken);
      wsClient.send({ type: 'subscribe.responder' });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    if (!user || !token) return;
    const unsub = wsClient.subscribe((event) => {
      if (event.type === 'incident.alert') {
        if (!isAssigned) {
          setConflictState(false);
          setAlertModal(event);
          setAlertFeedback(null);
          playUrgentAlertTone();
        }
      } else if (event.type === 'incident.claimed') {
        setAlertModal((prev) => {
          if (!prev || prev.incidentId !== event.incidentId) return prev;
          if (!isAssigned && event.claimedByRole === 'PRIMARY_AMBULANCE' && user.role === 'AMBULANCE') {
            setConflictState(true);
            setAlertFeedback('Incident claimed by another ambulance unit.');
            return null;
          }
          return prev;
        });
      } else if (
        event.type === 'incident.updated' &&
        activeIncident?.id === event.incidentId
      ) {
        apiClient
          .getIncident(event.incidentId, { token })
          .then((detail) => {
            setActiveIncident(detail);
            const me = detail.assignedResponders.find((r) => r.responderId === user.id);
            if (me) setOperationalStatus(me.operationalStatus);
          })
          .catch(() => undefined);
      }
    });
    return unsub;
  }, [user, token, isAssigned, activeIncident?.id]);

  useEffect(() => {
    if (!token || !user) return;
    if (operationalStatus === 'OFFLINE' || operationalStatus === 'MAINTENANCE') return;

    const sendHeartbeat = () => {
      wsClient.send({ type: 'responder.heartbeat', location: myLocation });
      apiClient
        .updateResponderLocation(myLocation, token)
        .then((res) => setLastHeartbeatAt(res.lastSeenAt))
        .catch(() => undefined);
    };

    const timer = window.setInterval(sendHeartbeat, 12_000);
    return () => window.clearInterval(timer);
  }, [token, user, operationalStatus, myLocation]);

  const handleManualHeartbeat = async () => {
    if (!token) return;
    const jittered: Coordinates = {
      latitude: Number((myLocation.latitude + 0.0003).toFixed(6)),
      longitude: Number((myLocation.longitude + 0.0002).toFixed(6)),
      accuracyMeters: 8,
    };
    setMyLocation(jittered);
    const res = await apiClient.updateResponderLocation(jittered, token);
    setLastHeartbeatAt(res.lastSeenAt);
  };

  const handleStatusChange = async (next: OperationalStatus) => {
    if (!token) return;
    setStatusError(null);
    try {
      const res = await apiClient.updateResponderStatus(next, token);
      setOperationalStatus(res.operationalStatus);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Status update failed');
    }
  };

  const handleAcceptIncident = async (incidentId: string) => {
    if (!token || !user) return;
    setActionLoading(true);
    setAlertFeedback(null);
    setConflictState(false);
    try {
      const accepted = await apiClient.acceptIncident(incidentId, token);
      setAcceptedMeta(accepted);
      setOperationalStatus(accepted.responderStatus);
      setAlertModal(null);
      const detail = await apiClient.getIncident(incidentId, { token });
      setActiveIncident(detail);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setConflictState(true);
        setAlertFeedback('Another unit has already accepted this case (409 Conflict).');
        setAlertModal(null);
      } else {
        setAlertFeedback(err instanceof Error ? err.message : 'Failed to accept incident');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleSimulateCompetingClaim = async (incidentId: string) => {
    const rivalPhone =
      user?.phone === '+919800001081' ? '+919800001082' : '+919800001081';
    try {
      const rivalAuth = await apiClient.login({
        phoneOrEmail: rivalPhone,
        password: 'demo-password',
      });
      await apiClient.acceptIncident(incidentId, rivalAuth.accessToken);
    } catch {
      // ignore if already claimed
    }
  };

  const handleAdvanceIncident = async (nextStatus: IncidentStatus) => {
    if (!token || !activeIncident || !user) return;
    setActionLoading(true);
    setStatusError(null);
    try {
      const res = await apiClient.updateIncidentStatus(
        activeIncident.id,
        nextStatus,
        token,
        activeIncident.version,
      );
      const detail = await apiClient.getIncident(activeIncident.id, { token });
      setActiveIncident(detail);
      setOperationalStatus(res.responderStatus);
      if (
        nextStatus === 'RESOLVED' ||
        nextStatus === 'CANCELLED' ||
        nextStatus === 'FALSE_ALARM'
      ) {
        setAcceptedMeta(null);
      }
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Transition failed');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefreshMedia = async () => {
    if (!token || !activeIncident) return;
    const detail = await apiClient.getIncident(activeIncident.id, { token });
    setActiveIncident(detail);
  };

  if (!user || !token) {
    return (
      <div className="mx-auto max-w-2xl space-y-6">
        <Breadcrumb items={[{ label: t.nav.bystander, to: '/' }, { label: t.nav.responder }]} />

        <Card className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-2xl font-extrabold text-[var(--color-text)]">
                <Ambulance className="h-6 w-6 text-[var(--color-primary)]" strokeWidth={1.75} />
                {t.responder.title}
              </h1>
              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                {t.responder.subtitle}
              </p>
            </div>
            <div className="flex rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`cursor-pointer rounded px-3 py-1.5 ${
                  authMode === 'login'
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'text-[var(--color-text-secondary)]'
                }`}
              >
                {t.responder.signIn}
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className={`cursor-pointer rounded px-3 py-1.5 ${
                  authMode === 'register'
                    ? 'bg-[var(--color-primary)] text-white'
                    : 'text-[var(--color-text-secondary)]'
                }`}
              >
                {t.responder.register}
              </button>
            </div>
          </div>

          <div className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5">
            <p className="text-xs font-bold tracking-wide text-[var(--color-primary)] uppercase">
              {t.responder.quickDemo}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <Button
                  key={acc.phone}
                  variant="secondary"
                  onClick={() => void signInWithPhone(acc.phone, acc.password)}
                  className="min-h-10 px-3 py-1.5 text-xs"
                >
                  {acc.label}
                </Button>
              ))}
            </div>
          </div>

          {authError && <Alert variant="danger">{authError}</Alert>}

          {authMode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <Input
                label="Phone or Email"
                type="text"
                required
                value={phoneOrEmail}
                onChange={(e) => setPhoneOrEmail(e.target.value)}
              />
              <Input
                label="Password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button type="submit" fullWidth size="lg" disabled={authLoading}>
                {authLoading ? 'Signing In...' : t.responder.signIn}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label="Full Name / Unit Callsign"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g., Dr. Aarav Sharma / KA-01-EM-1099"
                />
                <Input
                  label="Phone Number"
                  type="tel"
                  required
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="e.g., +91 98765 43210"
                />
                <Select
                  label="Responder Role"
                  value={regType}
                  onChange={(e) => setRegType(e.target.value as ResponderType)}
                >
                  <option value="AMBULANCE">AMBULANCE</option>
                  <option value="PROFESSIONAL">PROFESSIONAL (Trauma Volunteer)</option>
                </Select>
                <Input
                  label="License / Certificate ID"
                  required
                  value={regLicense}
                  onChange={(e) => setRegLicense(e.target.value)}
                  placeholder="e.g., KA-ALS-1099"
                />
              </div>
              {regType === 'AMBULANCE' && (
                <Input
                  label="Ambulance Vehicle Number"
                  value={regVehicle}
                  onChange={(e) => setRegVehicle(e.target.value)}
                  placeholder="e.g., KA-01-G-1099"
                />
              )}
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--color-text)]">
                <input
                  type="checkbox"
                  checked={regConsent}
                  onChange={(e) => setRegConsent(e.target.checked)}
                  required
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                Consent to share live GPS telemetry during active duty
              </label>
              <Button type="submit" fullWidth size="lg" disabled={authLoading}>
                <UserPlus className="h-4 w-4" strokeWidth={1.75} />
                {t.responder.register}
              </Button>
            </form>
          )}
        </Card>
      </div>
    );
  }

  const nextTransitions: IncidentStatus[] = activeIncident
    ? (
        [
          'EN_ROUTE',
          'ARRIVED_ON_SCENE',
          'TRANSPORTING',
          'RESOLVED',
          'FALSE_ALARM',
          'CANCELLED',
        ] as IncidentStatus[]
      ).filter((s) => canTransitionIncident(activeIncident.status, s))
    : [];

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ label: t.nav.bystander, to: '/' }, { label: t.nav.responder }]} />

      {/* Responder Header */}
      <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-card)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]">
            <ShieldCheck className="h-6 w-6" strokeWidth={1.75} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold text-[var(--color-text)]">{user.name}</h1>
              <StatusPill label={user.role} tone="primary" />
              <StatusPill label={operationalStatus} />
            </div>
            <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
              Last Heartbeat:{' '}
              {lastHeartbeatAt ? new Date(lastHeartbeatAt).toLocaleTimeString() : 'Active'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void handleManualHeartbeat()}>
            <Radio className="h-4 w-4 text-[var(--color-success)]" strokeWidth={1.75} />
            {t.responder.heartbeatNow}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setToken(null);
              setUser(null);
              setActiveIncident(null);
              setAlertModal(null);
            }}
          >
            <LogOut className="h-4 w-4" strokeWidth={1.75} />
            {t.responder.signOut}
          </Button>
        </div>
      </Card>

      {verificationStatus !== 'VERIFIED' && (
        <Alert variant="warning" title={`Verification: ${verificationStatus}`}>
          {t.responder.pendingNotice}
        </Alert>
      )}

      {conflictState && (
        <Alert
          variant="info"
          title={t.responder.conflictTitle}
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setConflictState(false);
                setAlertFeedback(null);
              }}
            >
              OK
            </Button>
          }
        >
          {alertFeedback ?? t.responder.conflictBody}
        </Alert>
      )}

      {!conflictState && alertFeedback && (
        <Alert variant="warning">{alertFeedback}</Alert>
      )}

      {/* Incoming Alert Sheet */}
      {alertModal && (
        <Modal
          open={true}
          tone="emergency"
          title={`${t.responder.alertBadge} • Wave ${alertModal.wave}`}
          onClose={() => setAlertModal(null)}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Siren className="h-5 w-5 text-[var(--color-sos)]" strokeWidth={1.75} />
                <StatusPill label={alertModal.severityEstimate} />
                <span className="font-mono text-xs font-semibold text-[var(--color-text-secondary)]">
                  Grid {alertModal.gridId} • {alertCountdown}s
                </span>
              </div>
              <p className="text-base font-bold text-[var(--color-text)]">
                Distance: {alertModal.distanceMeters}m • ETA: {alertModal.estimatedEtaSeconds}s
              </p>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Approximate H3 zone shown until accepted. Exact coordinates unlock upon claim.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="lg"
                disabled={actionLoading}
                onClick={() => void handleAcceptIncident(alertModal.incidentId)}
                className="bg-[var(--color-success)] hover:bg-[#246628]"
              >
                {actionLoading ? 'Claiming...' : 'Accept Incident'}
              </Button>
              {USE_MOCK && (
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => void handleSimulateCompetingClaim(alertModal.incidentId)}
                >
                  Simulate Rival Claim (Test 409)
                </Button>
              )}
              <Button variant="ghost" size="lg" onClick={() => setAlertModal(null)}>
                {t.responder.declineCta}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Operational Status Selector */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-bold tracking-wide text-[var(--color-text-secondary)] uppercase">
            <Activity className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
            {t.responder.statusTitle}
          </h2>
          {isAssigned && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-warning)]">
              <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
              {t.responder.statusLocked}
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {MANUAL_STATUSES.map((st) => {
            const selected = operationalStatus === st;
            return (
              <button
                key={st}
                type="button"
                disabled={isAssigned}
                aria-pressed={selected}
                onClick={() => void handleStatusChange(st)}
                className={`min-h-11 cursor-pointer rounded-[var(--radius-input)] border px-3.5 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                  selected
                    ? 'border-[var(--color-success)] bg-[var(--color-success-soft)] text-[var(--color-success)]'
                    : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text)]'
                }`}
              >
                {st.replace(/_/g, ' ')}
              </button>
            );
          })}
        </div>

        {statusError && <Alert variant="danger">{statusError}</Alert>}
      </Card>

      {/* Active Assigned Mission */}
      {activeIncident ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="space-y-4 lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--color-text)]">
                <HeartPulse className="h-5 w-5 text-[var(--color-sos)]" strokeWidth={1.75} />
                {t.responder.activeMission}
              </h2>
              <StatusPill label={activeIncident.status} />
            </div>

            <div className="space-y-2.5 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-mono text-xs text-[var(--color-text)]">
                  <MapPin className="h-4 w-4 text-[var(--color-sos)]" strokeWidth={1.75} />
                  {activeIncident.location.latitude.toFixed(5)},{' '}
                  {activeIncident.location.longitude.toFixed(5)}
                </span>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${activeIncident.location.latitude},${activeIncident.location.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-bold text-[var(--color-primary)] hover:underline"
                >
                  {t.responder.openGoogleMaps}
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                </a>
              </div>

              {(acceptedMeta?.bystanderPhone || activeIncident.bystanderContact?.phone) && (
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-success)]">
                  <Phone className="h-4 w-4" strokeWidth={1.75} />
                  <a
                    href={`tel:${acceptedMeta?.bystanderPhone ?? activeIncident.bystanderContact?.phone}`}
                    className="hover:underline"
                  >
                    {acceptedMeta?.bystanderPhone ?? activeIncident.bystanderContact?.phone}
                  </a>
                </div>
              )}

              <div className="text-xs text-[var(--color-text-secondary)]">
                Severity: <strong>{activeIncident.severityEstimate}</strong>
                {activeIncident.optionalDetails?.landmarkDescription
                  ? ` • ${activeIncident.optionalDetails.landmarkDescription}`
                  : ''}
              </div>
            </div>

            {/* Progression Buttons */}
            <div>
              <p className="mb-2 text-xs font-bold tracking-wide text-[var(--color-text-secondary)] uppercase">
                {t.responder.progressionTitle}
              </p>
              <div className="flex flex-wrap gap-2">
                {nextTransitions.map((next) => {
                  const isPrimary =
                    next === 'EN_ROUTE' ||
                    next === 'ARRIVED_ON_SCENE' ||
                    next === 'TRANSPORTING' ||
                    next === 'RESOLVED';
                  return (
                    <Button
                      key={next}
                      variant={isPrimary ? 'primary' : 'secondary'}
                      disabled={actionLoading}
                      onClick={() => void handleAdvanceIncident(next)}
                    >
                      Mark {next.replace(/_/g, ' ')}
                    </Button>
                  );
                })}
              </div>

              {activeIncident.status === 'RESOLVED' && (
                <p className="mt-3 flex items-center gap-1.5 text-sm font-bold text-[var(--color-success)]">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                  Incident resolved — unit returned to AVAILABLE.
                </p>
              )}
            </div>

            {/* Signed Media Viewer */}
            {activeIncident.media.length > 0 && (
              <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase">
                    <ImageIcon className="h-4 w-4" strokeWidth={1.75} />
                    {t.responder.mediaViewerTitle}
                  </h3>
                  <Button
                    variant="ghost"
                    onClick={() => void handleRefreshMedia()}
                    className="min-h-8 px-2 py-1 text-xs"
                  >
                    <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                    Refresh URLs
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeIncident.media.map((m) => (
                    <div
                      key={m.id}
                      className="rounded border border-[var(--color-border)] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold">{m.mediaType}</span> ({m.mimeType})
                      {m.signedReadUrl && (
                        <a
                          href={m.signedReadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-2 font-bold text-[var(--color-primary)] hover:underline"
                        >
                          Open
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <div className="lg:col-span-6">
            <LiveMap
              center={activeIncident.location}
              zoom={14}
              incidentLocation={activeIncident.location}
              responders={[
                {
                  userId: user.id,
                  name: user.name,
                  responderType: user.role === 'PROFESSIONAL' ? 'PROFESSIONAL' : 'AMBULANCE',
                  vehicleNumber: null,
                  verificationStatus,
                  operationalStatus,
                  currentLocation: myLocation,
                  currentGridId: null,
                  lastSeenAt: lastHeartbeatAt ?? new Date().toISOString(),
                },
              ]}
              ariaLabel="Responder mission navigation map"
              heightClassName="h-80 lg:h-96"
            />
          </div>
        </div>
      ) : (
        <EmptyState
          title="Standing By for Dispatch"
          description={t.responder.standbyText}
          icon={<Radio className="h-5 w-5" strokeWidth={1.75} />}
        />
      )}
    </div>
  );
}
