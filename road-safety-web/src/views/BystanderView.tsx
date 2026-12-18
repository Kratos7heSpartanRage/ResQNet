import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  HeartHandshake,
  Lock,
  MapPin,
  Navigation,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Upload,
  WifiOff,
} from 'lucide-react';
import {
  type Coordinates,
  type CreateIncidentRequest,
  type CreateIncidentResponse,
  type IncidentDetailResponse,
  type OptionalIncidentDetails,
  BENGALURU_DEFAULT_CENTER,
  PAN_INDIA_CITY_CENTERS,
} from '@samplewave-51bit/dispatch-core';
import { LiveMap } from '../components/LiveMap';

const IsometricHeroCanvas = lazy(() => import('../components/IsometricHeroCanvas'));
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  Input,
  Skeleton,
  StatusPill,
  Stepper,
} from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';
import { ApiRequestError, apiClient } from '../services/api';
import {
  type MediaUploadItem,
  inferMediaDescriptor,
  uploadMediaWithRetry,
} from '../services/mediaUploader';
import { inferTriageSeverity } from '../services/triageScorer';
import { wsClient } from '../services/ws';
import { useUiStore } from '../store/uiStore';

const SESSION_KEY = 'resqnet_bystander_session_v1';
const USE_MOCK = (import.meta.env.VITE_USE_MOCK_API ?? 'true') !== 'false';

interface SavedBystanderSession {
  incidentId: string;
  bystanderToken: string;
  alertedAmbulanceCount: number;
  alertedProfessionalCount: number;
  dispatchLatencyMs: number;
}

const LOCATION_PRESETS: Array<{ label: string; coords: Coordinates }> = [
  { label: 'Silk Board Junction, Bengaluru', coords: { latitude: 12.9176, longitude: 77.6238, accuracyMeters: 10 } },
  { label: 'Hebbal Flyover, Bengaluru', coords: { latitude: 13.0358, longitude: 77.597, accuracyMeters: 12 } },
  { label: 'MG Road / City Center, Bengaluru', coords: BENGALURU_DEFAULT_CENTER },
  { label: 'Connaught Place, New Delhi', coords: PAN_INDIA_CITY_CENTERS.DELHI },
  { label: 'Mumbai Central Corridor', coords: PAN_INDIA_CITY_CENTERS.MUMBAI },
];

export default function BystanderView() {
  const { t, language } = useTranslation();
  const addToast = useUiStore((s) => s.addToast);
  const offlineQueue = useUiStore((s) => s.offlineSosQueue);
  const enqueueOfflineSos = useUiStore((s) => s.enqueueOfflineSos);
  const clearOfflineSosQueue = useUiStore((s) => s.clearOfflineSosQueue);

  const [coords, setCoords] = useState<Coordinates>({
    latitude: 12.9176,
    longitude: 77.6238,
    accuracyMeters: 12,
  });
  const [addressQuery, setAddressQuery] = useState('');
  const [gpsStatus, setGpsStatus] = useState<string>(
    'Preset pin active — tap GPS or map to adjust',
  );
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
  const [loadingIncident, setLoadingIncident] = useState<boolean>(false);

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

  const submitSosPayload = async (payload: CreateIncidentRequest) => {
    const start = performance.now();
    const created: CreateIncidentResponse = await apiClient.createIncident(payload);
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
  };

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (offlineQueue.length > 0) {
        const latest = offlineQueue[offlineQueue.length - 1]!;
        try {
          await submitSosPayload(latest);
          clearOfflineSosQueue();
          addToast({
            variant: 'success',
            title: 'Queued SOS Sent',
            message: 'Connection restored and emergency dispatch is now live.',
          });
        } catch {
          // keep queued
        }
      }
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [offlineQueue, clearOfflineSosQueue, addToast]);

  // Live WS + polling fallback for tracking
  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoadingIncident(true);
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
      })
      .finally(() => {
        if (active) setLoadingIncident(false);
      });

    wsClient.connect(session.bystanderToken);
    wsClient.send({ type: 'subscribe.incident', incidentId: session.incidentId });

    const refresh = () => {
      apiClient
        .getIncident(session.incidentId, { bystanderToken: session.bystanderToken })
        .then((data) => {
          if (active) setIncident(data);
        })
        .catch(() => undefined);
    };

    const unsub = wsClient.subscribe((event) => {
      if (
        (event.type === 'incident.updated' || event.type === 'responder.location') &&
        event.incidentId === session.incidentId
      ) {
        refresh();
      }
    });

    const pollTimer = window.setInterval(refresh, 10_000);

    return () => {
      active = false;
      unsub();
      window.clearInterval(pollTimer);
    };
  }, [session?.incidentId, session?.bystanderToken]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable — use search or tap map');
      return;
    }

    const applyPosition = (pos: GeolocationPosition) => {
      setCoords({
        latitude: Number(pos.coords.latitude.toFixed(6)),
        longitude: Number(pos.coords.longitude.toFixed(6)),
        accuracyMeters: Math.round(pos.coords.accuracy),
      });
      setGpsStatus(`GPS locked (±${Math.round(pos.coords.accuracy)}m)`);
    };

    const reportError = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        setGpsStatus('Location permission denied — select area or tap map to adjust pin');
      } else if (err.code === err.TIMEOUT) {
        setGpsStatus('Location timed out — select area or tap map to adjust pin');
      } else {
        setGpsStatus('Location unavailable (check OS Location Services) — select area or tap map');
      }
    };

    setGpsStatus('Detecting GPS location...');
    navigator.geolocation.getCurrentPosition(
      applyPosition,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reportError(err);
          return;
        }
        // Desktop/laptop browsers often fail high-accuracy GPS; fall back to Wi-Fi/network location.
        setGpsStatus('Refining location via network...');
        navigator.geolocation.getCurrentPosition(applyPosition, reportError, {
          enableHighAccuracy: false,
          timeout: 10_000,
          maximumAge: 60_000,
        });
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 30_000 },
    );
  };

  const handleAddressSelect = (label: string) => {
    setAddressQuery(label);
    const match = LOCATION_PRESETS.find((p) => p.label === label);
    if (match) {
      setCoords(match.coords);
      setGpsStatus(`Pin moved to ${match.label}`);
    }
  };

  const handleTriggerSos = async () => {
    setSosError(null);
    setSosLoading(true);
    const payload: CreateIncidentRequest = {
      location: coords,
      reportedAtClient: new Date().toISOString(),
      severityEstimate: 'UNKNOWN',
      bystanderPhoneTemp: phone.trim().length >= 7 ? phone.trim() : undefined,
      consentContactShare: consentShare,
    };

    if (!isOnline) {
      enqueueOfflineSos(payload);
      setSosLoading(false);
      addToast({
        variant: 'warning',
        title: 'SOS Queued Offline',
        message: 'Will transmit automatically when network returns. Call 112 if urgent.',
      });
      return;
    }

    try {
      await submitSosPayload(payload);
    } catch (err) {
      if (err instanceof TypeError) {
        enqueueOfflineSos(payload);
        setSosError('Network unreachable — SOS queued for automatic retry. Or dial 112.');
      } else {
        setSosError(
          err instanceof ApiRequestError
            ? err.message
            : 'Unable to reach dispatch server. Please retry or dial 112.',
        );
      }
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
    if (USE_MOCK) {
      const { simStore } = await import('../mocks/simStore');
      simStore.simulateUploadAlwaysFail = shouldDrop;
    }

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
      return exists ? prev.map((u) => (u.localId === localId ? base : u)) : [base, ...prev];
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
    await startFileUpload(file, item.localId, true);
  };

  const handleResetSession = () => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
    setIncident(null);
    setUploads([]);
    setPatchMessage(null);
  };

  // --- HOME & 1-TAP SOS VIEW (Zero Login, Uncluttered) ---
  if (!session) {
    return (
      <div className="space-y-6">
        {!isOnline && (
          <Alert variant="warning" title={t.controls.offlineBanner}>
            {offlineQueue.length > 0 ? `${offlineQueue.length} SOS report queued.` : undefined}
          </Alert>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="flex flex-col justify-between gap-5 lg:col-span-5">
            <div className="space-y-2">
              <StatusPill label="PUBLIC EMERGENCY SERVICE" tone="primary" />
              <h1 className="text-2xl font-extrabold text-[var(--color-text)] sm:text-3xl">
                {t.bystander.homeTitle}
              </h1>
              <p className="text-base text-[var(--color-text-secondary)]">
                {t.bystander.homeSubtitle}
              </p>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={handleTriggerSos}
                disabled={sosLoading}
                aria-label="Trigger Emergency SOS"
                className="sos-pulse-ring flex min-h-32 w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[var(--radius-card)] bg-[var(--color-sos)] px-6 py-5 text-white shadow-[var(--shadow-md)] transition duration-150 hover:-translate-y-[1px] hover:bg-[var(--color-sos-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <AlertTriangle className="h-9 w-9" strokeWidth={2} />
                <span className="text-2xl font-extrabold tracking-tight">
                  {sosLoading ? t.bystander.sosSending : t.bystander.sosCta}
                </span>
                <span className="text-xs font-medium text-white/90">
                  {t.bystander.sosSub}
                </span>
              </button>

              <a
                href="tel:112"
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-2 text-sm font-bold text-[var(--color-primary)] hover:bg-[var(--color-surface)]"
              >
                <PhoneCall className="h-4 w-4" strokeWidth={1.75} />
                {t.bystander.dialFallback}
              </a>
            </div>

            {sosError && <Alert variant="danger">{sosError}</Alert>}

            {/* Location & Optional Callback */}
            <div className="space-y-3 rounded-[var(--radius-input)] border border-[var(--color-info)]/30 bg-[var(--color-card-tint-blue)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold tracking-wide text-[var(--color-text-secondary)] uppercase">
                  {t.bystander.locationStepTitle}
                </span>
                <Button variant="secondary" onClick={handleLocateMe} className="min-h-9 px-3 py-1 text-xs">
                  <Navigation className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {t.bystander.useGps}
                </Button>
              </div>
              <p className="text-xs text-[var(--color-text-secondary)]" aria-live="polite">
                {gpsStatus} ({coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)})
              </p>

              <Input
                label={t.bystander.addressFallbackLabel}
                list="resqnet-corridor-presets"
                value={addressQuery}
                onChange={(e) => handleAddressSelect(e.target.value)}
                placeholder="Type Silk Board, Hebbal, Delhi, Mumbai..."
              />
              <datalist id="resqnet-corridor-presets">
                {LOCATION_PRESETS.map((p) => (
                  <option key={p.label} value={p.label} />
                ))}
              </datalist>

              <Input
                label={t.bystander.phoneLabel}
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
              />
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--color-text)]">
                <input
                  type="checkbox"
                  checked={consentShare}
                  onChange={(e) => setConsentShare(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                {t.bystander.consentLabel}
              </label>
            </div>
          </Card>

          <div className="space-y-4 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-[var(--color-text)]">
                <MapPin className="h-4 w-4 text-[var(--color-sos)]" strokeWidth={1.75} />
                {t.bystander.locationStepTitle}
              </h2>
              <span className="font-mono text-xs text-[var(--color-text-secondary)]">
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
                setGpsStatus('Manual SOS pin updated on map');
              }}
              ariaLabel="Crash location selection map"
              heightClassName="h-72 lg:h-[360px]"
            />

            {/* 3 Simple Trust Points */}
            <div className="grid gap-3 sm:grid-cols-3">
              <Card className="border-t-4 border-t-[var(--color-primary)] bg-[var(--color-card-tint-blue)] p-4">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary)]">
                  <Clock className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h3 className="mt-2.5 text-sm font-bold">{t.bystander.trust1Title}</h3>
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                  {t.bystander.trust1Desc}
                </p>
              </Card>
              <Card className="border-t-4 border-t-[var(--color-success)] bg-[var(--color-card-tint-emerald)] p-4">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-success-soft)] text-[var(--color-success)]">
                  <HeartHandshake className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h3 className="mt-2.5 text-sm font-bold">{t.bystander.trust2Title}</h3>
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                  {t.bystander.trust2Desc}
                </p>
              </Card>
              <Card className="border-t-4 border-t-[var(--color-info)] bg-[var(--color-card-tint-amber)] p-4">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--color-info-soft)] text-[var(--color-info)]">
                  <Lock className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <h3 className="mt-2.5 text-sm font-bold">{t.bystander.trust3Title}</h3>
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                  {t.bystander.trust3Desc}
                </p>
              </Card>
            </div>
          </div>
        </div>

        {/* Interactive 3D Isometric Dispatch Walkthrough (Lazy-loaded, below primary SOS controls) */}
        <Suspense fallback={null}>
          <section aria-label="How ResQNet dispatch works" className="pt-2">
            <IsometricHeroCanvas>
              <StatusPill label="HOW RESQNET SAVES GOLDEN HOUR MINUTES" tone="primary" />
              <h2 className="text-xl font-extrabold text-[var(--color-text)] sm:text-2xl">
                {language === 'hi'
                  ? 'SOS से एम्बुलेंस पहुँचने तक — लाइव डिस्पैच सिमुलेशन'
                  : 'From 1-Tap SOS to On-Scene Care — Live Dispatch Simulation'}
              </h2>
              <p className="text-sm leading-relaxed text-[var(--color-text-secondary)]">
                {language === 'hi'
                  ? 'H3 ग्रिड रीडिनेस, वेव 0–2 एम्बुलेंस व स्वयंसेवक अलर्ट, परमाणु केस स्वीकृति और समाप्ति पर स्वतः गोपनीयता मास्किंग को एक नज़र में देखें।'
                  : 'Watch how ResQNet routes nearest ambulances via H3 cells, escalates to verified trauma volunteers if needed, prevents double dispatch, and masks bystander coordinates once resolved.'}
              </p>
              <ul className="space-y-2 text-xs text-[var(--color-text)]">
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-success)]" strokeWidth={1.75} />
                  <span>
                    {language === 'hi'
                      ? 'सड़क मृत्यु दर संकट (36.3 बनाम 21.6 मृत्यु / 100 दुर्घटनाएँ) कम करने के लिए त्वरित समन्वय।'
                      : 'Built to cut Golden Hour delays driving fatal severity (36.3 vs 21.6 deaths per 100 accidents).'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]" strokeWidth={1.75} />
                  <span>
                    {language === 'hi'
                      ? '7-चरणीय इंटरैक्टिव प्रवाह देखने के लिए दाईं ओर किसी भी चरण पर क्लिक करें।'
                      : 'Click any of the 7 stages on the right to inspect each phase of an emergency response.'}
                  </span>
                </li>
              </ul>
            </IsometricHeroCanvas>
          </section>
        </Suspense>
      </div>
    );
  }

  if (loadingIncident && !incident) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (!incident) return null;

  const trackerSteps = [
    { id: 'ALERTING', label: 'Alert Sent' },
    { id: 'DISPATCHED', label: 'Accepted' },
    { id: 'EN_ROUTE', label: 'On the Way' },
    { id: 'ARRIVED_ON_SCENE', label: 'Arrived' },
    { id: 'TRANSPORTING', label: 'To Hospital' },
    { id: 'RESOLVED', label: 'Resolved' },
  ] as const;

  return (
    <div className="space-y-6">
      <Breadcrumb
        items={[
          { label: t.nav.bystander, to: '/' },
          { label: `SOS #${incident.id.slice(0, 8)}` },
        ]}
      />

      {/* Calm Confirmation Banner */}
      <Alert
        variant="success"
        title={t.bystander.liveBannerTitle}
        action={
          <Button variant="secondary" onClick={handleResetSession}>
            {t.bystander.reportAnother}
          </Button>
        }
      >
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <StatusPill label={incident.status} />
          <span className="font-mono text-xs">
            Dispatched in {session.dispatchLatencyMs}ms • Grid {incident.gridId}
          </span>
          <span className="text-xs">
            • {session.alertedAmbulanceCount} ambulance(s), {session.alertedProfessionalCount} responder(s) notified
          </span>
        </div>
      </Alert>

      <Stepper
        steps={trackerSteps}
        activeStepId={incident.status}
        ariaLabel="Live emergency response timeline"
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Optional Scene Details & Non-Blocking Media */}
        <div className="space-y-6 lg:col-span-6">
          <Card>
            <form onSubmit={handleSaveOptionalDetails} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[var(--color-text)]">
                  {t.bystander.detailsStepTitle}
                </h2>
                <StatusPill label={`Triage: ${triagePreview.severity}`} tone="warning" />
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-bold text-[var(--color-text-secondary)] uppercase">
                  {t.bystander.injuredLabel}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: '1', count: 1 },
                    { label: '2–3', count: 2 },
                    { label: '4+', count: 4 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        setDetails((d) => ({ ...d, injuredCountEstimate: opt.count }))
                      }
                      className={`min-h-12 cursor-pointer rounded-[var(--radius-input)] border text-sm font-bold transition ${
                        details.injuredCountEstimate === opt.count
                          ? 'border-[var(--color-primary)] bg-[var(--color-primary)] text-white'
                          : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-bold text-[var(--color-text-secondary)] uppercase">
                  {t.bystander.situationLabel}
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    aria-pressed={!!details.victimsTrapped}
                    onClick={() =>
                      setDetails((d) => ({ ...d, victimsTrapped: !d.victimsTrapped }))
                    }
                    className={`min-h-12 cursor-pointer rounded-[var(--radius-input)] border px-3 py-2 text-left text-sm font-semibold transition ${
                      details.victimsTrapped
                        ? 'border-[var(--color-sos)] bg-[var(--color-sos-soft)] text-[var(--color-sos)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text)]'
                    }`}
                  >
                    {t.bystander.trapped}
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
                    className={`min-h-12 cursor-pointer rounded-[var(--radius-input)] border px-3 py-2 text-left text-sm font-semibold transition ${
                      details.victimsUnconscious
                        ? 'border-[var(--color-sos)] bg-[var(--color-sos-soft)] text-[var(--color-sos)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text)]'
                    }`}
                  >
                    {t.bystander.unconscious}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!!details.fireOrFuelLeak}
                    onClick={() =>
                      setDetails((d) => ({ ...d, fireOrFuelLeak: !d.fireOrFuelLeak }))
                    }
                    className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border px-3 py-2 text-left text-sm font-semibold transition ${
                      details.fireOrFuelLeak
                        ? 'border-[var(--color-warning)] bg-[var(--color-warning-soft)] text-[var(--color-warning)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text)]'
                    }`}
                  >
                    <Flame className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                    {t.bystander.fire}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!!details.roadBlocked}
                    onClick={() =>
                      setDetails((d) => ({ ...d, roadBlocked: !d.roadBlocked }))
                    }
                    className={`min-h-12 cursor-pointer rounded-[var(--radius-input)] border px-3 py-2 text-left text-sm font-semibold transition ${
                      details.roadBlocked
                        ? 'border-[var(--color-warning)] bg-[var(--color-warning-soft)] text-[var(--color-warning)]'
                        : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-text)]'
                    }`}
                  >
                    {t.bystander.roadBlocked}
                  </button>
                </div>
              </div>

              <Input
                label={t.bystander.landmarkLabel}
                value={details.landmarkDescription ?? ''}
                onChange={(e) =>
                  setDetails((d) => ({ ...d, landmarkDescription: e.target.value }))
                }
                placeholder="Near Silk Board flyover north ramp"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button type="submit" disabled={patchLoading}>
                  {t.bystander.sendDetails}
                </Button>
                {patchMessage && (
                  <span role="status" className="text-xs font-semibold text-[var(--color-success)]">
                    {patchMessage}
                  </span>
                )}
              </div>
            </form>
          </Card>

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-[var(--color-text)]">
                <Upload className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
                {t.bystander.mediaTitle}
              </h2>
              {!isOnline && <StatusPill label="OFFLINE" tone="warning" />}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-4 py-2 text-sm font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface)]">
                <Upload className="h-4 w-4" strokeWidth={1.75} />
                {t.bystander.mediaUploadCta}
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

              {USE_MOCK && (
                <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--color-text-secondary)]">
                  <input
                    type="checkbox"
                    checked={simulateDrop}
                    onChange={(e) => setSimulateDrop(e.target.checked)}
                    className="h-4 w-4 accent-[var(--color-warning)]"
                  />
                  {t.bystander.simulateDrop}
                </label>
              )}
            </div>

            {uploads.length > 0 && (
              <ul className="space-y-2">
                {uploads.map((item) => (
                  <li
                    key={item.localId}
                    className="rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{item.fileName}</span>
                      <StatusPill label={item.status} />
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
                      <div
                        className="h-full bg-[var(--color-primary)] transition-all"
                        style={{ width: `${item.progressPct}%` }}
                      />
                    </div>
                    {item.errorMessage && (
                      <div className="mt-2 flex items-center justify-between gap-2 text-[var(--color-sos)]">
                        <span>{item.errorMessage}</span>
                        {item.status === 'FAILED' && (
                          <Button
                            variant="secondary"
                            onClick={() => void handleRetryUpload(item)}
                            className="min-h-8 px-2.5 py-1 text-xs"
                          >
                            <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                            {t.bystander.retryUpload}
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {/* Right: Live Responder Tracker + Calm First-Aid Cards */}
        <div className="space-y-6 lg:col-span-6">
          <Card className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--color-text)]">
              <ShieldCheck className="h-5 w-5 text-[var(--color-success)]" strokeWidth={1.75} />
              {t.bystander.trackerTitle}
            </h2>

            {incident.assignedResponders.length === 0 ? (
              <Alert variant="info">{t.bystander.waitingResponder}</Alert>
            ) : (
              <div className="space-y-2.5">
                {incident.assignedResponders.map((resp) => (
                  <div
                    key={resp.responderId}
                    className="status-flash flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[var(--color-text)]">
                          {resp.name}
                        </span>
                        <StatusPill label={resp.operationalStatus} />
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
                        {resp.assignmentRole.replace(/_/g, ' ')}
                        {resp.vehicleNumber ? ` • ${resp.vehicleNumber}` : ''}
                      </p>
                    </div>
                    {resp.phone && resp.phone !== 'REDACTED' && (
                      <a
                        href={`tel:${resp.phone}`}
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-[var(--radius-input)] bg-[var(--color-success)] px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.75} />
                        {resp.phone}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}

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
              ariaLabel="Live emergency response tracking map"
              heightClassName="h-64"
            />
          </Card>

          {/* Calm First-Aid Do / Don't Guide */}
          <Card className="space-y-3">
            <h2 className="text-base font-bold text-[var(--color-text)]">
              {t.bystander.firstAidTitle}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-[var(--radius-input)] border border-[var(--color-success)]/30 bg-[var(--color-success-soft)] p-3 text-xs">
                <p className="mb-1.5 flex items-center gap-1 font-bold text-[var(--color-success)]">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} /> DO
                </p>
                <ul className="list-disc space-y-1 pl-4 text-[var(--color-text)]">
                  <li>{t.bystander.firstAidDo1}</li>
                  <li>{t.bystander.firstAidDo2}</li>
                </ul>
              </div>
              <div className="rounded-[var(--radius-input)] border border-[var(--color-sos)]/30 bg-[var(--color-sos-soft)] p-3 text-xs">
                <p className="mb-1.5 flex items-center gap-1 font-bold text-[var(--color-sos)]">
                  <WifiOff className="h-4 w-4" strokeWidth={1.75} /> DO NOT
                </p>
                <ul className="list-disc space-y-1 pl-4 text-[var(--color-text)]">
                  <li>{t.bystander.firstAidDont1}</li>
                  <li>{t.bystander.firstAidDont2}</li>
                  <li>{t.bystander.firstAidDont3}</li>
                </ul>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
