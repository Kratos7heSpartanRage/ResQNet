"""End-to-end CLI entrypoint for ResQNet Model Optimization & Benchmarking."""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .dataset_generator import (
    compute_dataset_stats,
    generate_crash_dataset,
    split_chronological,
)
from .eta_model import build_corridor_eta_profile, train_and_evaluate_eta_models
from .fleet_optimizer import optimize_and_benchmark_fleet
from .severity_triage import train_and_evaluate_severity_models

DEFAULT_OUTPUT_PATH = (
    Path(__file__).resolve().parent.parent / "outputs" / "optimization_report.json"
)


def run_full_benchmark(
    num_incidents: int = 3600,
    days: int = 30,
    seed: int = 42,
    output_path: Path = DEFAULT_OUTPUT_PATH,
) -> dict[str, Any]:
    """Execute data generation, ETA & severity ML training, MILP fleet simulation, and write JSON report."""
    records = generate_crash_dataset(num_incidents=num_incidents, days=days, seed=seed)
    splits = split_chronological(records, train_frac=0.70, val_frac=0.15)
    dataset_stats = compute_dataset_stats(splits)

    eta_suite = train_and_evaluate_eta_models(
        train_records=splits.train,
        val_records=splits.val,
        test_records=splits.test,
        seed=seed,
    )
    severity_suite = train_and_evaluate_severity_models(
        train_records=splits.train,
        val_records=splits.val,
        test_records=splits.test,
        seed=seed,
    )
    corridor_eta_profile = build_corridor_eta_profile(eta_suite)

    # Demand forecasting & fleet optimization strictly use historical train + val records
    fleet_results = optimize_and_benchmark_fleet(
        historical_records=splits.train + splits.val,
        eta_suite=eta_suite,
        seed=seed,
    )

    report: dict[str, Any] = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "datasetStats": dataset_stats,
        "summary": fleet_results["summary"],
        "etaModelComparison": eta_suite.model_comparisons,
        "severityModelComparison": severity_suite.model_comparisons,
        "corridorEtaProfile": corridor_eta_profile,
        "repositioningRecommendations": fleet_results["repositioningRecommendations"],
        "gridDemandForecast": fleet_results["gridDemandForecast"],
        "penaltySweep": fleet_results["penaltySweep"],
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run ResQNet ML & MILP Fleet Optimization Benchmark."
    )
    parser.add_argument("--incidents", type=int, default=3600)
    parser.add_argument("--days", type=int, default=30)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH)
    args = parser.parse_args()

    report = run_full_benchmark(
        num_incidents=args.incidents,
        days=args.days,
        seed=args.seed,
        output_path=args.output,
    )

    s = report["summary"]
    print(f"Report written to: {args.output}")
    print(
        f"Dataset: {report['datasetStats']['totalIncidents']} incidents "
        f"(train={report['datasetStats']['trainCount']}, "
        f"val={report['datasetStats']['valCount']}, "
        f"test={report['datasetStats']['testCount']})"
    )
    print(
        f"Mean Response: {s['baselineMeanResponseSec']}s -> {s['optimizedMeanResponseSec']}s "
        f"(-{s['responseTimeReductionPct']}%)"
    )
    print(
        f"P95 Response: {s['baselineP95ResponseSec']}s -> {s['optimizedP95ResponseSec']}s | "
        f"Golden Hour SLA: {s['baselineGoldenHourSlaPct']}% -> {s['optimizedGoldenHourSlaPct']}%"
    )
    print(
        f"Understaffed Grid-Minutes: {s['baselineUnderstaffedGridMinutes']} -> "
        f"{s['optimizedUnderstaffedGridMinutes']} (-{s['understaffedReductionPct']}%) | "
        f"Recommended Penalty: {s['recommendedDepletionPenaltyMeters']}m"
    )


if __name__ == "__main__":
    main()
