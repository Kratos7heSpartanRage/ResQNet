import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Ambulance,
  CheckCircle2,
  HeartPulse,
  Lock,
  LogOut,
  MapPin,
  Phone,
  Radio,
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
        role: 'AMBULANCE',
      },
      {
        label: 'Ambulance KA-01-EM-1082',
        phone: '+919800001082',
        password: 'demo-password',
        role: 'AMBULANCE',
      },
      {
        label: 'Dr. Meera Nair (Pro)',
        phone: '+919800003301',
        password: 'demo-password',
        role: 'PROFESSIONAL',
      },
    ]
  : [
      {
        label: 'Demo Ambulance 01 (Seeded)',
        phone: '+919900000002',
        password: 'Responder@123!',
        role: 'AMBULANCE',
      },
      {
        label: 'Demo First Responder 01 (Seeded)',
        phone: '+919900000003',
        password: 'Responder@123!',
        role: 'PROFESSIONAL',
      },
    ];

type PendingAlert = Extract<WsServerEvent, { type: 'incident.alert' }>;

export function ResponderView() {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  // Login / Register fields
  const [phoneOrEmail, setPhoneOrEmail] = useState(
    USE_MOCK ? '+919800001081' : 'amb1@roadsafety.local',
  );
  const [password, setPassword] = useState(
    USE_MOCK ? 'demo-password' : 'Responder@123!',
  );
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regType, setRegType] = useState<ResponderType>('AMBULANCE');
  const [regVehicle, setRegVehicle] = useState('KA-01-G-1099');
  const [regLicense, setRegLicense] = useState('KA-ALS-1099');
  const [regConsent, setRegConsent] = useState(true);

  const [operationalStatus, setOperationalStatus] =
    useState<OperationalStatus>('AVAILABLE');
  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>('VERIFIED');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [myLocation, setMyLocation] = useState<Coordinates>(BENGALURU_DEFAULT_CENTER);
  const [lastHeartbeatAt, setLastHeartbeatAt] = useState<string | null>(null);

  const [alertModal, setAlertModal] = useState<PendingAlert | null>(null);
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

      // Sync responder state and active assignments via official responder endpoints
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

  // Subscribe to WebSocket alerts & claims
  useEffect(() => {
    if (!user || !token) return;
    const unsub = wsClient.subscribe((event) => {
      if (event.type === 'incident.alert') {
        if (!isAssigned) {
          setAlertModal(event);
          setAlertFeedback(null);
          playUrgentAlertTone();
        }
      } else if (event.type === 'incident.claimed') {
        setAlertModal((prev) => {
          if (!prev || prev.incidentId !== event.incidentId) return prev;
          if (!isAssigned && event.claimedByRole === 'PRIMARY_AMBULANCE' && user.role === 'AMBULANCE') {
            setAlertFeedback('Incident claimed by another ambulance unit (auto-dismissed).');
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

  // Periodic GPS heartbeat every 12 seconds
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
    try {
      const accepted = await apiClient.acceptIncident(incidentId, token);
      setAcceptedMeta(accepted);
      setOperationalStatus(accepted.responderStatus);
      setAlertModal(null);
      const detail = await apiClient.getIncident(incidentId, { token });
      setActiveIncident(detail);
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        setAlertFeedback('409 Conflict: Incident already claimed by another unit.');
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
      // If already claimed, ignore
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

  if (!user || !token) {
    return (
      <div className="mx-auto max-w-2xl space-y-6 rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-bold text-white">
              <Ambulance className="h-6 w-6 text-sky-400" />
              Responder &amp; First-Aid Console
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Verified ambulances and trauma professionals receive encrypted dispatch alerts.
            </p>
          </div>
          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`cursor-pointer rounded-md px-3 py-1.5 ${
                authMode === 'login' ? 'bg-sky-600 text-white' : 'text-slate-400'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className={`cursor-pointer rounded-md px-3 py-1.5 ${
                authMode === 'register' ? 'bg-sky-600 text-white' : 'text-slate-400'
              }`}
            >
              Register Unit
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-sky-500/30 bg-sky-950/30 p-3.5">
          <p className="text-xs font-semibold tracking-wider text-sky-300 uppercase">
            Quick Demo Responder Sign-In
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.phone}
                type="button"
                onClick={() => void signInWithPhone(acc.phone, acc.password)}
                className="cursor-pointer rounded-lg border border-sky-500/40 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-600 hover:text-white"
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>

        {authError && (
          <div
            role="alert"
            className="rounded-lg border border-red-500/50 bg-red-950/70 px-3 py-2 text-sm text-red-200"
          >
            {authError}
          </div>
        )}

        {authMode === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <label className="block text-sm text-slate-300">
              <span className="mb-1 block font-medium">Phone or Responder ID</span>
              <input
                type="text"
                required
                value={phoneOrEmail}
                onChange={(e) => setPhoneOrEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-white"
              />
            </label>
            <label className="block text-sm text-slate-300">
              <span className="mb-1 block font-medium">Password</span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-white"
              />
            </label>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full cursor-pointer rounded-xl bg-sky-600 py-3 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-60"
            >
              {authLoading ? 'Authenticating...' : 'Sign In to Dispatch Console'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-slate-300">
                <span className="mb-1 block font-medium">Full Name / Unit Callsign</span>
                <input
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="KA-01-EM-1099"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs text-slate-300">
                <span className="mb-1 block font-medium">Phone Number</span>
                <input
                  type="tel"
                  required
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="+919800001099"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
              <label className="block text-xs text-slate-300">
                <span className="mb-1 block font-medium">Responder Role</span>
                <select
                  value={regType}
                  onChange={(e) => setRegType(e.target.value as ResponderType)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  <option value="AMBULANCE">AMBULANCE</option>
                  <option value="PROFESSIONAL">PROFESSIONAL (Trauma / Nurse / Doctor)</option>
                </select>
              </label>
              <label className="block text-xs text-slate-300">
                <span className="mb-1 block font-medium">License / Cert ID</span>
                <input
                  type="text"
                  required
                  value={regLicense}
                  onChange={(e) => setRegLicense(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
            </div>
            {regType === 'AMBULANCE' && (
              <label className="block text-xs text-slate-300">
                <span className="mb-1 block font-medium">Ambulance Vehicle Number</span>
                <input
                  type="text"
                  value={regVehicle}
                  onChange={(e) => setRegVehicle(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={regConsent}
                onChange={(e) => setRegConsent(e.target.checked)}
                required
                className="h-4 w-4 accent-sky-500"
              />
              Consent to continuous live GPS telemetry during active shifts
            </label>
            <button
              type="submit"
              disabled={authLoading}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-500"
            >
              <UserPlus className="h-4 w-4" />
              Register &amp; Go Online
            </button>
          </form>
        )}
      </div>
    );
  }

  const nextTransitions: IncidentStatus[] = activeIncident
    ? (['EN_ROUTE', 'ARRIVED_ON_SCENE', 'TRANSPORTING', 'RESOLVED', 'FALSE_ALARM', 'CANCELLED'] as IncidentStatus[]).filter(
        (s) => canTransitionIncident(activeIncident.status, s),
      )
    : [];

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-white">{user.name}</h2>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-sky-300">
                {user.role}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Status:{' '}
              <strong className="text-emerald-300">{operationalStatus}</strong> •
              Last Heartbeat:{' '}
              {lastHeartbeatAt ? new Date(lastHeartbeatAt).toLocaleTimeString() : 'Active'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleManualHeartbeat()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:border-emerald-500"
          >
            <Radio className="h-3.5 w-3.5" />
            Send Heartbeat
          </button>
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setUser(null);
              setActiveIncident(null);
              setAlertModal(null);
            }}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Pending Verification Banner */}
      {verificationStatus !== 'VERIFIED' && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/50 bg-amber-950/50 px-4 py-3 text-sm text-amber-200"
        >
          Account verification status: <strong>{verificationStatus}</strong>. Ask an Admin in Ops Dashboard to verify your unit before broadcasting GPS or receiving alerts.
        </div>
      )}

      {/* Feedback Banner */}
      {alertFeedback && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-950/50 px-4 py-3 text-sm font-semibold text-amber-200"
        >
          <span className="flex items-center gap-2">
            <AlertOctagon className="h-5 w-5 shrink-0 text-amber-400" />
            {alertFeedback}
          </span>
          <button
            type="button"
            onClick={() => setAlertFeedback(null)}
            className="cursor-pointer text-xs underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Real-time Incident Alert Modal */}
      {alertModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Incoming Emergency Incident Alert"
          className="rounded-2xl border-2 border-red-500 bg-red-950/60 p-5 shadow-2xl"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 rounded-full bg-red-500 px-3 py-0.5 text-xs font-black tracking-wide text-white uppercase">
                <Siren className="h-3.5 w-3.5" />
                Incoming SOS Alert • Wave {alertModal.wave}
              </div>
              <h3 className="text-xl font-bold text-white">
                Approximate H3 Zone: <span className="font-mono">{alertModal.gridId}</span>
              </h3>
              <p className="text-sm text-red-100">
                Distance: <strong>{alertModal.distanceMeters}m</strong> • ETA:{' '}
                <strong>{alertModal.estimatedEtaSeconds}s</strong> • Severity:{' '}
                <strong>{alertModal.severityEstimate}</strong>
              </p>
              <p className="text-xs text-red-200/80">
                Exact coordinates &amp; bystander phone unlock atomically upon acceptance.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => void handleAcceptIncident(alertModal.incidentId)}
                className="cursor-pointer rounded-xl bg-emerald-500 px-5 py-3 text-sm font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {actionLoading ? 'Claiming...' : 'Accept Incident'}
              </button>
              <button
                type="button"
                onClick={() => void handleSimulateCompetingClaim(alertModal.incidentId)}
                className="cursor-pointer rounded-xl border border-amber-400/60 bg-slate-950/70 px-3.5 py-3 text-xs font-semibold text-amber-200 hover:bg-amber-900/50"
              >
                Simulate Rival Claim (Test 409)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Operational Status Selector */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold tracking-wide text-slate-200 uppercase">
            <Activity className="h-4 w-4 text-sky-400" />
            Operational Status
          </h3>
          {isAssigned && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
              <Lock className="h-3 w-3" />
              Locked to active incident progression
            </span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {MANUAL_STATUSES.map((st) => {
            const selected = operationalStatus === st;
            return (
              <button
                key={st}
                type="button"
                disabled={isAssigned}
                aria-pressed={selected}
                onClick={() => void handleStatusChange(st)}
                className={`cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                  selected
                    ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                {st.replace(/_/g, ' ')}
              </button>
            );
          })}
        </div>

        {statusError && (
          <p role="alert" className="mt-2 text-xs text-red-300">
            {statusError}
          </p>
        )}
      </section>

      {/* Active Assigned Incident Progression */}
      {activeIncident ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-sky-500/40 bg-slate-900/90 p-5 lg:col-span-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-lg font-bold text-white">
                <HeartPulse className="h-5 w-5 text-red-400" />
                Active Dispatch Mission
              </h3>
              <span className="rounded-full bg-sky-500/20 px-3 py-0.5 text-xs font-bold text-sky-300">
                {activeIncident.status}
              </span>
            </div>

            <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4 text-sm">
              <div className="flex items-center gap-2 text-slate-200">
                <MapPin className="h-4 w-4 text-red-400" />
                Exact GPS:{' '}
                <span className="font-mono">
                  {activeIncident.location.latitude.toFixed(5)},{' '}
                  {activeIncident.location.longitude.toFixed(5)}
                </span>
              </div>
              {(acceptedMeta?.bystanderPhone || activeIncident.bystanderContact?.phone) && (
                <div className="flex items-center gap-2 text-emerald-300">
                  <Phone className="h-4 w-4" />
                  Bystander:{' '}
                  {acceptedMeta?.bystanderPhone ?? activeIncident.bystanderContact?.phone}
                </div>
              )}
              <div className="text-xs text-slate-400">
                Severity: <strong className="text-amber-300">{activeIncident.severityEstimate}</strong>
                {activeIncident.optionalDetails?.landmarkDescription
                  ? ` • Landmark: ${activeIncident.optionalDetails.landmarkDescription}`
                  : ''}
              </div>
              {activeIncident.optionalDetails && (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {activeIncident.optionalDetails.victimsTrapped && (
                    <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-200">
                      Trapped
                    </span>
                  )}
                  {activeIncident.optionalDetails.victimsUnconscious && (
                    <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-200">
                      Unconscious
                    </span>
                  )}
                  {activeIncident.optionalDetails.fireOrFuelLeak && (
                    <span className="rounded bg-orange-500/20 px-2 py-0.5 text-orange-200">
                      Fire/Fuel Leak
                    </span>
                  )}
                </div>
              )}
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold tracking-wider text-slate-400 uppercase">
                Incident Progression Controls
              </p>
              <div className="flex flex-wrap gap-2">
                {nextTransitions.map((next) => {
                  const isPrimary =
                    next === 'EN_ROUTE' ||
                    next === 'ARRIVED_ON_SCENE' ||
                    next === 'TRANSPORTING' ||
                    next === 'RESOLVED';
                  return (
                    <button
                      key={next}
                      type="button"
                      disabled={actionLoading}
                      onClick={() => void handleAdvanceIncident(next)}
                      className={`cursor-pointer rounded-xl px-4 py-2.5 text-xs font-bold transition disabled:opacity-50 ${
                        isPrimary
                          ? 'bg-sky-600 text-white hover:bg-sky-500'
                          : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      Mark {next.replace(/_/g, ' ')}
                    </button>
                  );
                })}
              </div>
              {activeIncident.status === 'RESOLVED' && (
                <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  Incident resolved — unit automatically returned to AVAILABLE.
                </p>
              )}
            </div>
          </section>

          <section className="lg:col-span-6">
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
                  verificationStatus: 'VERIFIED',
                  operationalStatus,
                  currentLocation: myLocation,
                  currentGridId: null,
                  lastSeenAt: lastHeartbeatAt ?? new Date().toISOString(),
                },
              ]}
              ariaLabel="Responder mission navigation map"
              heightClassName="h-80 lg:h-96"
            />
          </section>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          Standing by on WebSocket <span className="font-mono text-slate-300">subscribe.responder</span>. Trigger an SOS in the Bystander tab to receive a live alert here.
        </div>
      )}
    </div>
  );
}
