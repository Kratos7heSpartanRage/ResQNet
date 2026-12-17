"""Geospatial constants, H3 grid helpers, and seed corridors aligned with road-safety-dispatch-core."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Literal

import h3

# Exact baseline constants matching road-safety-dispatch-core/src/grid.ts & allocation.ts
DEFAULT_H3_RESOLUTION: int = 8
DEFAULT_MIN_AMBULANCES_PER_GRID: int = 2
ASSUMED_SPEED_METERS_PER_SEC: float = 11.1  # ~40 km/h urban average
BASELINE_GRID_DEPLETION_PENALTY_METERS: int = 800
GOLDEN_HOUR_SLA_SECONDS: int = 480  # 8-minute urban emergency target
EARTH_RADIUS_METERS: float = 6_371_000.0

BENGALURU_DEFAULT_CENTER: tuple[float, float] = (12.9716, 77.5946)

RiskLevel = Literal["HIGH", "MEDIUM", "NORMAL"]


@dataclass(frozen=True)
class CorridorSeed:
    name: str
    city: str
    latitude: float
    longitude: float
    risk_level: RiskLevel
    is_highway: bool
    base_crash_weight: float
    congestion_sensitivity: float
    is_core_bengaluru_seed: bool = False


# Exact 5 Bengaluru hotspots from road-safety-dispatch-core/src/seed-presets.ts
BENGALURU_CORE_HOTSPOTS: tuple[CorridorSeed, ...] = (
    CorridorSeed(
        name="Silk Board Junction (ORR)",
        city="Bengaluru",
        latitude=12.9176,
        longitude=77.6238,
        risk_level="HIGH",
        is_highway=True,
        base_crash_weight=2.4,
        congestion_sensitivity=1.35,
        is_core_bengaluru_seed=True,
    ),
    CorridorSeed(
        name="Hebbal Flyover (NH-44)",
        city="Bengaluru",
        latitude=13.0358,
        longitude=77.5970,
        risk_level="HIGH",
        is_highway=True,
        base_crash_weight=2.1,
        congestion_sensitivity=1.25,
        is_core_bengaluru_seed=True,
    ),
    CorridorSeed(
        name="KR Puram Hanging Bridge",
        city="Bengaluru",
        latitude=13.0012,
        longitude=77.6956,
        risk_level="HIGH",
        is_highway=True,
        base_crash_weight=2.0,
        congestion_sensitivity=1.30,
        is_core_bengaluru_seed=True,
    ),
    CorridorSeed(
        name="Marathahalli Bridge (ORR)",
        city="Bengaluru",
        latitude=12.9591,
        longitude=77.6974,
        risk_level="HIGH",
        is_highway=True,
        base_crash_weight=2.0,
        congestion_sensitivity=1.32,
        is_core_bengaluru_seed=True,
    ),
    CorridorSeed(
        name="Electronic City Toll (Hosur Rd)",
        city="Bengaluru",
        latitude=12.8452,
        longitude=77.6602,
        risk_level="MEDIUM",
        is_highway=True,
        base_crash_weight=1.5,
        congestion_sensitivity=1.10,
        is_core_bengaluru_seed=True,
    ),
)

# Secondary Bengaluru urban zones for realistic surplus/deficit H3 network topology
BENGALURU_SECONDARY_ZONES: tuple[CorridorSeed, ...] = (
    CorridorSeed(
        name="MG Road / Central Hub",
        city="Bengaluru",
        latitude=12.9716,
        longitude=77.5946,
        risk_level="MEDIUM",
        is_highway=False,
        base_crash_weight=1.1,
        congestion_sensitivity=1.15,
    ),
    CorridorSeed(
        name="Koramangala 80ft Rd",
        city="Bengaluru",
        latitude=12.9352,
        longitude=77.6245,
        risk_level="MEDIUM",
        is_highway=False,
        base_crash_weight=1.2,
        congestion_sensitivity=1.18,
    ),
    CorridorSeed(
        name="Indiranagar 100ft Rd",
        city="Bengaluru",
        latitude=12.9784,
        longitude=77.6408,
        risk_level="NORMAL",
        is_highway=False,
        base_crash_weight=0.85,
        congestion_sensitivity=1.05,
    ),
    CorridorSeed(
        name="Jayanagar 4th Block",
        city="Bengaluru",
        latitude=12.9299,
        longitude=77.5824,
        risk_level="NORMAL",
        is_highway=False,
        base_crash_weight=0.75,
        congestion_sensitivity=0.95,
    ),
    CorridorSeed(
        name="Whitefield ITPL Main Rd",
        city="Bengaluru",
        latitude=12.9850,
        longitude=77.7366,
        risk_level="MEDIUM",
        is_highway=False,
        base_crash_weight=1.15,
        congestion_sensitivity=1.22,
    ),
    CorridorSeed(
        name="Yeshwanthpur Circle (NH-4)",
        city="Bengaluru",
        latitude=13.0250,
        longitude=77.5340,
        risk_level="MEDIUM",
        is_highway=True,
        base_crash_weight=1.25,
        congestion_sensitivity=1.15,
    ),
    CorridorSeed(
        name="Yelahanka New Town",
        city="Bengaluru",
        latitude=13.0998,
        longitude=77.5847,
        risk_level="NORMAL",
        is_highway=False,
        base_crash_weight=0.70,
        congestion_sensitivity=0.90,
    ),
)

# Pan-India highway & metro corridors for national generalization
PAN_INDIA_CORRIDORS: tuple[CorridorSeed, ...] = (
    CorridorSeed(
        name="Mumbai Western Express Hwy (Bandra)",
        city="Mumbai",
        latitude=19.0596,
        longitude=72.8295,
        risk_level="HIGH",
        is_highway=True,
        base_crash_weight=1.6,
        congestion_sensitivity=1.28,
    ),
    CorridorSeed(
        name="Delhi Dhaula Kuan (NH-48)",
        city="Delhi",
        latitude=28.5921,
        longitude=77.1616,
        risk_level="HIGH",
        is_highway=True,
        base_crash_weight=1.7,
        congestion_sensitivity=1.20,
    ),
    CorridorSeed(
        name="Chennai Kathipara Cloverleaf",
        city="Chennai",
        latitude=13.0068,
        longitude=80.2006,
        risk_level="HIGH",
        is_highway=True,
        base_crash_weight=1.4,
        congestion_sensitivity=1.18,
    ),
    CorridorSeed(
        name="Hyderabad Gachibowli ORR",
        city="Hyderabad",
        latitude=17.4401,
        longitude=78.3489,
        risk_level="MEDIUM",
        is_highway=True,
        base_crash_weight=1.2,
        congestion_sensitivity=1.05,
    ),
    CorridorSeed(
        name="Pune Wakad Junction (NH-48)",
        city="Pune",
        latitude=18.5913,
        longitude=73.7389,
        risk_level="MEDIUM",
        is_highway=True,
        base_crash_weight=1.1,
        congestion_sensitivity=1.08,
    ),
    CorridorSeed(
        name="Kolkata EM Bypass (Science City)",
        city="Kolkata",
        latitude=22.5393,
        longitude=88.3958,
        risk_level="MEDIUM",
        is_highway=False,
        base_crash_weight=1.0,
        congestion_sensitivity=1.12,
    ),
)

ALL_BENGALURU_ZONES: tuple[CorridorSeed, ...] = (
    BENGALURU_CORE_HOTSPOTS + BENGALURU_SECONDARY_ZONES
)
ALL_CORRIDORS: tuple[CorridorSeed, ...] = ALL_BENGALURU_ZONES + PAN_INDIA_CORRIDORS


def get_grid_id(
    latitude: float,
    longitude: float,
    resolution: int = DEFAULT_H3_RESOLUTION,
) -> str:
    """Return H3 cell index matching road-safety-dispatch-core getGridId()."""
    return h3.latlng_to_cell(latitude, longitude, resolution)


def get_grid_center(grid_id: str) -> tuple[float, float]:
    """Return (latitude, longitude) center of an H3 cell."""
    lat, lng = h3.cell_to_latlng(grid_id)
    return float(lat), float(lng)


def get_grid_ring(origin_grid_id: str, k: int) -> list[str]:
    """Return all H3 cells within k rings of origin_grid_id (inclusive)."""
    if k < 0:
        return []
    return list(h3.grid_disk(origin_grid_id, k))


def haversine_distance_meters(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
) -> float:
    """Great-circle distance in meters matching grid.ts haversineDistanceMeters()."""
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    r_lat1 = math.radians(lat1)
    r_lat2 = math.radians(lat2)

    sin_dlat = math.sin(d_lat / 2.0)
    sin_dlng = math.sin(d_lng / 2.0)
    h = sin_dlat * sin_dlat + math.cos(r_lat1) * math.cos(r_lat2) * sin_dlng * sin_dlng
    return 2.0 * EARTH_RADIUS_METERS * math.asin(min(1.0, math.sqrt(h)))


def get_bengaluru_seed_zones(
    resolution: int = DEFAULT_H3_RESOLUTION,
    include_secondary: bool = True,
) -> list[dict[str, object]]:
    """Return deduplicated H3 grid zone configs for Bengaluru."""
    source = ALL_BENGALURU_ZONES if include_secondary else BENGALURU_CORE_HOTSPOTS
    seen: set[str] = set()
    zones: list[dict[str, object]] = []
    for spot in source:
        grid_id = get_grid_id(spot.latitude, spot.longitude, resolution)
        if grid_id in seen:
            continue
        seen.add(grid_id)
        center_lat, center_lng = get_grid_center(grid_id)
        zones.append(
            {
                "gridId": grid_id,
                "name": spot.name,
                "city": spot.city,
                "riskLevel": spot.risk_level,
                "minAmbulances": DEFAULT_MIN_AMBULANCES_PER_GRID,
                "isHighway": spot.is_highway,
                "latitude": center_lat,
                "longitude": center_lng,
                "baseCrashWeight": spot.base_crash_weight,
                "congestionSensitivity": spot.congestion_sensitivity,
                "isCoreBengaluruSeed": spot.is_core_bengaluru_seed,
            }
        )
    return zones
