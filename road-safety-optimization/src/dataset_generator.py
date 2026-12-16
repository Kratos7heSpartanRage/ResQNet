"""Reproducible synthetic Bengaluru + Pan-India road-crash & responder telemetry dataset generator."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import numpy as np

from .geo_constants import (
    ALL_CORRIDORS,
    ASSUMED_SPEED_METERS_PER_SEC,
    DEFAULT_H3_RESOLUTION,
    CorridorSeed,
    get_grid_id,
    haversine_distance_meters,
)

SEVERITY_CLASSES: tuple[str, ...] = ("CRITICAL", "HIGH", "MEDIUM", "LOW")
WEATHER_CONDITIONS: tuple[str, ...] = ("CLEAR", "RAIN", "HEAVY_MONSOON", "FOG")


@dataclass(frozen=True)
class ChronologicalSplits:
    """Strict chronological train/val/test split with zero temporal leakage."""

    train: list[dict[str, Any]]
    val: list[dict[str, Any]]
    test: list[dict[str, Any]]
    all_records: list[dict[str, Any]]


def hourly_congestion_multiplier(hour: int, is_weekend: bool) -> float:
    """Return Bengaluru/metro hourly traffic delay factor (>= 1.0 means slower)."""
    if is_weekend:
        # Weekend peaks shift slightly later (midday shopping + evening)
        if 11 <= hour <= 14:
            return 1.38
        if 17 <= hour <= 21:
            return 1.62
        if 0 <= hour <= 5:
            return 0.85
        return 1.15

    # Weekday rush peaks: 8-11 AM and 5-9 PM
    if hour in (9, 18, 19):
        return 2.05
    if hour in (8, 10, 17, 20):
        return 1.80
    if hour in (11, 16, 21):
        return 1.45
    if 12 <= hour <= 15:
        return 1.32
    if 0 <= hour <= 5:
        return 0.80  # Free-flowing late-night corridors
    return 1.12


def hourly_crash_arrival_weight(hour: int, is_weekend: bool) -> float:
    """Relative crash arrival intensity by hour aligned with MoRTH urban + highway patterns."""
    # High volume during rush hours + elevated fatal crash rate late night / early morning
    base = 1.0
    if 8 <= hour <= 11:
        base = 1.45
    elif 17 <= hour <= 21:
        base = 1.75
    elif 22 <= hour <= 23 or 0 <= hour <= 2:
        base = 1.15
    elif 3 <= hour <= 5:
        base = 0.55
    else:
        base = 1.05
    if is_weekend and (hour >= 20 or hour <= 2):
        base *= 1.18
    return base


def _sample_weather(hour: int, rng: np.random.Generator) -> str:
    """Sample realistic Bengaluru/Indian monsoon & winter fog conditions."""
    if 4 <= hour <= 7:
        probs = [0.64, 0.14, 0.07, 0.15]  # Early morning fog more likely
    elif 15 <= hour <= 21:
        probs = [0.58, 0.24, 0.17, 0.01]  # Afternoon/evening monsoon showers
    else:
        probs = [0.74, 0.16, 0.08, 0.02]
    return str(rng.choice(WEATHER_CONDITIONS, p=probs))


def _weather_speed_factor(weather: str) -> float:
    return {
        "CLEAR": 1.00,
        "RAIN": 0.82,
        "HEAVY_MONSOON": 0.64,
        "FOG": 0.72,
    }[weather]


def _weather_severity_boost(weather: str) -> float:
    return {
        "CLEAR": 0.0,
        "RAIN": 0.28,
        "HEAVY_MONSOON": 0.65,
        "FOG": 0.55,
    }[weather]


def _pick_corridor(rng: np.random.Generator) -> CorridorSeed:
    weights = np.array([c.base_crash_weight for c in ALL_CORRIDORS], dtype=float)
    probs = weights / weights.sum()
    idx = int(rng.choice(len(ALL_CORRIDORS), p=probs))
    return ALL_CORRIDORS[idx]


def generate_crash_dataset(
    num_incidents: int = 3600,
    days: int = 30,
    seed: int = 42,
) -> list[dict[str, Any]]:
    """Generate a reproducible chronological dataset of road-crash & responder telemetry records.

    Includes:
    - Exact Bengaluru H3 res-8 hotspot coordinates + Pan-India corridors
    - Realistic hourly traffic congestion, road circuity, and monsoon/fog effects on travel time
    - MoRTH Theme 3 severity dynamics (night/highway high-speed severity vs urban congestion)
    - Realistic missingness in optional Phase-1 SOS bystander chips (None when omitted)
    """
    if num_incidents < 100:
        raise ValueError("num_incidents must be >= 100")

    rng = np.random.default_rng(seed)
    start_ts = datetime(2026, 11, 1, 0, 0, 0, tzinfo=timezone.utc)
    total_seconds = days * 86_400

    # Sample timestamps weighted by hourly crash intensity
    candidate_offsets = np.sort(rng.uniform(0, total_seconds, size=num_incidents * 2))
    accepted_offsets: list[float] = []
    for offset in candidate_offsets:
        ts = start_ts + timedelta(seconds=float(offset))
        is_wknd = ts.weekday() >= 5
        accept_prob = min(1.0, hourly_crash_arrival_weight(ts.hour, is_wknd) / 2.1)
        if rng.random() < accept_prob:
            accepted_offsets.append(float(offset))
            if len(accepted_offsets) == num_incidents:
                break

    # Top up deterministically if needed
    while len(accepted_offsets) < num_incidents:
        accepted_offsets.append(float(rng.uniform(0, total_seconds)))
    accepted_offsets.sort()

    records: list[dict[str, Any]] = []
    for idx, offset in enumerate(accepted_offsets):
        ts = start_ts + timedelta(seconds=offset)
        hour = ts.hour
        day_of_week = ts.weekday()
        is_weekend = day_of_week >= 5
        is_night = hour >= 22 or hour <= 5
        is_peak_hour = (8 <= hour <= 11) or (17 <= hour <= 21)

        corridor = _pick_corridor(rng)
        # Jitter incident inside ~450m radius of corridor center (roughly 1 H3 res-8 neighborhood)
        inc_lat = float(corridor.latitude + rng.normal(0.0, 0.0028))
        inc_lng = float(corridor.longitude + rng.normal(0.0, 0.0028))
        inc_grid_id = get_grid_id(inc_lat, inc_lng, DEFAULT_H3_RESOLUTION)

        # Responder position 450m to ~7.5km away
        resp_angle = float(rng.uniform(0, 2.0 * np.pi))
        resp_radius_deg = float(rng.uniform(0.004, 0.068))
        resp_lat = float(inc_lat + resp_radius_deg * np.cos(resp_angle))
        resp_lng = float(inc_lng + resp_radius_deg * np.sin(resp_angle))
        resp_grid_id = get_grid_id(resp_lat, resp_lng, DEFAULT_H3_RESOLUTION)

        distance_meters = float(
            round(haversine_distance_meters(inc_lat, inc_lng, resp_lat, resp_lng), 1)
        )
        distance_meters = max(180.0, distance_meters)

        weather = _sample_weather(hour, rng)
        congestion_mult = hourly_congestion_multiplier(hour, is_weekend)
        # Corridor-specific sensitivity amplifies rush-hour slowdown
        traffic_factor = float(
            max(
                0.72,
                1.0
                + (congestion_mult - 1.0) * corridor.congestion_sensitivity
                + rng.normal(0.0, 0.06),
            )
        )
        weather_speed_mult = _weather_speed_factor(weather)
        # Road circuity: actual road path is ~1.22x to 1.42x longer than Haversine straight-line
        circuity_factor = float(
            np.clip(1.26 + (0.07 if not corridor.is_highway else 0.02) + rng.normal(0.0, 0.04), 1.12, 1.55)
        )
        # Effective straight-line-equivalent speed (m/s)
        free_flow_road_mps = 17.2 if corridor.is_highway else 13.8
        effective_speed_mps = float(
            np.clip(
                (free_flow_road_mps * weather_speed_mult) / (traffic_factor * circuity_factor),
                3.2,
                21.0,
            )
        )
        dispatch_prep_sec = float(np.clip(rng.normal(28.0, 7.0), 12.0, 60.0))
        noise_sec = float(rng.normal(0.0, 22.0 + 0.04 * (distance_meters / effective_speed_mps)))
        actual_eta_sec = float(
            max(35.0, round(dispatch_prep_sec + (distance_meters / effective_speed_mps) + noise_sec, 1))
        )
        baseline_eta_sec = float(max(1.0, round(distance_meters / ASSUMED_SPEED_METERS_PER_SEC, 1)))

        # Latent crash physics (MoRTH Theme 3: night + highway speeds drive severe trauma)
        risk_score = 0.0
        if corridor.risk_level == "HIGH":
            risk_score += 0.65
        elif corridor.risk_level == "MEDIUM":
            risk_score += 0.30
        if corridor.is_highway:
            risk_score += 0.45
        if is_night:
            risk_score += 0.72  # Late-night high-speed collisions
        elif is_peak_hour:
            risk_score -= 0.18  # Gridlock lowers impact velocity slightly
        risk_score += _weather_severity_boost(weather)
        risk_score += float(rng.normal(0.0, 0.75))

        # True physical outcomes before bystander missingness
        true_vehicles = int(np.clip(1 + rng.poisson(0.95 + max(0.0, risk_score * 0.45)), 1, 8))
        true_injured = int(
            np.clip(
                rng.poisson(0.8 + max(0.0, risk_score * 1.15) + 0.25 * (true_vehicles - 1)),
                0,
                16,
            )
        )
        p_trapped = float(1.0 / (1.0 + np.exp(-(risk_score - 2.05))))
        p_unconscious = float(1.0 / (1.0 + np.exp(-(risk_score - 1.85))))
        p_fire = float(1.0 / (1.0 + np.exp(-(risk_score - 2.85))))
        p_blocked = float(1.0 / (1.0 + np.exp(-(0.4 * true_vehicles + 0.35 * risk_score - 0.8))))

        true_trapped = bool(rng.random() < p_trapped)
        true_unconscious = bool(rng.random() < p_unconscious)
        true_fire = bool(rng.random() < p_fire)
        true_blocked = bool(rng.random() < p_blocked)

        # Ground-truth clinical severity aligned with MoRTH triage dynamics (~15-20% CRITICAL)
        trauma_index = (
            1.35 * int(true_unconscious)
            + 1.30 * int(true_trapped)
            + 1.50 * int(true_fire)
            + 0.42 * true_injured
            + 0.22 * max(0, true_vehicles - 1)
            + (0.55 if is_night and corridor.is_highway else 0.0)
            + (0.30 if weather in ("HEAVY_MONSOON", "FOG") else 0.0)
            + float(rng.normal(0.0, 0.35))
        )
        if (
            trauma_index >= 4.10
            or (true_fire and true_trapped)
            or (true_unconscious and true_injured >= 4)
        ):
            severity = "CRITICAL"
        elif trauma_index >= 2.25 or true_unconscious or true_trapped or true_fire:
            severity = "HIGH"
        elif trauma_index >= 1.05 or true_injured >= 1 or true_blocked:
            severity = "MEDIUM"
        else:
            severity = "LOW"

        # Realistic Phase-1 SOS missingness in optional bystander quick-select chips.
        # In high-stress / nighttime crashes, bystanders frequently omit details and hit SOS immediately.
        full_skip_prob = 0.16 + (0.08 if severity == "CRITICAL" else 0.0) + (0.04 if is_night else 0.0)
        if rng.random() < full_skip_prob:
            vehicle_count = None
            injured_count = None
            victims_trapped = None
            victims_unconscious = None
            fire_or_fuel_leak = None
            road_blocked = None
        else:
            vehicle_count = None if rng.random() < 0.14 else true_vehicles
            injured_count = None if rng.random() < 0.18 else true_injured
            victims_trapped = None if rng.random() < 0.16 else true_trapped
            victims_unconscious = None if rng.random() < 0.16 else true_unconscious
            fire_or_fuel_leak = None if rng.random() < 0.18 else true_fire
            road_blocked = None if rng.random() < 0.15 else true_blocked

        records.append(
            {
                "incidentId": f"INC-{idx + 1:05d}",
                "reportedAt": ts.isoformat(),
                "timestampEpoch": ts.timestamp(),
                "city": corridor.city,
                "corridorName": corridor.name,
                "corridorRisk": corridor.risk_level,
                "isHighway": corridor.is_highway,
                "latitude": round(inc_lat, 6),
                "longitude": round(inc_lng, 6),
                "gridId": inc_grid_id,
                "responderGridId": resp_grid_id,
                "hour": hour,
                "dayOfWeek": day_of_week,
                "isWeekend": is_weekend,
                "isNight": is_night,
                "isPeakHour": is_peak_hour,
                "weather": weather,
                "distanceMeters": distance_meters,
                "trafficFactor": round(traffic_factor, 3),
                "actualSpeedMps": round(effective_speed_mps, 3),
                "actualEtaSeconds": actual_eta_sec,
                "baselineEtaSeconds": baseline_eta_sec,
                # Optional bystander quick-select chips (explicitly nullable / missing)
                "vehicleCount": vehicle_count,
                "injuredCountEstimate": injured_count,
                "victimsTrapped": victims_trapped,
                "victimsUnconscious": victims_unconscious,
                "fireOrFuelLeak": fire_or_fuel_leak,
                "roadBlocked": road_blocked,
                "severity": severity,
            }
        )

    return records


def split_chronological(
    records: list[dict[str, Any]],
    train_frac: float = 0.70,
    val_frac: float = 0.15,
) -> ChronologicalSplits:
    """Split sorted incident records chronologically into train / validation / test sets."""
    sorted_records = sorted(records, key=lambda r: r["timestampEpoch"])
    n = len(sorted_records)
    train_end = int(n * train_frac)
    val_end = int(n * (train_frac + val_frac))
    return ChronologicalSplits(
        train=sorted_records[:train_end],
        val=sorted_records[train_end:val_end],
        test=sorted_records[val_end:],
        all_records=sorted_records,
    )


def compute_dataset_stats(splits: ChronologicalSplits) -> dict[str, Any]:
    """Compute summary statistics including missing optional chip rate and critical crash share."""
    optional_keys = (
        "vehicleCount",
        "injuredCountEstimate",
        "victimsTrapped",
        "victimsUnconscious",
        "fireOrFuelLeak",
        "roadBlocked",
    )
    total = len(splits.all_records)
    missing_any = sum(
        1 for rec in splits.all_records if any(rec[k] is None for k in optional_keys)
    )
    critical_count = sum(1 for rec in splits.all_records if rec["severity"] == "CRITICAL")

    return {
        "totalIncidents": total,
        "trainCount": len(splits.train),
        "valCount": len(splits.val),
        "testCount": len(splits.test),
        "missingOptionalRatePct": round(100.0 * missing_any / max(1, total), 2),
        "criticalCrashSharePct": round(100.0 * critical_count / max(1, total), 2),
    }
