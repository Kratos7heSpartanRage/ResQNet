import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  Download,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  type GridCoverageResponse,
  type OperationalStatus,
  type ResponderSummary,
  type VerificationStatus,
} from '@samplewave-51bit/dispatch-core';
import { LiveMap } from '../components/LiveMap';
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  Skeleton,
  StatusPill,
} from '../components/ui';
import optimizationReportJson from '../data/optimization-report.json';
import { useTranslation } from '../i18n/useTranslation';
import { simStore } from '../mocks/simStore';
import {
  type AdminIncidentFeedItem,
  type AdminResponderItem,
  apiClient,
} from '../services/api';
import { wsClient } from '../services/ws';
import { useUiStore } from '../store/uiStore';
import type { OptimizationReport } from '../types/optimization';

const report = optimizationReportJson as OptimizationReport;
const USE_MOCK = (import.meta.env.VITE_USE_MOCK_API ?? 'true') !== 'false';
const MOCK_ADMIN_TOKEN = 'mock-jwt:99999999-9999-4999-8999-999999999901';

const BREAKDOWN_KEYS: OperationalStatus[] = [
  'AVAILABLE',
  'DISPATCHED',
  'EN_ROUTE_TO_SCENE',
  'ON_SCENE',
  'TRANSPORTING',
  'RETURNING',
  'ON_BREAK',
  'MAINTENANCE',
  'OFFLINE',
];

const SEVERITY_ORDER: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  UNKNOWN: 4,
};

export default function OpsDashboardView() {
  const { t } = useTranslation();
  const addToast = useUiStore((s) => s.addToast);

  const [adminToken, setAdminToken] = useState<string | null>(
    USE_MOCK ? MOCK_ADMIN_TOKEN : null,
  );
  const [adminEmail, setAdminEmail] = useState('admin@roadsafety.local');
  const [adminPassword, setAdminPassword] = useState('Admin@RoadSafety123!');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);

  const [coverage, setCoverage] = useState<GridCoverageResponse | null>(null);
  const [responders, setResponders] = useState<ResponderSummary[]>([]);
  const [adminResponders, setAdminResponders] = useState<AdminResponderItem[]>([]);
  const [incidents, setIncidents] = useState<AdminIncidentFeedItem[]>([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ALERTING' | 'ACTIVE' | 'RESOLVED'>(
    'ALL',
  );

  const [loading, setLoading] = useState<boolean>(USE_MOCK);
  const [error, setError] = useState<string | null>(null);
  const [wsAlerts, setWsAlerts] = useState<string[]>([]);
  const [showVectors, setShowVectors] = useState<boolean>(true);
  const [activeSubTab, setActiveSubTab] = useState<
    'readiness' | 'optimization' | 'verification'
  >('readiness');

  const fetchOpsData = useCallback(async () => {
    if (!adminToken) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const [cov, adminRespList, incFeed] = await Promise.all([
        apiClient.getGridCoverage(adminToken),
        apiClient.listAdminResponders(adminToken),
        apiClient.listIncidents(adminToken),
      ]);
      setCoverage(cov);
      setAdminResponders(adminRespList.items);
      setIncidents(incFeed.items);
      if (!selectedIncidentId && incFeed.items.length > 0) {
        setSelectedIncidentId(incFeed.items[0]!.id);
      }

      if (USE_MOCK) {
        const respList = await apiClient.listResponders();
        setResponders(respList.responders);
      } else {
        setResponders([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load control room data');
    } finally {
      setLoading(false);
    }
  }, [adminToken, selectedIncidentId]);

  useEffect(() => {
    if (!adminToken) return;
    void fetchOpsData();
    wsClient.connect(adminToken);
    wsClient.send({ type: 'subscribe.ops' });

    const unsub = wsClient.subscribe((event) => {
      if (event.type === 'grid.understaffed') {
        const msg = `Grid ${event.gridId} (${event.riskLevel}) dropped to ${event.availableAmbulances}/${event.minRequired} AVAILABLE`;
        setWsAlerts((prev) => [msg, ...prev.slice(0, 4)]);
        addToast({
          variant: 'warning',
          title: 'Grid Readiness Alert (<2 Units)',
          message: msg,
        });
        void fetchOpsData();
      } else if (event.type === 'incident.updated' || event.type === 'responder.location') {
        void fetchOpsData();
      }
    });

    return unsub;
  }, [adminToken, fetchOpsData, addToast]);

  const sortedIncidents = useMemo(() => {
    const filtered = incidents.filter((inc) => {
      if (statusFilter === 'ALL') return true;
      if (statusFilter === 'ALERTING') return inc.status === 'ALERTING';
      if (statusFilter === 'RESOLVED') {
        return (
          inc.status === 'RESOLVED' ||
          inc.status === 'CANCELLED' ||
          inc.status === 'FALSE_ALARM'
        );
      }
      return (
        inc.status === 'DISPATCHED' ||
        inc.status === 'EN_ROUTE' ||
        inc.status === 'ARRIVED_ON_SCENE' ||
        inc.status === 'TRANSPORTING'
      );
    });
    return [...filtered].sort(
      (a, b) =>
        (SEVERITY_ORDER[a.severityEstimate] ?? 9) -
          (SEVERITY_ORDER[b.severityEstimate] ?? 9) ||
        a.reportedAt.localeCompare(b.reportedAt),
    );
  }, [incidents, statusFilter]);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.id === selectedIncidentId) ?? sortedIncidents[0] ?? null,
    [incidents, sortedIncidents, selectedIncidentId],
  );

  const availableAmbulanceCount = useMemo(
    () =>
      coverage?.grids.reduce((acc, g) => acc + g.availableAmbulances, 0) ?? 0,
    [coverage],
  );

  const activeIncidentCount = useMemo(
    () =>
      incidents.filter(
        (i) =>
          i.status !== 'RESOLVED' &&
          i.status !== 'CANCELLED' &&
          i.status !== 'FALSE_ALARM',
      ).length,
    [incidents],
  );

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const res = await apiClient.login({
        phoneOrEmail: adminEmail,
        password: adminPassword,
      });
      if (res.user.role !== 'ADMIN') {
        setAuthError('ADMIN role required for Control Room access.');
        return;
      }
      setLoading(true);
      setAdminToken(res.accessToken);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Admin login failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyResponder = async (
    responderId: string,
    verificationStatus: VerificationStatus,
  ) => {
    if (!adminToken) return;
    setError(null);
    try {
      await apiClient.updateResponderVerification(
        responderId,
        verificationStatus,
        adminToken,
      );
      await fetchOpsData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification update failed');
    }
  };

  const handleApplyRepositioning = async () => {
    const understaffed = coverage?.grids.filter((g) => g.isUnderstaffed) ?? [];
    if (understaffed.length > 0 && report.repositioningRecommendations.length > 0) {
      const rec = report.repositioningRecommendations[0]!;
      const surplusResponder = responders.find(
        (r) =>
          r.responderType === 'AMBULANCE' &&
          r.operationalStatus === 'AVAILABLE' &&
          r.currentGridId === rec.fromGridId,
      );
      if (surplusResponder) {
        simStore.moveResponderToGrid(surplusResponder.userId, rec.toGridId);
      }
    }
    for (const grid of understaffed) {
      const breakAmb = responders.find(
        (r) =>
          r.responderType === 'AMBULANCE' &&
          r.operationalStatus !== 'AVAILABLE' &&
          r.currentGridId === grid.gridId,
      );
      if (breakAmb) {
        simStore.moveResponderToGrid(breakAmb.userId, grid.gridId);
      }
    }
    await fetchOpsData();
  };

  const handleResetDemoFleet = async () => {
    simStore.reset();
    setWsAlerts([]);
    await fetchOpsData();
  };

  const handleExportCsv = () => {
    const rows = [
      ['GridId', 'ZoneName', 'RiskLevel', 'Available', 'MinRequired', 'Understaffed'],
      ...(coverage?.grids.map((g) => [
        g.gridId,
        `"${g.name ?? g.gridId}"`,
        g.riskLevel,
        String(g.availableAmbulances),
        String(g.minAmbulances),
        String(g.isUnderstaffed),
      ]) ?? []),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'resqnet-grid-readiness.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!adminToken) {
    return (
      <div className="mx-auto max-w-md space-y-5">
        <Breadcrumb items={[{ label: t.nav.bystander, to: '/' }, { label: t.nav.ops }]} />
        <Card className="space-y-5">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-extrabold text-[var(--color-text)]">
              <Lock className="h-5 w-5 text-[var(--color-primary)]" strokeWidth={1.75} />
              {t.ops.adminSignInTitle}
            </h1>
            <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
              Admin authentication is required for control room readiness &amp; unit verification.
            </p>
          </div>

          {authError && <Alert variant="danger">{authError}</Alert>}

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <Input
              label="Admin Email or Phone"
              type="text"
              required
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
            />
            <Input
              label="Password"
              type="password"
              required
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
            />
            <Button type="submit" fullWidth size="lg" disabled={authLoading}>
              {authLoading ? 'Signing In...' : t.ops.adminSignInCta}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  if (loading && !coverage) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Breadcrumb items={[{ label: t.nav.bystander, to: '/' }, { label: t.nav.ops }]} />

      {/* Top Ops Header */}
      <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-[var(--color-text)]">
            <Layers className="h-5 w-5 text-[var(--color-primary)]" strokeWidth={1.75} />
            {t.ops.title}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
            {t.ops.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveSubTab('readiness')}
              className={`cursor-pointer rounded px-3 py-1.5 ${
                activeSubTab === 'readiness'
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'text-[var(--color-text-secondary)]'
              }`}
            >
              {t.ops.tabLive}
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('optimization')}
              className={`cursor-pointer rounded px-3 py-1.5 ${
                activeSubTab === 'optimization'
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'text-[var(--color-text-secondary)]'
              }`}
            >
              Model Optimization ({report.summary.responseTimeReductionPct}% Faster)
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('verification')}
              className={`cursor-pointer rounded px-3 py-1.5 ${
                activeSubTab === 'verification'
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'text-[var(--color-text-secondary)]'
              }`}
            >
              Verify Units (
              {adminResponders.filter((r) => r.verificationStatus === 'PENDING').length})
            </button>
          </div>

          <Button variant="secondary" onClick={() => void fetchOpsData()}>
            <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
            Refresh
          </Button>
          {USE_MOCK && (
            <Button variant="secondary" onClick={() => void handleResetDemoFleet()}>
              Reset Fleet
            </Button>
          )}
        </div>
      </Card>

      {/* Top KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-t-4 border-t-[var(--color-info)] bg-[var(--color-card-tint-blue)] p-4">
          <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
            {t.ops.kpiActive}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--color-info)]">
            {activeIncidentCount}
          </p>
        </Card>
        <Card className="border-t-4 border-t-[var(--color-primary)] bg-[var(--color-primary-soft)] p-4">
          <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
            {t.ops.kpiResponse}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--color-primary)]">
            {report.summary.optimizedMeanResponseSec}s
          </p>
        </Card>
        <Card className="border-t-4 border-t-[var(--color-success)] bg-[var(--color-card-tint-emerald)] p-4">
          <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
            {t.ops.kpiAvailable}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--color-success)]">
            {availableAmbulanceCount}
          </p>
        </Card>
        <Card
          className={`border-t-4 p-4 ${
            (coverage?.totalUnderstaffedGrids ?? 0) > 0
              ? 'border-t-[var(--color-sos)] bg-[var(--color-card-tint-rose)]'
              : 'border-t-[var(--color-success)] bg-[var(--color-card-tint-emerald)]'
          }`}
        >
          <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
            {t.ops.kpiUnderstaffed}
          </p>
          <p
            className={`mt-1 text-2xl font-extrabold ${
              (coverage?.totalUnderstaffedGrids ?? 0) > 0
                ? 'text-[var(--color-sos)]'
                : 'text-[var(--color-success)]'
            }`}
          >
            {coverage?.totalUnderstaffedGrids ?? 0}
          </p>
        </Card>
      </div>

      {error && <Alert variant="danger">{error}</Alert>}

      {/* Understaffed Grid Alert */}
      {coverage && coverage.totalUnderstaffedGrids > 0 ? (
        <Alert
          variant="danger"
          title={`Coverage Alert: ${coverage.totalUnderstaffedGrids} Grid Zone(s) Below Minimum 2 Available Ambulances`}
          action={
            USE_MOCK && (
              <Button variant="primary" onClick={() => void handleApplyRepositioning()}>
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                {t.ops.applyRebalance}
              </Button>
            )
          }
        >
          {wsAlerts[0] ??
            'Units in ON_BREAK, MAINTENANCE, or TRANSPORTING do not count toward readiness.'}
        </Alert>
      ) : (
        <Alert variant="success">
          All monitored H3 corridors meet the &ge;2 AVAILABLE ambulance readiness target.
        </Alert>
      )}

      {activeSubTab === 'readiness' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Panel: Incident Queue */}
          <Card className="space-y-3 lg:col-span-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--color-text)] uppercase">
                {t.ops.incidentQueue}
              </h2>
              <Select
                label="Filter"
                aria-label="Filter incident queue"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as 'ALL' | 'ALERTING' | 'ACTIVE' | 'RESOLVED',
                  )
                }
                className="min-h-9 py-1 text-xs"
              >
                <option value="ALL">All</option>
                <option value="ALERTING">Alerting</option>
                <option value="ACTIVE">Active</option>
                <option value="RESOLVED">Resolved</option>
              </Select>
            </div>

            {sortedIncidents.length === 0 ? (
              <EmptyState
                title="No Incidents"
                description="Active SOS reports will appear here sorted by severity."
              />
            ) : (
              <ul className="space-y-2">
                {sortedIncidents.map((inc) => {
                  const isSelected = selectedIncident?.id === inc.id;
                  return (
                    <li key={inc.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedIncidentId(inc.id)}
                        className={`w-full cursor-pointer rounded-[var(--radius-input)] border p-3 text-left text-xs transition ${
                          isSelected
                            ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10'
                            : 'border-[var(--color-border)] bg-[var(--color-surface-subtle)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <StatusPill label={inc.severityEstimate} />
                          <StatusPill label={inc.status} />
                        </div>
                        <p className="mt-1.5 font-mono text-[11px] text-[var(--color-text-secondary)]">
                          #{inc.id.slice(0, 8)} • Grid {inc.gridId.slice(0, 8)}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Center: Map */}
          <div className="space-y-3 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[var(--color-text)]">
                Bengaluru H3 Resolution-8 Readiness Map
              </h2>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-primary)]">
                <input
                  type="checkbox"
                  checked={showVectors}
                  onChange={(e) => setShowVectors(e.target.checked)}
                  className="h-4 w-4 accent-[var(--color-primary)]"
                />
                MILP Rebalance Vectors
              </label>
            </div>
            <LiveMap
              zoom={11}
              grids={coverage?.grids ?? []}
              responders={responders}
              incidentLocation={selectedIncident?.location ?? null}
              repositioningVectors={
                showVectors ? report.repositioningRecommendations : []
              }
              ariaLabel="Control room H3 grid coverage map"
              heightClassName="h-96 lg:h-[460px]"
            />
          </div>

          {/* Right Panel: Selected Incident & Grid Breakdown */}
          <div className="space-y-4 lg:col-span-4">
            {selectedIncident && (
              <Card className="space-y-2">
                <h2 className="text-sm font-bold text-[var(--color-text)] uppercase">
                  {t.ops.incidentDetail}
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill label={selectedIncident.status} />
                  <StatusPill label={selectedIncident.severityEstimate} />
                </div>
                <p className="font-mono text-xs text-[var(--color-text-secondary)]">
                  Grid {selectedIncident.gridId} • v{selectedIncident.version}
                </p>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Wave progression: {selectedIncident.status === 'ALERTING' ? 'Wave 0 -> 1 -> 2 escalating' : 'Unit assigned'}
                </p>
              </Card>
            )}

            <div className="space-y-3">
              {coverage?.grids.map((grid) => (
                <Card
                  key={grid.gridId}
                  className={`p-3.5 ${
                    grid.isUnderstaffed ? 'border-[var(--color-sos)]' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[var(--color-text)]">
                        {grid.name ?? grid.gridId}
                      </h3>
                      <p className="font-mono text-[11px] text-[var(--color-text-secondary)]">
                        {grid.gridId}
                      </p>
                    </div>
                    <StatusPill
                      label={`${grid.availableAmbulances}/${grid.minAmbulances} Ready`}
                      tone={grid.isUnderstaffed ? 'danger' : 'success'}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {BREAKDOWN_KEYS.filter((k) => (grid.statusBreakdown[k] ?? 0) > 0).map(
                      (k) => (
                        <span
                          key={k}
                          className="rounded border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-2 py-0.5 text-[11px]"
                        >
                          {k}: <strong>{grid.statusBreakdown[k] ?? 0}</strong>
                        </span>
                      ),
                    )}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeSubTab === 'optimization' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-[var(--color-text)]">
              Dispatch Optimization &amp; Golden Hour Analytics
            </h2>
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="h-4 w-4" strokeWidth={1.75} />
              {t.ops.exportCsv}
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
                Mean Response Time
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--color-primary)]">
                {report.summary.optimizedMeanResponseSec}s
              </p>
              <p className="mt-1 text-xs text-[var(--color-success)]">
                Baseline {report.summary.baselineMeanResponseSec}s (-
                {report.summary.responseTimeReductionPct}%)
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
                Golden Hour (&le;8m) SLA
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--color-success)]">
                {report.summary.optimizedGoldenHourSlaPct}%
              </p>
              <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                Baseline: {report.summary.baselineGoldenHourSlaPct}%
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
                Understaffed Grid-Min
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--color-warning)]">
                {report.summary.optimizedUnderstaffedGridMinutes}
              </p>
              <p className="mt-1 text-xs text-[var(--color-success)]">
                -{report.summary.understaffedReductionPct}% vs baseline
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-bold text-[var(--color-text-secondary)] uppercase">
                P95 Response Time
              </p>
              <p className="mt-1 text-2xl font-extrabold text-[var(--color-text)]">
                {report.summary.optimizedP95ResponseSec}s
              </p>
              <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                Baseline: {report.summary.baselineP95ResponseSec}s
              </p>
            </Card>
          </div>

          {/* Recharts Analytics */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="space-y-3">
              <h3 className="text-sm font-bold">
                Hourly Corridor Speed Profile (Silk Board: Baseline vs ML Predicted km/h)
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={report.corridorEtaProfile.slice(0, 24)}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#D9DEE7" />
                    <XAxis dataKey="hour" />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="baselineSpeedKmh"
                      name="Baseline 40 km/h"
                      stroke="#4B5563"
                      strokeDasharray="4 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="predictedSpeedKmh"
                      name="ML Predicted km/h"
                      stroke="#1E3A8A"
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="space-y-3">
              <h3 className="text-sm font-bold">
                Grid Depletion Penalty Sweep (Mean Response Time vs Penalty Meters)
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.penaltySweep}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#D9DEE7" />
                    <XAxis dataKey="penaltyMeters" />
                    <YAxis />
                    <Tooltip />
                    <Bar
                      dataKey="meanResponseSec"
                      name="Mean Response (s)"
                      fill="#0277BD"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* MILP Recommendations */}
          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold">
                <Sparkles className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
                MILP Proactive Fleet Repositioning Plan
              </h3>
              {USE_MOCK && (
                <Button variant="primary" onClick={() => void handleApplyRepositioning()}>
                  Simulate Move on Live Fleet
                </Button>
              )}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {report.repositioningRecommendations.slice(0, 6).map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 text-xs"
                >
                  <div>
                    <p className="font-bold">{rec.ambulanceName}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-[var(--color-text-secondary)]">
                      <span>{rec.fromZoneName}</span>
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="font-semibold text-[var(--color-primary)]">
                        {rec.toZoneName}
                      </span>
                    </p>
                  </div>
                  <StatusPill label={`-${rec.expectedResponseGainSec}s ETA`} tone="success" />
                </div>
              ))}
            </div>
          </Card>

          {/* Model Comparison Tables */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <BarChart3 className="h-4 w-4 text-[var(--color-primary)]" strokeWidth={1.75} />
                Corridor ETA Prediction Models ({report.datasetStats.testCount} Held-Out)
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--color-border)] text-[var(--color-text-secondary)]">
                    <tr>
                      <th className="py-2 pr-2">Model</th>
                      <th className="px-2 py-2">MAE (s)</th>
                      <th className="px-2 py-2">RMSE (s)</th>
                      <th className="px-2 py-2">R&sup2;</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {report.etaModelComparison.map((row) => (
                      <tr key={row.modelName} className={row.selected ? 'font-bold' : ''}>
                        <td className="py-2 pr-2">{row.modelName}</td>
                        <td className="px-2 py-2 font-mono">{row.maeSeconds}</td>
                        <td className="px-2 py-2 font-mono">{row.rmseSeconds}</td>
                        <td className="px-2 py-2 font-mono">{row.r2}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Cpu className="h-4 w-4 text-[var(--color-warning)]" strokeWidth={1.75} />
                Crash Severity Triage Classifiers
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--color-border)] text-[var(--color-text-secondary)]">
                    <tr>
                      <th className="py-2 pr-2">Model</th>
                      <th className="px-2 py-2">Macro F1</th>
                      <th className="px-2 py-2">Critical Recall</th>
                      <th className="px-2 py-2">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {report.severityModelComparison.map((row) => (
                      <tr key={row.modelName} className={row.selected ? 'font-bold' : ''}>
                        <td className="py-2 pr-2">{row.modelName}</td>
                        <td className="px-2 py-2 font-mono">{row.macroF1}</td>
                        <td className="px-2 py-2 font-mono">{row.criticalRecall}</td>
                        <td className="px-2 py-2 font-mono">{row.accuracy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}

      {activeSubTab === 'verification' && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <ShieldCheck className="h-5 w-5 text-[var(--color-primary)]" strokeWidth={1.75} />
              Responder Verification Queue ({adminResponders.length} Units)
            </h2>
            <span className="text-xs text-[var(--color-text-secondary)]">
              Verified units can broadcast GPS and claim SOS alerts.
            </span>
          </div>

          {adminResponders.length === 0 ? (
            <EmptyState
              title="No Responders Registered"
              description="New ambulance and volunteer registrations appear here for verification."
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {adminResponders.map((resp) => (
                <div
                  key={resp.userId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-input)] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{resp.name}</span>
                      <StatusPill label={resp.verificationStatus} />
                    </div>
                    <p className="mt-0.5 text-[var(--color-text-secondary)]">
                      {resp.responderType} • {resp.phone} • Cert: {resp.licenseOrCertId}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {resp.verificationStatus !== 'VERIFIED' && (
                      <Button
                        variant="primary"
                        onClick={() => void handleVerifyResponder(resp.userId, 'VERIFIED')}
                        className="min-h-9 px-3 py-1 text-xs"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Approve
                      </Button>
                    )}
                    {resp.verificationStatus !== 'SUSPENDED' && (
                      <Button
                        variant="danger"
                        onClick={() => void handleVerifyResponder(resp.userId, 'SUSPENDED')}
                        className="min-h-9 px-3 py-1 text-xs"
                      >
                        Suspend
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
