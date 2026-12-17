import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  Loader2,
  MapPin,
  Navigation,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  Upload,
  WifiOff,
} from 'lucide-react';
import {
  type Coordinates,
  type CreateIncidentResponse,
  type IncidentDetailResponse,
  type OptionalIncidentDetails,
  BENGALURU_DEFAULT_CENTER,
  PAN_INDIA_CITY_CENTERS,
} from '@samplewave-51bit/dispatch-core';
import { LiveMap } from '../components/LiveMap';
import { simStore } from '../mocks/simStore';
import { ApiRequestError, apiClient } from '../services/api';
import { type MediaUploadItem, inferMediaDescriptor, uploadMediaWithRetry } from '../services/mediaUploader';
import { inferTriageSeverity } from '../services/triageScorer';
import { wsClient } from '../services/ws';

const SESSION_KEY = 'resqnet_bystander_session_v1';

interface SavedBystanderSession {
  incidentId: string;
  bystanderToken: string;
  alertedAmbulanceCount: number;
  alertedProfessionalCount: number;
  dispatchLatencyMs: number;
}

const LOCATION_PRESETS: Array<{ label: string; coords: Coordinates }> = [
  { label: 'Silk Board (ORR)', coords: { latitude: 12.9176, longitude: 77.6238, accuracyMeters: 10 } },
  { label: 'Hebbal Flyover', coords: { latitude: 13.0358, longitude: 77.597, accuracyMeters: 12 } },
  { label: 'Bengaluru Center', coords: BENGALURU_DEFAULT_CENTER },
  { label: 'New Delhi (CP)', coords: PAN_INDIA_CITY_CENTERS.DELHI },
  { label: 'Mumbai (Central)', coords: PAN_INDIA_CITY_CENTERS.MUMBAI },
];

const STATUS_STEPS = [
  'ALERTING',
  'DISPATCHED',
  'EN_ROUTE',
  'ARRIVED_ON_SCENE',
  'TRANSPORTING',
  'RESOLVED',
] as const;

interface BystanderViewProps {
  onIncidentCreated?: (incidentId: string) => void;
}

export function BystanderView({ onIncidentCreated }: BystanderViewProps) {
  const [coords, setCoords] = useState<Coordinates>({
    latitude: 12.9176,
    longitude: 77.6238,
    accuracyMeters: 12,
  });
  const [gpsStatus, setGpsStatus] = useState<string>('Using preset / tap map to adjust pin');
  const [phone, setPhone] = useState<string>('');
  const [consentShare, setConsentShare] = useState<boolean>(true);
  const [sosLoading, setSosLoading] = useState<boolean>(false);
  const [sosError, setSosError] = useState<string | null>(null);

  const [session, setSession] = useState<SavedBystanderSession | null>(() => {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as SavedBystanderSession) : null;
    } catch {
      return null;
    }
  });
  const [incident, setIncident] = useState<IncidentDetailResponse | null>(null);

  const [details, setDetails] = useState<OptionalIncidentDetails>({
    vehicleCount: 2,
    injuredCountEstimate: 1,
    victimsTrapped: false,
    victimsUnconscious: false,
    fireOrFuelLeak: false,
    roadBlocked: false,
    landmarkDescription: '',
  });
  const [patchLoading, setPatchLoading] = useState<boolean>(false);
  const [patchMessage, setPatchMessage] = useState<string | null>(null);

  const [uploads, setUploads] = useState<MediaUploadItem[]>([]);
  const [simulateDrop, setSimulateDrop] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const failedFilesRef = useRef<Map<string, File>>(new Map());

  const triagePreview = useMemo(() => inferTriageSeverity(details), [details]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load existing incident if session exists in storage
  useEffect(() => {
    if (!session) return;
    let active = true;
    apiClient
      .getIncident(session.incidentId, { bystanderToken: session.bystanderToken })
      .then((data) => {
        if (active) setIncident(data);
      })
      .catch(() => {
        if (active) {
          localStorage.removeItem(SESSION_KEY);
          setSession(null);
        }
      });

    wsClient.connect(session.bystanderToken);
    wsClient.send({ type: 'subscribe.incident', incidentId: session.incidentId });

    const unsub = wsClient.subscribe((event) => {
      if (
        (event.type === 'incident.updated' || event.type === 'responder.location') &&
        event.incidentId === session.incidentId
      ) {
        apiClient
          .getIncident(session.incidentId, { bystanderToken: session.bystanderToken })
          .then((data) => {
            if (active) setIncident(data);
          })
          .catch(() => undefined);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [session?.incidentId, session?.bystanderToken]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable — tap map to drop manual SOS pin');
      return;
    }
    setGpsStatus('Acquiring GPS fix...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracyMeters: Math.round(pos.coords.accuracy),
        });
        setGpsStatus(`GPS locked (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setGpsStatus('GPS permission denied — manual map pin active');
      },
      { enableHighAccuracy: true, timeout: 4000 },
    );
  };

  const handleTriggerSos = async () => {
    setSosError(null);
    setSosLoading(true);
    const start = performance.now();
    try {
      const created: CreateIncidentResponse = await apiClient.createIncident({
        location: coords,
        reportedAtClient: new Date().toISOString(),
        severityEstimate: 'UNKNOWN',
        bystanderPhoneTemp: phone.trim().length >= 7 ? phone.trim() : undefined,
        consentContactShare: consentShare,
      });
      const elapsed = Math.max(1, Math.round(performance.now() - start));
      const saved: SavedBystanderSession = {
        incidentId: created.incidentId,
        bystanderToken: created.bystanderToken,
        alertedAmbulanceCount: created.alertedAmbulanceCount,
        alertedProfessionalCount: created.alertedProfessionalCount,
        dispatchLatencyMs: elapsed,
      };
      localStorage.setItem(SESSION_KEY, JSON.stringify(saved));
      setSession(saved);
      const detail = await apiClient.getIncident(created.incidentId, {
        bystanderToken: created.bystanderToken,
      });
      setIncident(detail);
      onIncidentCreated?.(created.incidentId);
    } catch (err) {
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to dispatch SOS. Please retry immediately.';
      setSosError(msg);
    } finally {
      setSosLoading(false);
    }
  };

  const handleSaveOptionalDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setPatchLoading(true);
    setPatchMessage(null);
    try {
      await apiClient.patchIncident(
        session.incidentId,
        {
          severityEstimate: triagePreview.severity,
          optionalDetails: {
            ...details,
            landmarkDescription: details.landmarkDescription?.trim() || undefined,
          },
        },
        { bystanderToken: session.bystanderToken },
      );
      const refreshed = await apiClient.getIncident(session.incidentId, {
        bystanderToken: session.bystanderToken,
      });
      setIncident(refreshed);
      setPatchMessage(`Details sent • Triage severity updated to ${refreshed.severityEstimate}`);
    } catch (err) {
      setPatchMessage(err instanceof Error ? err.message : 'Failed to update details');
    } finally {
      setPatchLoading(false);
    }
  };

  const startFileUpload = async (
    file: File,
    existingLocalId?: string,
    forceHealthyNetwork = false,
  ) => {
    if (!session) return;
    const localId = existingLocalId ?? `${Date.now()}-${file.name}`;
    const { mediaType, mimeType } = inferMediaDescriptor(file);
    failedFilesRef.current.set(localId, file);

    const shouldDrop = !forceHealthyNetwork && simulateDrop;
    simStore.simulateUploadAlwaysFail = shouldDrop;

    setUploads((prev) => {
      const exists = prev.some((u) => u.localId === localId);
      const base: MediaUploadItem = {
        localId,
        incidentId: session.incidentId,
        fileName: file.name,
        mediaType,
        mimeType,
        sizeBytes: file.size,
        status: 'QUEUED',
        progressPct: 5,
        attempts: 0,
      };
      return exists
        ? prev.map((u) => (u.localId === localId ? base : u))
        : [base, ...prev];
    });

    const result = await uploadMediaWithRetry({
      incidentId: session.incidentId,
      file,
      bystanderToken: session.bystanderToken,
      maxRetries: shouldDrop ? 2 : 3,
      retryDelayMs: 250,
      onProgress: (patch) => {
        setUploads((prev) =>
          prev.map((u) => (u.localId === localId ? { ...u, ...patch } : u)),
        );
      },
    });

    if (result.ok) {
      failedFilesRef.current.delete(localId);
      const refreshed = await apiClient.getIncident(session.incidentId, {
        bystanderToken: session.bystanderToken,
      });
      setIncident(refreshed);
    }
  };

  const handleRetryUpload = async (item: MediaUploadItem) => {
    const file = failedFilesRef.current.get(item.localId);
    if (!file) return;
    setSimulateDrop(false);
    simStore.simulateUploadAlwaysFail = false;
    await startFileUpload(file, item.localId, true);
  };

  const handleResetSession = () => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
    setIncident(null);
    setUploads([]);
    setPatchMessage(null);
  };

  if (!session || !incident) {
    return (
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="flex flex-col justify-between gap-5 rounded-2xl border border-red-500/40 bg-slate-900/90 p-6 shadow-xl lg:col-span-5">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-red-500/15 px-3 py-1 text-xs font-semibold tracking-wide text-red-300 uppercase">
              <ShieldAlert className="h-4 w-4" />
              No Login Required • &lt;2s Dispatch
            </div>
            <h2 className="mt-3 text-2xl font-bold text-white">
              Report Road Crash Immediately
            </h2>
            <p className="mt-1.5 text-sm text-slate-300">
              One tap alerts nearby ambulances &amp; trauma professionals immediately. Add scene details or video afterwards.
            </p>
          </div>

          <button
            type="button"
            onClick={handleTriggerSos}
            disabled={sosLoading}
            aria-label="Trigger Emergency SOS"
            className="animate-pulse-sos flex min-h-36 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-red-300 bg-red-600 px-6 py-6 text-white shadow-lg transition hover:bg-red-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sosLoading ? (
              <Loader2 className="h-10 w-10 animate-spin" />
            ) : (
              <AlertTriangle className="h-10 w-10" />
            )}
            <span className="text-2xl font-black tracking-wide uppercase">
              {sosLoading ? 'Dispatching SOS...' : '1-Tap Emergency SOS'}
            </span>
            <span className="text-xs font-medium text-red-100">
              Pin: {coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}
            </span>
          </button>

          {sosError && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/50 bg-red-950/70 px-3 py-2 text-sm text-red-200"
            >
              {sosError}
            </div>
          )}

          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">
                Location Fallback &amp; Contact (Optional)
              </span>
              <button
                type="button"
                onClick={handleLocateMe}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-slate-700"
              >
                <Navigation className="h-3.5 w-3.5" />
                Use My GPS
              </button>
            </div>
            <p className="text-xs text-slate-400" aria-live="polite">
              {gpsStatus}
            </p>

            <div className="flex flex-wrap gap-1.5">
              {LOCATION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setCoords(preset.coords);
                    setGpsStatus(`Location set to ${preset.label}`);
                  }}
                  className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:border-sky-500 hover:text-white"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <label className="block text-xs text-slate-300">
                <span className="mb-1 block font-medium">Callback Phone (Optional)</span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500"
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2 pt-5 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={consentShare}
                  onChange={(e) => setConsentShare(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 accent-red-500"
                />
                Consent to share GPS &amp; callback with assigned unit
              </label>
            </div>
          </div>
        </section>

        <section className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-200">
              <MapPin className="h-4 w-4 text-red-400" />
              Confirm Crash Pin (Tap Map to Relocate)
            </h3>
            <span className="font-mono text-xs text-slate-400">
              {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
            </span>
          </div>
          <LiveMap
            center={coords}
            zoom={13}
            incidentLocation={coords}
            allowPinDrop={true}
            onPinDrop={(next) => {
              setCoords(next);
              setGpsStatus('Manual SOS pin dropped on map');
            }}
            ariaLabel="Bystander crash pin selection map"
            heightClassName="h-80 lg:h-[460px]"
          />
        </section>
      </div>
    );
  }

  const activeStepIndex = STATUS_STEPS.indexOf(
    incident.status as (typeof STATUS_STEPS)[number],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-500/40 bg-emerald-950/30 p-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-400" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-white">
                SOS Live — Responders Alerted
              </h2>
              <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-300">
                Dispatched in {session.dispatchLatencyMs}ms
              </span>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-mono text-xs text-slate-300">
                Grid {incident.gridId}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-300">
              Alerted {session.alertedAmbulanceCount} ambulance(s) and{' '}
              {session.alertedProfessionalCount} first responder(s). Current status:{' '}
              <strong className="text-amber-300">{incident.status}</strong>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetSession}
          className="cursor-pointer rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          Report Another Crash
        </button>
      </div>

      {/* Live Timeline */}
      <div
        aria-label="Incident progress timeline"
        className="grid grid-cols-2 gap-2 sm:grid-cols-6"
      >
        {STATUS_STEPS.map((step, idx) => {
          const reached = activeStepIndex >= idx;
          const isCurrent = incident.status === step;
          return (
            <div
              key={step}
              className={`rounded-xl border px-3 py-2 text-center text-xs font-semibold ${
                isCurrent
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : reached
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-800 bg-slate-900/70 text-slate-500'
              }`}
            >
              {step.replace(/_/g, ' ')}
            </div>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Quick-Select Chips + Non-blocking Media Upload */}
        <div className="space-y-6 lg:col-span-6">
          <form
            onSubmit={handleSaveOptionalDetails}
            className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white">
                Optional Quick Details (While Help Is Coming)
              </h3>
              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                ML Triage Preview: {triagePreview.severity}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-pressed={!!details.victimsTrapped}
                onClick={() =>
                  setDetails((d) => ({ ...d, victimsTrapped: !d.victimsTrapped }))
                }
                className={`cursor-pointer rounded-xl border px-3 py-3 text-left text-sm font-semibold transition ${
                  details.victimsTrapped
                    ? 'border-red-400 bg-red-600/30 text-white'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                Victims Trapped
              </button>
              <button
                type="button"
                aria-pressed={!!details.victimsUnconscious}
                onClick={() =>
                  setDetails((d) => ({
                    ...d,
                    victimsUnconscious: !d.victimsUnconscious,
                  }))
                }
                className={`cursor-pointer rounded-xl border px-3 py-3 text-left text-sm font-semibold transition ${
                  details.victimsUnconscious
                    ? 'border-red-400 bg-red-600/30 text-white'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                Unconscious Victim
              </button>
              <button
                type="button"
                aria-pressed={!!details.fireOrFuelLeak}
                onClick={() =>
                  setDetails((d) => ({ ...d, fireOrFuelLeak: !d.fireOrFuelLeak }))
                }
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-3 text-left text-sm font-semibold transition ${
                  details.fireOrFuelLeak
                    ? 'border-orange-400 bg-orange-600/30 text-white'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                <Flame className="h-4 w-4 shrink-0" />
                Fire / Fuel Leak
              </button>
              <button
                type="button"
                aria-pressed={!!details.roadBlocked}
                onClick={() =>
                  setDetails((d) => ({ ...d, roadBlocked: !d.roadBlocked }))
                }
                className={`cursor-pointer rounded-xl border px-3 py-3 text-left text-sm font-semibold transition ${
                  details.roadBlocked
                    ? 'border-amber-400 bg-amber-600/30 text-white'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                }`}
              >
                Road Blocked
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1 block text-xs font-medium text-slate-300">
                  Vehicles Involved
                </span>
                <div className="flex gap-1.5">
                  {[1, 2, 3, 4].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() =>
                        setDetails((d) => ({ ...d, vehicleCount: count }))
                      }
                      className={`flex-1 cursor-pointer rounded-lg border py-2 text-sm font-bold ${
                        details.vehicleCount === count
                          ? 'border-sky-400 bg-sky-500/25 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-300'
                      }`}
                    >
                      {count === 4 ? '4+' : count}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block text-xs text-slate-300">
                <span className="mb-1 block font-medium">Injured Estimate</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={details.injuredCountEstimate ?? 0}
                  onChange={(e) =>
                    setDetails((d) => ({
                      ...d,
                      injuredCountEstimate: Number(e.target.value),
                    }))
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </label>
            </div>

            <label className="block text-xs text-slate-300">
              <span className="mb-1 block font-medium">Landmark / Access Note</span>
              <input
                type="text"
                value={details.landmarkDescription ?? ''}
                onChange={(e) =>
                  setDetails((d) => ({ ...d, landmarkDescription: e.target.value }))
                }
                placeholder="e.g., Under Silk Board flyover north ramp"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={patchLoading}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-60"
              >
                {patchLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                Send Scene Details
              </button>
              {patchMessage && (
                <span className="text-xs font-medium text-emerald-300" role="status">
                  {patchMessage}
                </span>
              )}
            </div>
          </form>

          {/* Non-blocking Async Media Upload */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold text-white">
                <Upload className="h-4 w-4 text-sky-400" />
                Scene Photo / Video (Async Non-Blocking)
              </h3>
              {!isOnline && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                  <WifiOff className="h-3.5 w-3.5" />
                  Offline Mode
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-600 bg-slate-950 px-4 py-2 text-sm font-semibold text-slate-200 hover:border-sky-400">
                <Upload className="h-4 w-4" />
                Upload Video / Photo
                <input
                  type="file"
                  accept="image/*,video/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void startFileUpload(file);
                    e.currentTarget.value = '';
                  }}
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={simulateDrop}
                  onChange={(e) => setSimulateDrop(e.target.checked)}
                  className="h-4 w-4 accent-amber-500"
                />
                Simulate 3G network drop
              </label>
            </div>

            {uploads.length === 0 ? (
              <p className="text-xs text-slate-400">
                Optional: Attach crash footage (&le;100 MB) to help paramedics prepare trauma gear. Retries automatically on 3G drops.
              </p>
            ) : (
              <ul className="space-y-2">
                {uploads.map((item) => (
                  <li
                    key={item.localId}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-slate-200">
                        {item.fileName}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-bold ${
                          item.status === 'UPLOADED'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : item.status === 'FAILED'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-sky-500/20 text-sky-300'
                        }`}
                      >
                        {item.status} (Try #{item.attempts})
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full transition-all ${
                          item.status === 'FAILED'
                            ? 'bg-red-500'
                            : item.status === 'UPLOADED'
                              ? 'bg-emerald-500'
                              : 'bg-sky-400'
                        }`}
                        style={{ width: `${item.progressPct}%` }}
                      />
                    </div>
                    {item.errorMessage && (
                      <div className="mt-2 flex items-center justify-between gap-2 text-amber-300">
                        <span>{item.errorMessage}</span>
                        {item.status === 'FAILED' && (
                          <button
                            type="button"
                            onClick={() => void handleRetryUpload(item)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Retry Upload
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Right column: Live Responder Tracker + Map */}
        <div className="space-y-4 lg:col-span-6">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Clock className="h-4 w-4 text-emerald-400" />
              Live Responder Tracker
            </h3>

            {incident.assignedResponders.length === 0 ? (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
                Waiting for nearest verified ambulance or trauma professional to accept dispatch...
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {incident.assignedResponders.map((resp) => (
                  <div
                    key={resp.responderId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-slate-950 p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white">{resp.name}</span>
                        <span className="rounded bg-sky-500/20 px-2 py-0.5 text-xs font-semibold text-sky-300">
                          {resp.operationalStatus}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        Role: {resp.assignmentRole}
                        {resp.vehicleNumber ? ` • Vehicle: ${resp.vehicleNumber}` : ''}
                      </p>
                    </div>
                    <a
                      href={`tel:${resp.phone}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <PhoneCall className="h-3.5 w-3.5" />
                      {resp.phone}
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>

          <LiveMap
            center={incident.location}
            zoom={14}
            incidentLocation={incident.location}
            responders={incident.assignedResponders.map((r) => ({
              userId: r.responderId,
              name: r.name,
              responderType:
                r.assignmentRole === 'PRIMARY_AMBULANCE' ? 'AMBULANCE' : 'PROFESSIONAL',
              vehicleNumber: r.vehicleNumber ?? null,
              verificationStatus: 'VERIFIED',
              operationalStatus: r.operationalStatus,
              currentLocation: r.currentLocation ?? null,
              currentGridId: null,
              lastSeenAt: r.acceptedAt,
            }))}
            ariaLabel="Live incident and responder tracking map"
            heightClassName="h-80 lg:h-96"
          />
        </div>
      </div>
    </div>
  );
}
