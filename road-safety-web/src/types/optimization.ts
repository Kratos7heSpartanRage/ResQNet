export interface EtaModelMetrics {
  modelName: string;
  maeSeconds: number;
  rmseSeconds: number;
  r2: number;
  inferenceLatencyMs: number;
  selected: boolean;
}

export interface SeverityModelMetrics {
  modelName: string;
  macroF1: number;
  criticalRecall: number;
  accuracy: number;
  inferenceLatencyMs: number;
  selected: boolean;
}

export interface CorridorEtaProfilePoint {
  hour: number;
  corridorName: string;
  baselineSpeedKmh: number;
  predictedSpeedKmh: number;
  trafficFactor: number;
}

export interface RepositioningRecommendation {
  id: string;
  ambulanceName: string;
  fromGridId: string;
  fromZoneName: string;
  toGridId: string;
  toZoneName: string;
  fromCoords: [number, number];
  toCoords: [number, number];
  deficitBefore: number;
  deficitAfter: number;
  expectedResponseGainSec: number;
  priorityScore: number;
}

export interface GridDemandForecast {
  gridId: string;
  name: string;
  riskLevel: 'HIGH' | 'MEDIUM' | 'NORMAL';
  predictedHourlyCrashes: number;
  currentAvailable: number;
  recommendedMinAmbulances: number;
  isUnderstaffedAfterOptimization: boolean;
}

export interface PenaltySweepPoint {
  penaltyMeters: number;
  meanResponseSec: number;
  understaffedGridMinutes: number;
  goldenHourSlaPct: number;
}

export interface OptimizationReport {
  generatedAt: string;
  datasetStats: {
    totalIncidents: number;
    trainCount: number;
    valCount: number;
    testCount: number;
    missingOptionalRatePct: number;
    criticalCrashSharePct: number;
  };
  summary: {
    baselineMeanResponseSec: number;
    optimizedMeanResponseSec: number;
    responseTimeReductionPct: number;
    baselineP95ResponseSec: number;
    optimizedP95ResponseSec: number;
    baselineGoldenHourSlaPct: number;
    optimizedGoldenHourSlaPct: number;
    baselineUnderstaffedGridMinutes: number;
    optimizedUnderstaffedGridMinutes: number;
    understaffedReductionPct: number;
    recommendedDepletionPenaltyMeters: number;
  };
  etaModelComparison: EtaModelMetrics[];
  severityModelComparison: SeverityModelMetrics[];
  corridorEtaProfile: CorridorEtaProfilePoint[];
  repositioningRecommendations: RepositioningRecommendation[];
  gridDemandForecast: GridDemandForecast[];
  penaltySweep: PenaltySweepPoint[];
}
