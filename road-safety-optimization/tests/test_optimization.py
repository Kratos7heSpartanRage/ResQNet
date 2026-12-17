"""Pytest suite verifying data generation, zero leakage, ML benchmarks, MILP feasibility, and JSON schema."""

from __future__ import annotations

import json
from pathlib import Path

import h3

from src.dataset_generator import (
    compute_dataset_stats,
    generate_crash_dataset,
    split_chronological,
)
from src.eta_model import train_and_evaluate_eta_models
from src.fleet_optimizer import (
    _create_initial_fleet,
    solve_milp_repositioning,
)
from src.geo_constants import (
    BENGALURU_CORE_HOTSPOTS,
    DEFAULT_H3_RESOLUTION,
    DEFAULT_MIN_AMBULANCES_PER_GRID,
    get_bengaluru_seed_zones,
    get_grid_id,
)
from src.run_benchmark import run_full_benchmark
from src.severity_triage import train_and_evaluate_severity_models


def test_h3_constants_and_bengaluru_seed_alignment() -> None:
    zones = get_bengaluru_seed_zones(DEFAULT_H3_RESOLUTION, include_secondary=False)
    assert len(zones) == 5
    expected_names = {spot.name for spot in BENGALURU_CORE_HOTSPOTS}
    assert {z["name"] for z in zones} == expected_names
    for z in zones:
        assert h3.is_valid_cell(z["gridId"])
        assert h3.get_resolution(z["gridId"]) == DEFAULT_H3_RESOLUTION
        assert z["minAmbulances"] == DEFAULT_MIN_AMBULANCES_PER_GRID

    silk_board_id = get_grid_id(12.9176, 77.6238, DEFAULT_H3_RESOLUTION)
    assert silk_board_id == zones[0]["gridId"]


def test_dataset_generation_chronology_and_missingness() -> None:
    records = generate_crash_dataset(num_incidents=3200, days=30, seed=42)
    assert len(records) == 3200

    splits = split_chronological(records, train_frac=0.70, val_frac=0.15)
    stats = compute_dataset_stats(splits)

    assert stats["totalIncidents"] == 3200
    assert stats["trainCount"] == 2240
    assert stats["valCount"] == 480
    assert stats["testCount"] == 480

    # Strict chronological ordering with zero temporal overlap (no leakage)
    max_train_ts = max(r["timestampEpoch"] for r in splits.train)
    min_val_ts = min(r["timestampEpoch"] for r in splits.val)
    max_val_ts = max(r["timestampEpoch"] for r in splits.val)
    min_test_ts = min(r["timestampEpoch"] for r in splits.test)
    assert max_train_ts <= min_val_ts
    assert max_val_ts <= min_test_ts

    # Realistic missingness in optional bystander chips & realistic CRITICAL share
    assert 10.0 <= stats["missingOptionalRatePct"] <= 80.0
    assert 5.0 <= stats["criticalCrashSharePct"] <= 35.0


def test_eta_models_beat_constant_baseline_without_leakage() -> None:
    records = generate_crash_dataset(num_incidents=3000, days=30, seed=42)
    splits = split_chronological(records)
    suite = train_and_evaluate_eta_models(splits.train, splits.val, splits.test, seed=42)

    assert len(suite.model_comparisons) == 3
    selected = [m for m in suite.model_comparisons if m["selected"]]
    assert len(selected) == 1

    baseline = suite.model_comparisons[0]
    best_ml = selected[0]
    assert best_ml["modelName"] != baseline["modelName"]
    assert best_ml["maeSeconds"] < baseline["maeSeconds"]
    assert best_ml["rmseSeconds"] < baseline["rmseSeconds"]
    assert best_ml["r2"] > baseline["r2"]
    assert best_ml["inferenceLatencyMs"] < 50.0


def test_severity_triage_handles_missingness_and_beats_baseline() -> None:
    records = generate_crash_dataset(num_incidents=3000, days=30, seed=42)
    splits = split_chronological(records)
    suite = train_and_evaluate_severity_models(splits.train, splits.val, splits.test, seed=42)

    assert len(suite.model_comparisons) == 3
    selected = [m for m in suite.model_comparisons if m["selected"]]
    assert len(selected) == 1

    baseline = suite.model_comparisons[0]
    best_ml = selected[0]
    assert best_ml["macroF1"] > baseline["macroF1"]
    assert best_ml["criticalRecall"] > baseline["criticalRecall"]

    # Ensure model predicts cleanly even when all optional bystander chips are missing (None)
    sparse_incident = {
        "hour": 2,
        "isNight": True,
        "isPeakHour": False,
        "isWeekend": True,
        "isHighway": True,
        "corridorRisk": "HIGH",
        "weather": "HEAVY_MONSOON",
        "vehicleCount": None,
        "injuredCountEstimate": None,
        "victimsTrapped": None,
        "victimsUnconscious": None,
        "fireOrFuelLeak": None,
        "roadBlocked": None,
    }
    pred = suite.predict_severity(sparse_incident)
    assert pred in {"CRITICAL", "HIGH", "MEDIUM", "LOW"}


def test_milp_repositioning_feasibility_and_deficit_reduction() -> None:
    zones = get_bengaluru_seed_zones(DEFAULT_H3_RESOLUTION, include_secondary=True)
    fleet = _create_initial_fleet(zones)

    min_req = {
        z["gridId"]: (3 if z["riskLevel"] == "HIGH" else DEFAULT_MIN_AMBULANCES_PER_GRID)
        for z in zones
    }
    initial_avail = {z["gridId"]: 0 for z in zones}
    for amb in fleet:
        if amb.status == "AVAILABLE" and amb.grid_id in initial_avail:
            initial_avail[amb.grid_id] += 1
    initial_total_deficit = sum(
        max(0, min_req[gid] - initial_avail[gid]) for gid in min_req
    )
    assert initial_total_deficit > 0

    recs, post_avail = solve_milp_repositioning(fleet, zones, min_req)
    assert len(recs) > 0

    # No negative ambulance counts and no new deficit created in origin zones
    for gid, count in post_avail.items():
        assert count >= 0
        assert count >= min_req[gid]

    post_total_deficit = sum(max(0, min_req[gid] - post_avail[gid]) for gid in min_req)
    assert post_total_deficit < initial_total_deficit
    assert post_total_deficit == 0


def test_end_to_end_report_schema_and_improvement(tmp_path: Path) -> None:
    out_file = tmp_path / "optimization_report.json"
    report = run_full_benchmark(num_incidents=3000, days=30, seed=42, output_path=out_file)
    assert out_file.exists()

    parsed = json.loads(out_file.read_text(encoding="utf-8"))
    expected_top_keys = {
        "generatedAt",
        "datasetStats",
        "summary",
        "etaModelComparison",
        "severityModelComparison",
        "corridorEtaProfile",
        "repositioningRecommendations",
        "gridDemandForecast",
        "penaltySweep",
    }
    assert set(parsed.keys()) == expected_top_keys

    assert set(parsed["datasetStats"].keys()) == {
        "totalIncidents",
        "trainCount",
        "valCount",
        "testCount",
        "missingOptionalRatePct",
        "criticalCrashSharePct",
    }
    assert set(parsed["summary"].keys()) == {
        "baselineMeanResponseSec",
        "optimizedMeanResponseSec",
        "responseTimeReductionPct",
        "baselineP95ResponseSec",
        "optimizedP95ResponseSec",
        "baselineGoldenHourSlaPct",
        "optimizedGoldenHourSlaPct",
        "baselineUnderstaffedGridMinutes",
        "optimizedUnderstaffedGridMinutes",
        "understaffedReductionPct",
        "recommendedDepletionPenaltyMeters",
    }
    assert parsed["summary"]["optimizedMeanResponseSec"] < parsed["summary"]["baselineMeanResponseSec"]
    assert (
        parsed["summary"]["optimizedUnderstaffedGridMinutes"]
        < parsed["summary"]["baselineUnderstaffedGridMinutes"]
    )
    assert parsed["summary"]["optimizedGoldenHourSlaPct"] >= parsed["summary"]["baselineGoldenHourSlaPct"]

    assert len(parsed["corridorEtaProfile"]) == 120
    assert len(parsed["penaltySweep"]) == 11
    assert len(parsed["gridDemandForecast"]) == 12
    assert len(parsed["repositioningRecommendations"]) > 0

    for rec in parsed["repositioningRecommendations"]:
        assert set(rec.keys()) == {
            "id",
            "ambulanceName",
            "fromGridId",
            "fromZoneName",
            "toGridId",
            "toZoneName",
            "fromCoords",
            "toCoords",
            "deficitBefore",
            "deficitAfter",
            "expectedResponseGainSec",
            "priorityScore",
        }
        assert len(rec["fromCoords"]) == 2
        assert len(rec["toCoords"]) == 2
