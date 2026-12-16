import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  Layers,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  type GridCoverageResponse,
  type OperationalStatus,
  type ResponderSummary,
} from '@samplewave-51bit/dispatch-core';
import { LiveMap } from '../components/LiveMap';
import optimizationReportJson from '../data/optimization-report.json';
import { simStore } from '../mocks/simStore';
import { apiClient } from '../services/api';
import { wsClient } from '../services/ws';
import type { OptimizationReport } from '../types/optimization';

const report = optimizationReportJson as OptimizationReport;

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

export function OpsDashboardView() {
  const [coverage, setCoverage] = useState<GridCoverageResponse | null>(null);
  const [responders, setResponders] = useState<ResponderSummary[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [wsAlerts, setWsAlerts] = useState<string[]>([]);
  const [showVectors, setShowVectors] = useState<boolean>(true);
  const [activeSubTab, setActiveSubTab] = useState<'readiness' | 'optimization'>('readiness');

  const fetchOpsData = useCallback(async () => {
    setError(null);
    try {
      const [cov, respList] = await Promise.all([
        apiClient.getGridCoverage(),
        apiClient.listResponders(),
      ]);
      setCoverage(cov);
      setResponders(respList.responders);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load grid coverage');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOpsData();
    wsClient.connect();
    wsClient.send({ type: 'subscribe.ops' });

    const unsub = wsClient.subscribe((event) => {
      if (event.type === 'grid.understaffed') {
        setWsAlerts((prev) => [
          `Grid ${event.gridId} (${event.riskLevel}) dropped to ${event.availableAmbulances}/${event.minRequired} AVAILABLE`,
          ...prev.slice(0, 4),
        ]);
        void fetchOpsData();
      } else if (event.type === 'incident.updated' || event.type === 'responder.location') {
        void fetchOpsData();
      }
    });

    return unsub;
  }, [fetchOpsData]);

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
    // Also bring any ON_BREAK ambulance back to AVAILABLE in understaffed grid for demo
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

  if (loading && !coverage) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-300">
        Loading H3 grid coverage &amp; optimization telemetry...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Ops Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-white">
            <Layers className="h-5 w-5 text-emerald-400" />
            Operations &amp; H3 Grid Readiness Dashboard
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Enforces minimum 2 AVAILABLE ambulances per H3 res-8 hexagon + MILP fleet rebalancing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-slate-700 bg-slate-950 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveSubTab('readiness')}
              className={`cursor-pointer rounded-md px-3 py-1.5 ${
                activeSubTab === 'readiness'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Live Grid Map
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('optimization')}
              className={`cursor-pointer rounded-md px-3 py-1.5 ${
                activeSubTab === 'optimization'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Model Optimization ({report.summary.responseTimeReductionPct}% Faster)
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchOpsData()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleResetDemoFleet()}
            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Reset Seed Fleet
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/50 bg-red-950/60 p-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      {/* Understaffed Alert Banner */}
      {coverage && coverage.totalUnderstaffedGrids > 0 ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-red-500/60 bg-red-950/40 p-4"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-red-400" />
            <div>
              <h3 className="text-sm font-bold text-red-200">
                Coverage Alert: {coverage.totalUnderstaffedGrids} Grid Zone(s) Below Minimum 2 Available Ambulances
              </h3>
              <p className="mt-0.5 text-xs text-red-200/80">
                {wsAlerts[0] ??
                  'Units in ON_BREAK, MAINTENANCE, or TRANSPORTING do not count toward readiness.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleApplyRepositioning()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-black text-slate-950 hover:bg-cyan-400"
          >
            <Sparkles className="h-4 w-4" />
            Apply MILP Rebalance
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-sm font-semibold text-emerald-300">
          <CheckCircle2 className="h-5 w-5" />
          All monitored H3 corridors meet the &ge;2 AVAILABLE ambulance readiness target.
        </div>
      )}

      {activeSubTab === 'readiness' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-200">
                Bengaluru H3 Resolution-8 Readiness Map
              </h3>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-cyan-300">
                <input
                  type="checkbox"
                  checked={showVectors}
                  onChange={(e) => setShowVectors(e.target.checked)}
                  className="h-3.5 w-3.5 accent-cyan-400"
                />
                Show MILP Repositioning Vectors
              </label>
            </div>
            <LiveMap
              zoom={11}
              grids={coverage?.grids ?? []}
              responders={responders}
              repositioningVectors={
                showVectors ? report.repositioningRecommendations : []
              }
              ariaLabel="Operations H3 grid coverage map"
              heightClassName="h-96 lg:h-[500px]"
            />
          </section>

          <section className="space-y-3 lg:col-span-5">
            <h3 className="text-sm font-bold text-slate-200">
              Zone Readiness &amp; Fleet Status Breakdown ({coverage?.grids.length ?? 0} Zones)
            </h3>
            <div className="space-y-3">
              {coverage?.grids.map((grid) => (
                <article
                  key={grid.gridId}
                  className={`rounded-xl border p-4 ${
                    grid.isUnderstaffed
                      ? 'border-red-500/60 bg-red-950/25'
                      : 'border-slate-800 bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-white">
                          {grid.name ?? grid.gridId}
                        </h4>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            grid.riskLevel === 'HIGH'
                              ? 'bg-red-500/20 text-red-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {grid.riskLevel} RISK
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                        H3: {grid.gridId}
                      </p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          grid.isUnderstaffed
                            ? 'bg-red-500 text-white'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {grid.isUnderstaffed && <AlertTriangle className="h-3 w-3" />}
                        {grid.availableAmbulances}/{grid.minAmbulances} Ready
                      </span>
                      {grid.deficit > 0 && (
                        <p className="mt-1 text-[11px] font-semibold text-red-300">
                          Deficit: -{grid.deficit} unit(s)
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {BREAKDOWN_KEYS.filter((k) => (grid.statusBreakdown[k] ?? 0) > 0).map(
                      (statusKey) => (
                        <span
                          key={statusKey}
                          className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 text-[11px] text-slate-300"
                        >
                          {statusKey}:{' '}
                          <strong className="text-white">
                            {grid.statusBreakdown[statusKey] ?? 0}
                          </strong>
                        </span>
                      ),
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>
      ) : (
        /* Model Optimization & Benchmarks Panel */
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-cyan-500/40 bg-slate-900 p-4">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Mean Response Time
              </p>
              <p className="mt-1 text-2xl font-black text-cyan-300">
                {report.summary.optimizedMeanResponseSec}s
              </p>
              <p className="mt-1 text-xs text-emerald-400">
                Down from {report.summary.baselineMeanResponseSec}s (-
                {report.summary.responseTimeReductionPct}%)
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/40 bg-slate-900 p-4">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Golden Hour (&le;8 min) SLA
              </p>
              <p className="mt-1 text-2xl font-black text-emerald-300">
                {report.summary.optimizedGoldenHourSlaPct}%
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Baseline: {report.summary.baselineGoldenHourSlaPct}%
              </p>
            </div>
            <div className="rounded-2xl border border-amber-500/40 bg-slate-900 p-4">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Understaffed Grid-Minutes
              </p>
              <p className="mt-1 text-2xl font-black text-amber-300">
                {report.summary.optimizedUnderstaffedGridMinutes}
              </p>
              <p className="mt-1 text-xs text-emerald-400">
                Down from {report.summary.baselineUnderstaffedGridMinutes} (-
                {report.summary.understaffedReductionPct}%)
              </p>
            </div>
            <div className="rounded-2xl border border-slate-700 bg-slate-900 p-4">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Optimal Depletion Penalty
              </p>
              <p className="mt-1 text-2xl font-black text-white">
                {report.summary.recommendedDepletionPenaltyMeters}m
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Tuned vs static 800m baseline
              </p>
            </div>
          </div>

          {/* MILP Repositioning Recommendations */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold text-white">
                <Sparkles className="h-4 w-4 text-cyan-400" />
                MILP Proactive Fleet Repositioning Plan
              </h3>
              <button
                type="button"
                onClick={() => void handleApplyRepositioning()}
                className="cursor-pointer rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
              >
                Simulate Move on Live Fleet
              </button>
            </div>
            {report.repositioningRecommendations.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">
                Run the Python optimization benchmark to populate MILP unit move vectors.
              </p>
            ) : (
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                {report.repositioningRecommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs"
                  >
                    <div>
                      <p className="font-bold text-white">{rec.ambulanceName}</p>
                      <p className="mt-1 flex items-center gap-1.5 text-slate-300">
                        <span>{rec.fromZoneName}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-cyan-400" />
                        <span className="font-semibold text-cyan-300">
                          {rec.toZoneName}
                        </span>
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-bold text-emerald-300">
                        -{rec.expectedResponseGainSec}s ETA
                      </span>
                      <p className="mt-1 text-slate-400">
                        Deficit {rec.deficitBefore} &rarr; {rec.deficitAfter}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Model Comparison Tables */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <BarChart3 className="h-4 w-4 text-sky-400" />
                Corridor ETA Prediction Models ({report.datasetStats.testCount} Held-Out Incidents)
              </h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-2">Model</th>
                      <th className="py-2 px-2">MAE (s)</th>
                      <th className="py-2 px-2">RMSE (s)</th>
                      <th className="py-2 px-2">R&sup2;</th>
                      <th className="py-2 pl-2">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {report.etaModelComparison.map((row) => (
                      <tr
                        key={row.modelName}
                        className={row.selected ? 'bg-sky-500/10 font-semibold text-white' : 'text-slate-300'}
                      >
                        <td className="py-2.5 pr-2">
                          {row.modelName}
                          {row.selected && (
                            <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                              ACTIVE
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 font-mono">{row.maeSeconds}</td>
                        <td className="py-2.5 px-2 font-mono">{row.rmseSeconds}</td>
                        <td className="py-2.5 px-2 font-mono">{row.r2}</td>
                        <td className="py-2.5 pl-2 font-mono">{row.inferenceLatencyMs}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <Cpu className="h-4 w-4 text-amber-400" />
                Crash Severity Triage Classifiers ({report.datasetStats.missingOptionalRatePct}% Missing Chips)
              </h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-2">Model</th>
                      <th className="py-2 px-2">Macro F1</th>
                      <th className="py-2 px-2">Critical Recall</th>
                      <th className="py-2 px-2">Accuracy</th>
                      <th className="py-2 pl-2">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {report.severityModelComparison.map((row) => (
                      <tr
                        key={row.modelName}
                        className={row.selected ? 'bg-amber-500/10 font-semibold text-white' : 'text-slate-300'}
                      >
                        <td className="py-2.5 pr-2">
                          {row.modelName}
                          {row.selected && (
                            <span className="ml-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                              ACTIVE
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 font-mono">{row.macroF1}</td>
                        <td className="py-2.5 px-2 font-mono">{row.criticalRecall}</td>
                        <td className="py-2.5 px-2 font-mono">{row.accuracy}</td>
                        <td className="py-2.5 pl-2 font-mono">{row.inferenceLatencyMs}ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {report.gridDemandForecast.length > 0 && (
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <Layers className="h-4 w-4 text-emerald-400" />
                Dynamic H3 Zone Crash Demand Forecast &amp; Recommended Minimum Fleet
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {report.gridDemandForecast.slice(0, 8).map((zone) => (
                  <div
                    key={zone.gridId}
                    className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs"
                  >
                    <p className="truncate font-bold text-white">{zone.name}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                      {zone.gridId}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-slate-300">
                      <span>Peak crashes/hr:</span>
                      <strong className="text-amber-300">
                        {zone.predictedHourlyCrashes}
                      </strong>
                    </div>
                    <div className="mt-1 flex items-center justify-between text-slate-300">
                      <span>Recommended min:</span>
                      <strong className="text-emerald-300">
                        {zone.recommendedMinAmbulances} units
                      </strong>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
