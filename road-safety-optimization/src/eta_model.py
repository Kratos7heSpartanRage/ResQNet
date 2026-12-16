"""Corridor & Time-of-Day ETA Regression comparing constant 11.1 m/s baseline vs Ridge vs HistGradientBoosting."""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from typing import Any

import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from .geo_constants import ASSUMED_SPEED_METERS_PER_SEC, BENGALURU_CORE_HOTSPOTS

NUMERIC_FEATURES: tuple[str, ...] = (
    "distanceMeters",
    "hourSin",
    "hourCos",
    "dowSin",
    "dowCos",
    "isWeekend",
    "isNight",
    "isPeakHour",
    "isHighway",
    "distanceXPeak",
    "distanceXAdverseWeather",
)

CATEGORICAL_FEATURES: tuple[str, ...] = (
    "corridorRisk",
    "weather",
    "city",
    "corridorName",
)


def extract_eta_features(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build strictly dispatch-time observable features (no target or future leakage)."""
    rows: list[dict[str, Any]] = []
    for rec in records:
        hour = int(rec["hour"])
        dow = int(rec["dayOfWeek"])
        distance = float(rec["distanceMeters"])
        is_peak = 1.0 if rec["isPeakHour"] else 0.0
        is_adverse = 1.0 if rec["weather"] in ("RAIN", "HEAVY_MONSOON", "FOG") else 0.0
        rows.append(
            {
                "distanceMeters": distance,
                "hourSin": math.sin(2.0 * math.pi * hour / 24.0),
                "hourCos": math.cos(2.0 * math.pi * hour / 24.0),
                "dowSin": math.sin(2.0 * math.pi * dow / 7.0),
                "dowCos": math.cos(2.0 * math.pi * dow / 7.0),
                "isWeekend": 1.0 if rec["isWeekend"] else 0.0,
                "isNight": 1.0 if rec["isNight"] else 0.0,
                "isPeakHour": is_peak,
                "isHighway": 1.0 if rec["isHighway"] else 0.0,
                "distanceXPeak": distance * is_peak,
                "distanceXAdverseWeather": distance * is_adverse,
                "corridorRisk": str(rec["corridorRisk"]),
                "weather": str(rec["weather"]),
                "city": str(rec["city"]),
                "corridorName": str(rec["corridorName"]),
            }
        )
    return rows


def _rows_to_arrays(rows: list[dict[str, Any]]) -> np.ndarray:
    """Convert feature dicts to an object array compatible with ColumnTransformer by column index."""
    cols = list(NUMERIC_FEATURES) + list(CATEGORICAL_FEATURES)
    data = np.empty((len(rows), len(cols)), dtype=object)
    for i, row in enumerate(rows):
        for j, col in enumerate(cols):
            data[i, j] = row[col]
    return data


def _build_preprocessor() -> ColumnTransformer:
    num_indices = list(range(len(NUMERIC_FEATURES)))
    cat_indices = list(
        range(len(NUMERIC_FEATURES), len(NUMERIC_FEATURES) + len(CATEGORICAL_FEATURES))
    )
    num_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    cat_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore", sparse_output=False)),
        ]
    )
    return ColumnTransformer(
        transformers=[
            ("num", num_pipe, num_indices),
            ("cat", cat_pipe, cat_indices),
        ],
        remainder="drop",
    )


def _measure_single_prediction_latency_ms(
    predict_fn: Any,
    sample_inputs: np.ndarray,
    n_iters: int = 120,
) -> float:
    """Measure average single-incident inference latency in milliseconds."""
    count = min(n_iters, len(sample_inputs))
    # Warm-up
    _ = predict_fn(sample_inputs[0:1])
    t0 = time.perf_counter()
    for i in range(count):
        _ = predict_fn(sample_inputs[i : i + 1])
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    return round(elapsed_ms / max(1, count), 4)


@dataclass
class TrainedEtaSuite:
    selected_model_name: str
    selected_pipeline: Pipeline
    model_comparisons: list[dict[str, Any]]

    def predict_eta_seconds(
        self,
        distance_meters: float,
        hour: int,
        day_of_week: int,
        is_weekend: bool,
        is_highway: bool,
        corridor_risk: str,
        weather: str,
        city: str,
        corridor_name: str,
    ) -> float:
        """Predict ETA in seconds for a single dispatch candidate."""
        row = extract_eta_features(
            [
                {
                    "distanceMeters": distance_meters,
                    "hour": hour,
                    "dayOfWeek": day_of_week,
                    "isWeekend": is_weekend,
                    "isNight": hour >= 22 or hour <= 5,
                    "isPeakHour": (8 <= hour <= 11) or (17 <= hour <= 21),
                    "isHighway": is_highway,
                    "corridorRisk": corridor_risk,
                    "weather": weather,
                    "city": city,
                    "corridorName": corridor_name,
                }
            ]
        )
        arr = _rows_to_arrays(row)
        pred = float(self.selected_pipeline.predict(arr)[0])
        return max(30.0, pred)

    def predict_eta_batch(
        self,
        distances_meters: list[float],
        hour: int,
        day_of_week: int,
        is_weekend: bool,
        is_highway: bool,
        corridor_risk: str,
        weather: str,
        city: str,
        corridor_name: str,
    ) -> np.ndarray:
        """Predict ETA in seconds for a batch of candidate distances at the same incident context."""
        if not distances_meters:
            return np.empty(0, dtype=float)
        is_night = hour >= 22 or hour <= 5
        is_peak = (8 <= hour <= 11) or (17 <= hour <= 21)
        rows = extract_eta_features(
            [
                {
                    "distanceMeters": d,
                    "hour": hour,
                    "dayOfWeek": day_of_week,
                    "isWeekend": is_weekend,
                    "isNight": is_night,
                    "isPeakHour": is_peak,
                    "isHighway": is_highway,
                    "corridorRisk": corridor_risk,
                    "weather": weather,
                    "city": city,
                    "corridorName": corridor_name,
                }
                for d in distances_meters
            ]
        )
        arr = _rows_to_arrays(rows)
        preds = self.selected_pipeline.predict(arr)
        return np.maximum(30.0, preds)


def train_and_evaluate_eta_models(
    train_records: list[dict[str, Any]],
    val_records: list[dict[str, Any]],
    test_records: list[dict[str, Any]],
    seed: int = 42,
) -> TrainedEtaSuite:
    """Train ETA models strictly on train_records, select on val_records, benchmark on test_records."""
    X_train = _rows_to_arrays(extract_eta_features(train_records))
    y_train = np.array([float(r["actualEtaSeconds"]) for r in train_records], dtype=float)

    X_val = _rows_to_arrays(extract_eta_features(val_records))
    y_val = np.array([float(r["actualEtaSeconds"]) for r in val_records], dtype=float)

    X_test = _rows_to_arrays(extract_eta_features(test_records))
    y_test = np.array([float(r["actualEtaSeconds"]) for r in test_records], dtype=float)

    # 1. Baseline: Constant 11.1 m/s (40 km/h) Haversine ETA from dispatch-core
    def baseline_predict(X_slice: np.ndarray) -> np.ndarray:
        dists = X_slice[:, 0].astype(float)
        return np.maximum(1.0, dists / ASSUMED_SPEED_METERS_PER_SEC)

    y_pred_base = baseline_predict(X_test)
    base_latency = _measure_single_prediction_latency_ms(baseline_predict, X_test)

    # 2. Tune Ridge Regression on validation set
    best_ridge_pipe: Pipeline | None = None
    best_ridge_val_mae = float("inf")
    for alpha in (0.5, 2.0, 10.0, 30.0):
        pipe = Pipeline(
            steps=[
                ("preprocessor", _build_preprocessor()),
                ("regressor", Ridge(alpha=alpha, random_state=seed)),
            ]
        )
        pipe.fit(X_train, y_train)
        val_pred = np.maximum(30.0, pipe.predict(X_val))
        val_mae = float(mean_absolute_error(y_val, val_pred))
        if val_mae < best_ridge_val_mae:
            best_ridge_val_mae = val_mae
            best_ridge_pipe = pipe

    assert best_ridge_pipe is not None
    y_pred_ridge = np.maximum(30.0, best_ridge_pipe.predict(X_test))
    ridge_latency = _measure_single_prediction_latency_ms(best_ridge_pipe.predict, X_test)

    # 3. Tune HistGradientBoostingRegressor on validation set
    best_hgb_pipe: Pipeline | None = None
    best_hgb_val_mae = float("inf")
    for max_depth, lr, l2 in ((4, 0.06, 0.5), (6, 0.06, 1.0), (6, 0.08, 0.1)):
        pipe = Pipeline(
            steps=[
                ("preprocessor", _build_preprocessor()),
                (
                    "regressor",
                    HistGradientBoostingRegressor(
                        max_iter=220,
                        max_depth=max_depth,
                        learning_rate=lr,
                        l2_regularization=l2,
                        min_samples_leaf=20,
                        random_state=seed,
                    ),
                ),
            ]
        )
        pipe.fit(X_train, y_train)
        val_pred = np.maximum(30.0, pipe.predict(X_val))
        val_mae = float(mean_absolute_error(y_val, val_pred))
        if val_mae < best_hgb_val_mae:
            best_hgb_val_mae = val_mae
            best_hgb_pipe = pipe

    assert best_hgb_pipe is not None
    y_pred_hgb = np.maximum(30.0, best_hgb_pipe.predict(X_test))
    hgb_latency = _measure_single_prediction_latency_ms(best_hgb_pipe.predict, X_test)

    # Select best ML model based on validation MAE
    if best_hgb_val_mae <= best_ridge_val_mae:
        selected_name = "HistGradientBoostingRegressor"
        selected_pipe = best_hgb_pipe
    else:
        selected_name = "Ridge Regression"
        selected_pipe = best_ridge_pipe

    comparisons = [
        {
            "modelName": "Baseline Constant 11.1 m/s (dispatch-core)",
            "maeSeconds": round(float(mean_absolute_error(y_test, y_pred_base)), 2),
            "rmseSeconds": round(float(root_mean_squared_error(y_test, y_pred_base)), 2),
            "r2": round(float(r2_score(y_test, y_pred_base)), 4),
            "inferenceLatencyMs": base_latency,
            "selected": False,
        },
        {
            "modelName": "Ridge Regression",
            "maeSeconds": round(float(mean_absolute_error(y_test, y_pred_ridge)), 2),
            "rmseSeconds": round(float(root_mean_squared_error(y_test, y_pred_ridge)), 2),
            "r2": round(float(r2_score(y_test, y_pred_ridge)), 4),
            "inferenceLatencyMs": ridge_latency,
            "selected": selected_name == "Ridge Regression",
        },
        {
            "modelName": "HistGradientBoostingRegressor",
            "maeSeconds": round(float(mean_absolute_error(y_test, y_pred_hgb)), 2),
            "rmseSeconds": round(float(root_mean_squared_error(y_test, y_pred_hgb)), 2),
            "r2": round(float(r2_score(y_test, y_pred_hgb)), 4),
            "inferenceLatencyMs": hgb_latency,
            "selected": selected_name == "HistGradientBoostingRegressor",
        },
    ]

    return TrainedEtaSuite(
        selected_model_name=selected_name,
        selected_pipeline=selected_pipe,
        model_comparisons=comparisons,
    )


def build_corridor_eta_profile(
    eta_suite: TrainedEtaSuite,
    probe_distance_meters: float = 2500.0,
    weather: str = "CLEAR",
) -> list[dict[str, Any]]:
    """Compute 24-hour speed & traffic factor profile for the 5 core Bengaluru corridors."""
    baseline_speed_kmh = round(ASSUMED_SPEED_METERS_PER_SEC * 3.6, 2)
    profile: list[dict[str, Any]] = []

    for spot in BENGALURU_CORE_HOTSPOTS:
        for hour in range(24):
            pred_eta_sec = eta_suite.predict_eta_seconds(
                distance_meters=probe_distance_meters,
                hour=hour,
                day_of_week=2,  # Mid-week Wednesday representative profile
                is_weekend=False,
                is_highway=spot.is_highway,
                corridor_risk=spot.risk_level,
                weather=weather,
                city=spot.city,
                corridor_name=spot.name,
            )
            # Subtract ~28s dispatch prep to reflect en-route corridor speed
            travel_sec = max(45.0, pred_eta_sec - 28.0)
            pred_speed_mps = probe_distance_meters / travel_sec
            pred_speed_kmh = round(pred_speed_mps * 3.6, 2)
            traffic_factor = round(baseline_speed_kmh / max(1.0, pred_speed_kmh), 3)
            profile.append(
                {
                    "hour": hour,
                    "corridorName": spot.name,
                    "baselineSpeedKmh": baseline_speed_kmh,
                    "predictedSpeedKmh": pred_speed_kmh,
                    "trafficFactor": traffic_factor,
                }
            )
    return profile
