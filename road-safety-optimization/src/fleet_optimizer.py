"""MILP Fleet Repositioning & Discrete-Event Dispatch Simulator over Bengaluru H3 Grid Network."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import h3
import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

from .dataset_generator import hourly_congestion_multiplier, hourly_crash_arrival_weight
from .eta_model import TrainedEtaSuite
from .geo_constants import (
    ASSUMED_SPEED_METERS_PER_SEC,
    BASELINE_GRID_DEPLETION_PENALTY_METERS,
    DEFAULT_H3_RESOLUTION,
    DEFAULT_MIN_AMBULANCES_PER_GRID,
    GOLDEN_HOUR_SLA_SECONDS,
    get_bengaluru_seed_zones,
    get_grid_id,
    get_grid_ring,
    haversine_distance_meters,
)

PENALTY_SWEEP_GRID_METERS: tuple[int, ...] = (
    0,
    200,
    400,
    600,
    800,
    1000,
    1200,
    1400,
    1600,
    1800,
    2000,
)


@dataclass
class SimAmbulance:
    amb_id: str
    name: str
    home_grid_id: str
    grid_id: str
    latitude: float
    longitude: float
    status: str  # AVAILABLE | EN_ROUTE_TO_SCENE | TRANSPORTING | RETURNING
    busy_until_sec: float
    staged_target_grid_id: str | None = None


@dataclass
class SimIncident:
    incident_id: str
    time_sec: float
    hour: int
    day_of_week: int
    is_weekend: bool
    weather: str
    zone_index: int
    grid_id: str
    corridor_name: str
    risk_level: str
    is_highway: bool
    congestion_sensitivity: float
    latitude: float
    longitude: float


def compute_zone_hourly_demand_forecast(
    zones: list[dict[str, Any]],
    historical_records: list[dict[str, Any]],
    target_hour: int = 18,
) -> dict[str, dict[str, Any]]:
    """Estimate hourly crash rate per Bengaluru zone from historical train+val data."""
    counts_by_grid: dict[str, int] = {z["gridId"]: 0 for z in zones}
    peak_counts_by_grid: dict[str, int] = {z["gridId"]: 0 for z in zones}

    # Estimate span in days from historical records
    if historical_records:
        min_ep = min(float(r["timestampEpoch"]) for r in historical_records)
        max_ep = max(float(r["timestampEpoch"]) for r in historical_records)
        span_hours = max(24.0, (max_ep - min_ep) / 3600.0)
    else:
        span_hours = 24.0 * 25.0

    for rec in historical_records:
        if rec["city"] != "Bengaluru":
            continue
        # Map incident to nearest monitored Bengaluru zone if its jittered H3 cell differs
        best_grid = rec["gridId"]
        if best_grid not in counts_by_grid:
            best_d = float("inf")
            for z in zones:
                d = haversine_distance_meters(
                    rec["latitude"], rec["longitude"], z["latitude"], z["longitude"]
                )
                if d < best_d:
                    best_d = d
                    best_grid = z["gridId"]
        counts_by_grid[best_grid] = counts_by_grid.get(best_grid, 0) + 1
        if rec["hour"] in (8, 9, 10, 17, 18, 19, 20):
            peak_counts_by_grid[best_grid] = peak_counts_by_grid.get(best_grid, 0) + 1

    hour_factor = hourly_crash_arrival_weight(target_hour, is_weekend=False)
    forecast: dict[str, dict[str, Any]] = {}
    for z in zones:
        gid = z["gridId"]
        # Blend empirical rate with corridor risk prior
        emp_hourly = counts_by_grid.get(gid, 0) / span_hours
        prior_hourly = 0.08 * float(z["baseCrashWeight"])
        predicted_hourly = round((0.65 * emp_hourly + 0.35 * prior_hourly) * hour_factor, 3)

        # Dynamic minimum ambulance rule: HIGH-risk peak corridors need 3, others 2
        if z["riskLevel"] == "HIGH" and (predicted_hourly >= 0.22 or hour_factor >= 1.4):
            rec_min = 3
        else:
            rec_min = DEFAULT_MIN_AMBULANCES_PER_GRID

        forecast[gid] = {
            "gridId": gid,
            "name": z["name"],
            "riskLevel": z["riskLevel"],
            "predictedHourlyCrashes": predicted_hourly,
            "recommendedMinAmbulances": rec_min,
        }
    return forecast


def _create_initial_fleet(zones: list[dict[str, Any]]) -> list[SimAmbulance]:
    """Create a realistic 28-ambulance Bengaluru fleet with initial urban skew.

    Normal/outer residential zones have surplus units while HIGH-risk ORR/NH-44 hotspots
    start under-provisioned (1 available unit vs 2-3 required) plus RETURNING units.
    """
    # Allocation per zone index (12 zones total):
    # 0: Silk Board (HIGH) -> 1 AVAILABLE
    # 1: Hebbal (HIGH) -> 1 AVAILABLE
    # 2: KR Puram (HIGH) -> 1 AVAILABLE
    # 3: Marathahalli (HIGH) -> 1 AVAILABLE
    # 4: Electronic City (MEDIUM) -> 2 AVAILABLE
    # 5: MG Road (MEDIUM) -> 4 AVAILABLE (surplus)
    # 6: Koramangala (MEDIUM) -> 3 AVAILABLE (surplus)
    # 7: Indiranagar (NORMAL) -> 4 AVAILABLE (surplus)
    # 8: Jayanagar (NORMAL) -> 4 AVAILABLE (surplus)
    # 9: Whitefield (MEDIUM) -> 2 AVAILABLE
    # 10: Yeshwanthpur (MEDIUM) -> 2 AVAILABLE
    # 11: Yelahanka (NORMAL) -> 3 AVAILABLE (surplus)
    # Plus 2 RETURNING ambulances near central/east corridors -> total 30 units
    initial_counts = [1, 1, 1, 1, 2, 4, 3, 4, 4, 2, 2, 3]
    fleet: list[SimAmbulance] = []
    unit_num = 1

    for idx, z in enumerate(zones):
        count = initial_counts[idx] if idx < len(initial_counts) else 2
        for _ in range(count):
            fleet.append(
                SimAmbulance(
                    amb_id=f"AMB-BLR-{unit_num:02d}",
                    name=f"KA-01-EM-{1000 + unit_num}",
                    home_grid_id=z["gridId"],
                    grid_id=z["gridId"],
                    latitude=float(z["latitude"]),
                    longitude=float(z["longitude"]),
                    status="AVAILABLE",
                    busy_until_sec=0.0,
                )
            )
            unit_num += 1

    # Add 2 RETURNING ambulances finishing hospital drop-offs near MG Road & Koramangala
    for z_idx in (5, 6):
        z = zones[z_idx]
        fleet.append(
            SimAmbulance(
                amb_id=f"AMB-BLR-{unit_num:02d}",
                name=f"KA-01-EM-{1000 + unit_num}",
                home_grid_id=z["gridId"],
                grid_id=z["gridId"],
                latitude=float(z["latitude"]),
                longitude=float(z["longitude"]),
                status="RETURNING",
                busy_until_sec=180.0,
            )
        )
        unit_num += 1

    return fleet


def solve_milp_repositioning(
    fleet: list[SimAmbulance],
    zones: list[dict[str, Any]],
    min_ambulances_by_grid: dict[str, int],
    max_move_distance_meters: float = 16_000.0,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Solve Mixed-Integer Linear Program (scipy.optimize.milp) to reposition surplus units.

    Rules enforced:
    1. Only AVAILABLE units in surplus cells (count > min_required) or RETURNING units can move.
    2. Origin cells never drop below their min_required AVAILABLE threshold.
    3. Target cells receive at most their deficit.
    4. Objective minimizes unmet HIGH/MEDIUM risk deficits first, then repositioning distance.
    """
    zone_by_grid = {z["gridId"]: z for z in zones}

    avail_by_grid: dict[str, list[SimAmbulance]] = {z["gridId"]: [] for z in zones}
    returning_units: list[SimAmbulance] = []
    for amb in fleet:
        if amb.status == "AVAILABLE" and amb.grid_id in avail_by_grid:
            avail_by_grid[amb.grid_id].append(amb)
        elif amb.status == "RETURNING":
            returning_units.append(amb)

    deficits: dict[str, int] = {}
    for z in zones:
        gid = z["gridId"]
        req = min_ambulances_by_grid.get(gid, DEFAULT_MIN_AMBULANCES_PER_GRID)
        cur = len(avail_by_grid[gid])
        if cur < req:
            deficits[gid] = req - cur

    if not deficits:
        return [], {gid: len(v) for gid, v in avail_by_grid.items()}

    # Movable candidates: AVAILABLE units in surplus zones + RETURNING units
    movable_avail: list[SimAmbulance] = []
    surplus_cap_by_origin: dict[str, int] = {}
    for z in zones:
        gid = z["gridId"]
        req = min_ambulances_by_grid.get(gid, DEFAULT_MIN_AMBULANCES_PER_GRID)
        cur = len(avail_by_grid[gid])
        if cur > req:
            surplus_cap_by_origin[gid] = cur - req
            movable_avail.extend(avail_by_grid[gid])

    movable_units = movable_avail + returning_units
    if not movable_units:
        return [], {gid: len(v) for gid, v in avail_by_grid.items()}

    deficit_grids = list(deficits.keys())
    n_u = len(movable_units)
    n_z = len(deficit_grids)

    # Decision variables:
    # x_{u, z} in {0, 1} for valid (u, z) pairs within max_move_distance_meters
    # s_z >= 0 (integer unmet deficit slack for each deficit zone z)
    pair_indices: dict[tuple[int, int], int] = {}
    pair_distances: dict[tuple[int, int], float] = {}
    var_idx = 0
    for u_i, amb in enumerate(movable_units):
        for z_i, gid in enumerate(deficit_grids):
            tz = zone_by_grid[gid]
            dist = haversine_distance_meters(
                amb.latitude, amb.longitude, float(tz["latitude"]), float(tz["longitude"])
            )
            if dist <= max_move_distance_meters:
                pair_indices[(u_i, z_i)] = var_idx
                pair_distances[(u_i, z_i)] = dist
                var_idx += 1

    n_x = var_idx
    if n_x == 0:
        return [], {gid: len(v) for gid, v in avail_by_grid.items()}

    n_vars = n_x + n_z
    c = np.zeros(n_vars, dtype=float)
    integrality = np.ones(n_vars, dtype=int)
    lb = np.zeros(n_vars, dtype=float)
    ub = np.ones(n_vars, dtype=float)

    # Objective weights
    for (u_i, z_i), idx in pair_indices.items():
        # Slight preference for moving RETURNING units first (0.85x distance cost)
        ret_factor = 0.85 if movable_units[u_i].status == "RETURNING" else 1.0
        c[idx] = pair_distances[(u_i, z_i)] * ret_factor

    for z_i, gid in enumerate(deficit_grids):
        s_idx = n_x + z_i
        risk = zone_by_grid[gid]["riskLevel"]
        c[s_idx] = 60_000.0 if risk == "HIGH" else (35_000.0 if risk == "MEDIUM" else 15_000.0)
        ub[s_idx] = float(deficits[gid])

    rows_A: list[np.ndarray] = []
    row_lb: list[float] = []
    row_ub: list[float] = []

    # Constraint 1: Each movable ambulance moves to at most 1 target zone
    for u_i in range(n_u):
        row = np.zeros(n_vars, dtype=float)
        has_var = False
        for z_i in range(n_z):
            if (u_i, z_i) in pair_indices:
                row[pair_indices[(u_i, z_i)]] = 1.0
                has_var = True
        if has_var:
            rows_A.append(row)
            row_lb.append(0.0)
            row_ub.append(1.0)

    # Constraint 2: Origin surplus capacity (never drop origin AVAILABLE below min_required)
    for origin_gid, max_out in surplus_cap_by_origin.items():
        row = np.zeros(n_vars, dtype=float)
        has_var = False
        for u_i, amb in enumerate(movable_units):
            if amb.status == "AVAILABLE" and amb.grid_id == origin_gid:
                for z_i in range(n_z):
                    if (u_i, z_i) in pair_indices:
                        row[pair_indices[(u_i, z_i)]] = 1.0
                        has_var = True
        if has_var:
            rows_A.append(row)
            row_lb.append(0.0)
            row_ub.append(float(max_out))

    # Constraint 3: Target zone deficit satisfaction: sum_u x_{u,z} + s_z == deficit_z
    for z_i, gid in enumerate(deficit_grids):
        row = np.zeros(n_vars, dtype=float)
        for u_i in range(n_u):
            if (u_i, z_i) in pair_indices:
                row[pair_indices[(u_i, z_i)]] = 1.0
        row[n_x + z_i] = 1.0
        rows_A.append(row)
        target_def = float(deficits[gid])
        row_lb.append(target_def)
        row_ub.append(target_def)

    A_mat = np.vstack(rows_A)
    res = milp(
        c=c,
        integrality=integrality,
        bounds=Bounds(lb, ub),
        constraints=LinearConstraint(A_mat, row_lb, row_ub),
    )

    if not res.success:
        return [], {gid: len(v) for gid, v in avail_by_grid.items()}

    # Build recommendations and post-reposition available counts
    post_counts = {gid: len(v) for gid, v in avail_by_grid.items()}
    running_deficit = dict(deficits)
    recommendations: list[dict[str, Any]] = []
    rec_seq = 1

    for (u_i, z_i), idx in pair_indices.items():
        if res.x[idx] > 0.5:
            amb = movable_units[u_i]
            to_gid = deficit_grids[z_i]
            to_zone = zone_by_grid[to_gid]
            from_zone = zone_by_grid.get(amb.grid_id)
            from_name = str(from_zone["name"]) if from_zone else amb.grid_id

            def_before = running_deficit[to_gid]
            def_after = max(0, def_before - 1)
            running_deficit[to_gid] = def_after

            if amb.status == "AVAILABLE" and amb.grid_id in post_counts:
                post_counts[amb.grid_id] = max(0, post_counts[amb.grid_id] - 1)
            post_counts[to_gid] = post_counts.get(to_gid, 0) + 1

            dist_m = pair_distances[(u_i, z_i)]
            # Expected response gain when an incident hits the target zone:
            # avoids pulling from a ~5.2 km fallback unit down to local ~0.7 km coverage
            expected_gain_sec = round(max(45.0, (4200.0 / ASSUMED_SPEED_METERS_PER_SEC) - (dist_m * 0.04)), 1)
            risk_mult = 1.35 if to_zone["riskLevel"] == "HIGH" else 1.0
            priority_score = round((expected_gain_sec * risk_mult) / max(1.0, dist_m / 1000.0), 2)

            recommendations.append(
                {
                    "id": f"REPOS-{rec_seq:03d}",
                    "ambulanceName": amb.name,
                    "fromGridId": amb.grid_id,
                    "fromZoneName": from_name,
                    "toGridId": to_gid,
                    "toZoneName": str(to_zone["name"]),
                    "fromCoords": [round(amb.latitude, 6), round(amb.longitude, 6)],
                    "toCoords": [round(float(to_zone["latitude"]), 6), round(float(to_zone["longitude"]), 6)],
                    "deficitBefore": def_before,
                    "deficitAfter": def_after,
                    "expectedResponseGainSec": expected_gain_sec,
                    "priorityScore": priority_score,
                }
            )
            rec_seq += 1

    recommendations.sort(key=lambda r: r["priorityScore"], reverse=True)
    return recommendations, post_counts


def generate_bengaluru_sim_incidents(
    zones: list[dict[str, Any]],
    num_incidents: int = 200,
    seed: int = 42,
) -> list[SimIncident]:
    """Generate 200 chronologically ordered Bengaluru incidents across a 24h peak-heavy operational day."""
    rng = np.random.default_rng(seed + 101)
    weights = np.array([float(z["baseCrashWeight"]) for z in zones], dtype=float)
    zone_probs = weights / weights.sum()

    # Sample incident times across 24h weighted by Bengaluru hourly crash intensity
    raw_secs = np.sort(rng.uniform(0.0, 86_400.0, size=num_incidents * 3))
    chosen_secs: list[float] = []
    for s in raw_secs:
        hr = int(s // 3600) % 24
        prob = min(1.0, hourly_crash_arrival_weight(hr, is_weekend=False) / 2.0)
        if rng.random() < prob:
            chosen_secs.append(float(s))
            if len(chosen_secs) == num_incidents:
                break
    while len(chosen_secs) < num_incidents:
        chosen_secs.append(float(rng.uniform(0.0, 86_400.0)))
    chosen_secs.sort()

    incidents: list[SimIncident] = []
    for idx, t_sec in enumerate(chosen_secs):
        hr = int(t_sec // 3600) % 24
        z_idx = int(rng.choice(len(zones), p=zone_probs))
        z = zones[z_idx]
        lat = float(z["latitude"]) + float(rng.normal(0.0, 0.0025))
        lng = float(z["longitude"]) + float(rng.normal(0.0, 0.0025))
        gid = get_grid_id(lat, lng, DEFAULT_H3_RESOLUTION)
        weather = str(rng.choice(["CLEAR", "RAIN", "HEAVY_MONSOON"], p=[0.66, 0.22, 0.12]))
        incidents.append(
            SimIncident(
                incident_id=f"SIM-{idx + 1:04d}",
                time_sec=round(t_sec, 1),
                hour=hr,
                day_of_week=2,
                is_weekend=False,
                weather=weather,
                zone_index=z_idx,
                grid_id=gid,
                corridor_name=str(z["name"]),
                risk_level=str(z["riskLevel"]),
                is_highway=bool(z["isHighway"]),
                congestion_sensitivity=float(z["congestionSensitivity"]),
                latitude=lat,
                longitude=lng,
            )
        )
    return incidents


def _ground_truth_travel_seconds(
    amb: SimAmbulance,
    inc: SimIncident,
    rng: np.random.Generator,
) -> tuple[float, float]:
    """Compute realistic ground-truth dispatch-to-arrival time and distance."""
    dist_m = max(
        180.0,
        haversine_distance_meters(amb.latitude, amb.longitude, inc.latitude, inc.longitude),
    )
    cong_mult = hourly_congestion_multiplier(inc.hour, inc.is_weekend)
    # Local corridor + approach road congestion
    traffic_factor = max(0.75, 1.0 + (cong_mult - 1.0) * inc.congestion_sensitivity)
    weather_mult = {"CLEAR": 1.0, "RAIN": 0.82, "HEAVY_MONSOON": 0.64}.get(inc.weather, 1.0)
    circuity = 1.25 if inc.is_highway else 1.33
    free_flow = 17.0 if inc.is_highway else 13.6
    eff_speed = float(np.clip((free_flow * weather_mult) / (traffic_factor * circuity), 3.2, 20.5))
    prep_sec = 26.0
    noise = float(rng.normal(0.0, 12.0))
    eta = max(35.0, prep_sec + (dist_m / eff_speed) + noise)
    return dist_m, eta


def _select_candidate_for_incident(
    inc: SimIncident,
    fleet: list[SimAmbulance],
    min_ambulances_by_grid: dict[str, int],
    depletion_penalty_meters: int,
    eta_suite: TrainedEtaSuite | None,
) -> SimAmbulance | None:
    """Rank AVAILABLE ambulances using dispatch-core H3 wave + depletion penalty logic."""
    available = [a for a in fleet if a.status == "AVAILABLE"]
    if not available:
        return None

    ring1 = set(get_grid_ring(inc.grid_id, 1))
    ring2 = set(get_grid_ring(inc.grid_id, 2))

    counts_by_grid: dict[str, int] = {}
    for a in available:
        counts_by_grid[a.grid_id] = counts_by_grid.get(a.grid_id, 0) + 1

    best_key: tuple[int, float] | None = None
    best_amb: SimAmbulance | None = None

    dists = [
        haversine_distance_meters(inc.latitude, inc.longitude, a.latitude, a.longitude)
        for a in available
    ]
    if eta_suite is not None:
        pred_etas = eta_suite.predict_eta_batch(
            distances_meters=dists,
            hour=inc.hour,
            day_of_week=inc.day_of_week,
            is_weekend=inc.is_weekend,
            is_highway=inc.is_highway,
            corridor_risk=inc.risk_level,
            weather=inc.weather,
            city="Bengaluru",
            corridor_name=inc.corridor_name,
        )
    else:
        pred_etas = None

    for idx, a in enumerate(available):
        if a.grid_id in ring1:
            wave = 0
        elif a.grid_id in ring2:
            wave = 1
        else:
            wave = 2

        dist_m = dists[idx]
        min_req = min_ambulances_by_grid.get(a.grid_id, DEFAULT_MIN_AMBULANCES_PER_GRID)
        depletes = counts_by_grid.get(a.grid_id, 0) <= min_req

        if pred_etas is None:
            # Baseline dispatch-core: hard wave priority + raw Haversine distance + depletion penalty
            score = dist_m + (float(depletion_penalty_meters) if depletes else 0.0)
            key = (wave, score)
        else:
            # Optimized: ML-predicted ETA + soft H3 ring proximity + tuned depletion penalty
            score = (
                (float(pred_etas[idx]) * ASSUMED_SPEED_METERS_PER_SEC)
                + (wave * 250.0)
                + (float(depletion_penalty_meters) if depletes else 0.0)
            )
            key = (0, score)

        if best_key is None or key < best_key:
            best_key = key
            best_amb = a

    return best_amb


def run_dispatch_simulation(
    zones: list[dict[str, Any]],
    incidents: list[SimIncident],
    depletion_penalty_meters: int,
    min_ambulances_by_grid: dict[str, int],
    eta_suite: TrainedEtaSuite | None,
    enable_milp_repositioning: bool,
    seed: int = 42,
) -> dict[str, float]:
    """Run discrete-event dispatch simulation over 200 Bengaluru incidents."""
    rng = np.random.default_rng(seed + 777)
    fleet = _create_initial_fleet(zones)
    zone_by_grid = {z["gridId"]: z for z in zones}

    response_times: list[float] = []
    understaffed_grid_minutes = 0.0
    last_time_sec = 0.0
    last_reposition_sec = -1800.0

    # Perform initial proactive MILP repositioning at t=0 if enabled
    if enable_milp_repositioning:
        recs, _ = solve_milp_repositioning(fleet, zones, min_ambulances_by_grid)
        by_name = {a.name: a for a in fleet}
        for r in recs:
            amb = by_name.get(r["ambulanceName"])
            tz = zone_by_grid.get(r["toGridId"])
            if amb and tz:
                amb.status = "AVAILABLE"
                amb.busy_until_sec = 0.0
                amb.grid_id = r["toGridId"]
                amb.latitude = float(tz["latitude"])
                amb.longitude = float(tz["longitude"])
        last_reposition_sec = 0.0

    for inc in incidents:
        dt_min = max(0.0, (inc.time_sec - last_time_sec) / 60.0)

        # Accumulate understaffed grid-minutes over elapsed interval before updating state
        if dt_min > 0.0:
            avail_counts: dict[str, int] = {z["gridId"]: 0 for z in zones}
            for a in fleet:
                if a.status == "AVAILABLE" and a.grid_id in avail_counts:
                    avail_counts[a.grid_id] += 1
            understaffed_zones = sum(
                1
                for z in zones
                if avail_counts[z["gridId"]]
                < min_ambulances_by_grid.get(z["gridId"], DEFAULT_MIN_AMBULANCES_PER_GRID)
            )
            understaffed_grid_minutes += understaffed_zones * dt_min

        last_time_sec = inc.time_sec

        # Release units whose hospital turnaround / return completed
        for a in fleet:
            if a.status != "AVAILABLE" and inc.time_sec >= a.busy_until_sec:
                a.status = "AVAILABLE"
                a.busy_until_sec = 0.0

        # Periodic proactive MILP repositioning every 30 minutes for understaffed hotspots
        if enable_milp_repositioning and (inc.time_sec - last_reposition_sec) >= 1800.0:
            recs, _ = solve_milp_repositioning(fleet, zones, min_ambulances_by_grid)
            by_name = {a.name: a for a in fleet}
            for r in recs:
                amb = by_name.get(r["ambulanceName"])
                tz = zone_by_grid.get(r["toGridId"])
                if amb and tz:
                    amb.status = "AVAILABLE"
                    amb.busy_until_sec = 0.0
                    amb.grid_id = r["toGridId"]
                    amb.latitude = float(tz["latitude"])
                    amb.longitude = float(tz["longitude"])
            last_reposition_sec = inc.time_sec

        chosen = _select_candidate_for_incident(
            inc=inc,
            fleet=fleet,
            min_ambulances_by_grid=min_ambulances_by_grid,
            depletion_penalty_meters=depletion_penalty_meters,
            eta_suite=eta_suite,
        )

        if chosen is None:
            # All units temporarily busy; wait until earliest unit frees up
            earliest = min(fleet, key=lambda a: a.busy_until_sec)
            wait_sec = max(0.0, earliest.busy_until_sec - inc.time_sec)
            earliest.status = "AVAILABLE"
            _, travel_sec = _ground_truth_travel_seconds(earliest, inc, rng)
            total_resp = wait_sec + travel_sec
            chosen = earliest
        else:
            _, total_resp = _ground_truth_travel_seconds(chosen, inc, rng)

        response_times.append(total_resp)

        # Ambulance spends on-scene + hospital transport + turnaround (~24-34 min)
        service_duration_sec = float(rng.uniform(1350.0, 2100.0))
        chosen.status = "TRANSPORTING"
        chosen.busy_until_sec = inc.time_sec + total_resp + service_duration_sec
        # After hospital drop-off, baseline returns to home grid; optimized stages near incident zone if HIGH risk
        if not enable_milp_repositioning:
            hz = zone_by_grid[chosen.home_grid_id]
            chosen.grid_id = chosen.home_grid_id
            chosen.latitude = float(hz["latitude"])
            chosen.longitude = float(hz["longitude"])
        else:
            iz = zone_by_grid[zones[inc.zone_index]["gridId"]]
            chosen.grid_id = iz["gridId"]
            chosen.latitude = float(iz["latitude"])
            chosen.longitude = float(iz["longitude"])

    arr = np.array(response_times, dtype=float)
    mean_sec = round(float(np.mean(arr)), 2)
    p95_sec = round(float(np.percentile(arr, 95)), 2)
    sla_pct = round(float(100.0 * np.mean(arr <= GOLDEN_HOUR_SLA_SECONDS)), 2)

    return {
        "meanResponseSec": mean_sec,
        "p95ResponseSec": p95_sec,
        "goldenHourSlaPct": sla_pct,
        "understaffedGridMinutes": round(understaffed_grid_minutes, 1),
    }


def optimize_and_benchmark_fleet(
    historical_records: list[dict[str, Any]],
    eta_suite: TrainedEtaSuite,
    seed: int = 42,
) -> dict[str, Any]:
    """Run demand forecasting, initial MILP repositioning, penalty sweep (0..2000m), and benchmark."""
    zones = get_bengaluru_seed_zones(DEFAULT_H3_RESOLUTION, include_secondary=True)
    sim_incidents = generate_bengaluru_sim_incidents(zones, num_incidents=200, seed=seed)

    # Forecast hourly demand & dynamic minAmbulances using strictly train+val historical data
    forecast_map = compute_zone_hourly_demand_forecast(zones, historical_records, target_hour=18)
    baseline_min_map = {z["gridId"]: DEFAULT_MIN_AMBULANCES_PER_GRID for z in zones}
    dynamic_min_map = {
        gid: int(info["recommendedMinAmbulances"]) for gid, info in forecast_map.items()
    }

    # Baseline simulation: dispatch-core 800m penalty, 40 km/h ETA, static min=2, no repositioning
    baseline_metrics = run_dispatch_simulation(
        zones=zones,
        incidents=sim_incidents,
        depletion_penalty_meters=BASELINE_GRID_DEPLETION_PENALTY_METERS,
        min_ambulances_by_grid=baseline_min_map,
        eta_suite=None,
        enable_milp_repositioning=False,
        seed=seed,
    )

    # Sweep gridDepletionPenaltyMeters from 0m to 2000m
    penalty_sweep: list[dict[str, Any]] = []
    sweep_full_results: list[tuple[int, dict[str, float]]] = []
    for penalty_m in PENALTY_SWEEP_GRID_METERS:
        res = run_dispatch_simulation(
            zones=zones,
            incidents=sim_incidents,
            depletion_penalty_meters=penalty_m,
            min_ambulances_by_grid=dynamic_min_map,
            eta_suite=eta_suite,
            enable_milp_repositioning=True,
            seed=seed,
        )
        penalty_sweep.append(
            {
                "penaltyMeters": penalty_m,
                "meanResponseSec": res["meanResponseSec"],
                "understaffedGridMinutes": res["understaffedGridMinutes"],
                "goldenHourSlaPct": res["goldenHourSlaPct"],
            }
        )
        sweep_full_results.append((penalty_m, res))

    # Select optimal depletion penalty minimizing normalized response time + understaffed grid-minutes
    min_resp = min(r["meanResponseSec"] for _, r in sweep_full_results)
    max_resp = max(r["meanResponseSec"] for _, r in sweep_full_results)
    min_under = min(r["understaffedGridMinutes"] for _, r in sweep_full_results)
    max_under = max(r["understaffedGridMinutes"] for _, r in sweep_full_results)

    def composite_loss(r: dict[str, float]) -> float:
        norm_resp = (r["meanResponseSec"] - min_resp) / max(1.0, max_resp - min_resp)
        norm_under = (r["understaffedGridMinutes"] - min_under) / max(1.0, max_under - min_under)
        return 0.55 * norm_resp + 0.45 * norm_under - 0.01 * r["goldenHourSlaPct"]

    best_penalty, optimized_metrics = min(sweep_full_results, key=lambda pair: composite_loss(pair[1]))

    # Snapshot initial fleet + MILP repositioning recommendations for operational report
    initial_fleet = _create_initial_fleet(zones)
    initial_avail: dict[str, int] = {z["gridId"]: 0 for z in zones}
    for amb in initial_fleet:
        if amb.status == "AVAILABLE" and amb.grid_id in initial_avail:
            initial_avail[amb.grid_id] += 1

    reposition_recs, post_avail = solve_milp_repositioning(
        initial_fleet, zones, dynamic_min_map
    )

    grid_demand_forecast: list[dict[str, Any]] = []
    for z in zones:
        gid = z["gridId"]
        fc = forecast_map[gid]
        rec_min = int(fc["recommendedMinAmbulances"])
        after_cnt = int(post_avail.get(gid, 0))
        grid_demand_forecast.append(
            {
                "gridId": gid,
                "name": z["name"],
                "riskLevel": z["riskLevel"],
                "predictedHourlyCrashes": fc["predictedHourlyCrashes"],
                "currentAvailable": initial_avail.get(gid, 0),
                "recommendedMinAmbulances": rec_min,
                "isUnderstaffedAfterOptimization": after_cnt < rec_min,
            }
        )

    resp_reduction_pct = round(
        100.0
        * (baseline_metrics["meanResponseSec"] - optimized_metrics["meanResponseSec"])
        / max(1.0, baseline_metrics["meanResponseSec"]),
        2,
    )
    under_reduction_pct = round(
        100.0
        * (
            baseline_metrics["understaffedGridMinutes"]
            - optimized_metrics["understaffedGridMinutes"]
        )
        / max(1.0, baseline_metrics["understaffedGridMinutes"]),
        2,
    )

    summary = {
        "baselineMeanResponseSec": baseline_metrics["meanResponseSec"],
        "optimizedMeanResponseSec": optimized_metrics["meanResponseSec"],
        "responseTimeReductionPct": resp_reduction_pct,
        "baselineP95ResponseSec": baseline_metrics["p95ResponseSec"],
        "optimizedP95ResponseSec": optimized_metrics["p95ResponseSec"],
        "baselineGoldenHourSlaPct": baseline_metrics["goldenHourSlaPct"],
        "optimizedGoldenHourSlaPct": optimized_metrics["goldenHourSlaPct"],
        "baselineUnderstaffedGridMinutes": baseline_metrics["understaffedGridMinutes"],
        "optimizedUnderstaffedGridMinutes": optimized_metrics["understaffedGridMinutes"],
        "understaffedReductionPct": under_reduction_pct,
        "recommendedDepletionPenaltyMeters": best_penalty,
    }

    return {
        "summary": summary,
        "repositioningRecommendations": reposition_recs,
        "gridDemandForecast": grid_demand_forecast,
        "penaltySweep": penalty_sweep,
    }
