"""Crash Severity Triage Classifier (CRITICAL, HIGH, MEDIUM, LOW) with explicit missingness handling."""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from typing import Any

import numpy as np
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, recall_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from .dataset_generator import SEVERITY_CLASSES

OPTIONAL_BOOL_CHIPS: tuple[str, ...] = (
    "victimsTrapped",
    "victimsUnconscious",
    "fireOrFuelLeak",
    "roadBlocked",
)

NUMERIC_FEATURES: tuple[str, ...] = (
    "vehicleCount",
    "injuredCountEstimate",
    "missingChipCount",
    "hourSin",
    "hourCos",
    "isNight",
    "isPeakHour",
    "isWeekend",
    "isHighway",
)

CATEGORICAL_FEATURES: tuple[str, ...] = (
    "victimsTrappedState",
    "victimsUnconsciousState",
    "fireOrFuelLeakState",
    "roadBlockedState",
    "corridorRisk",
    "weather",
)


def _encode_optional_bool(val: Any) -> str:
    if val is None:
        return "UNKNOWN"
    return "TRUE" if bool(val) else "FALSE"


def extract_severity_features(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Extract features from Phase-1 SOS bystander chips + dispatch context, preserving missingness."""
    rows: list[dict[str, Any]] = []
    for rec in records:
        hour = int(rec["hour"])
        missing_count = sum(
            1
            for k in (
                "vehicleCount",
                "injuredCountEstimate",
                "victimsTrapped",
                "victimsUnconscious",
                "fireOrFuelLeak",
                "roadBlocked",
            )
            if rec.get(k) is None
        )
        rows.append(
            {
                "vehicleCount": (
                    float(rec["vehicleCount"])
                    if rec.get("vehicleCount") is not None
                    else np.nan
                ),
                "injuredCountEstimate": (
                    float(rec["injuredCountEstimate"])
                    if rec.get("injuredCountEstimate") is not None
                    else np.nan
                ),
                "missingChipCount": float(missing_count),
                "hourSin": math.sin(2.0 * math.pi * hour / 24.0),
                "hourCos": math.cos(2.0 * math.pi * hour / 24.0),
                "isNight": 1.0 if rec["isNight"] else 0.0,
                "isPeakHour": 1.0 if rec["isPeakHour"] else 0.0,
                "isWeekend": 1.0 if rec["isWeekend"] else 0.0,
                "isHighway": 1.0 if rec["isHighway"] else 0.0,
                "victimsTrappedState": _encode_optional_bool(rec.get("victimsTrapped")),
                "victimsUnconsciousState": _encode_optional_bool(
                    rec.get("victimsUnconscious")
                ),
                "fireOrFuelLeakState": _encode_optional_bool(rec.get("fireOrFuelLeak")),
                "roadBlockedState": _encode_optional_bool(rec.get("roadBlocked")),
                "corridorRisk": str(rec["corridorRisk"]),
                "weather": str(rec["weather"]),
            }
        )
    return rows


def _rows_to_arrays(rows: list[dict[str, Any]]) -> np.ndarray:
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
    # add_indicator=True appends explicit binary missingness indicators for vehicleCount & injuredCountEstimate
    num_pipe = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median", add_indicator=True)),
            ("scaler", StandardScaler()),
        ]
    )
    cat_pipe = Pipeline(
        steps=[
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


def _rule_baseline_predict(records: list[dict[str, Any]], majority_class: str) -> list[str]:
    """Interpretable bystander-chip rule + majority fallback baseline."""
    preds: list[str] = []
    for rec in records:
        fire = rec.get("fireOrFuelLeak") is True
        trapped = rec.get("victimsTrapped") is True
        unconscious = rec.get("victimsUnconscious") is True
        blocked = rec.get("roadBlocked") is True
        injured = rec.get("injuredCountEstimate")

        if (fire and trapped) or (unconscious and injured is not None and injured >= 3):
            preds.append("CRITICAL")
        elif fire or trapped or unconscious or (injured is not None and injured >= 2):
            preds.append("HIGH")
        elif blocked or (injured is not None and injured >= 1):
            preds.append("MEDIUM")
        else:
            preds.append(majority_class)
    return preds


def _compute_classification_metrics(
    y_true: list[str] | np.ndarray,
    y_pred: list[str] | np.ndarray,
) -> dict[str, float]:
    macro_f1 = float(
        f1_score(y_true, y_pred, labels=list(SEVERITY_CLASSES), average="macro", zero_division=0)
    )
    crit_recall = float(
        recall_score(
            y_true,
            y_pred,
            labels=["CRITICAL"],
            average="macro",
            zero_division=0,
        )
    )
    acc = float(accuracy_score(y_true, y_pred))
    return {
        "macroF1": round(macro_f1, 4),
        "criticalRecall": round(crit_recall, 4),
        "accuracy": round(acc, 4),
    }


def _tune_critical_threshold(
    probs: np.ndarray,
    classes: np.ndarray,
    y_val: np.ndarray,
) -> float:
    """Tune CRITICAL probability cutoff on validation set to balance Critical Recall & Macro-F1."""
    crit_idx = int(np.where(classes == "CRITICAL")[0][0])
    best_tau = 0.35
    best_obj = -1.0

    for tau in np.linspace(0.20, 0.50, 13):
        preds = []
        for row_prob in probs:
            if row_prob[crit_idx] >= tau:
                preds.append("CRITICAL")
            else:
                non_crit_mask = np.arange(len(classes)) != crit_idx
                sub_idx = int(np.argmax(row_prob[non_crit_mask]))
                preds.append(str(classes[non_crit_mask][sub_idx]))
        metrics = _compute_classification_metrics(y_val, preds)
        # Prioritize Critical Recall while keeping Macro-F1 strong
        objective = 0.52 * metrics["criticalRecall"] + 0.48 * metrics["macroF1"]
        if objective > best_obj:
            best_obj = objective
            best_tau = float(tau)
    return best_tau


def _predict_with_critical_threshold(
    pipeline: Pipeline,
    X: np.ndarray,
    critical_tau: float,
) -> list[str]:
    probs = pipeline.predict_proba(X)
    classes = pipeline.classes_
    crit_idx = int(np.where(classes == "CRITICAL")[0][0])
    non_crit_mask = np.arange(len(classes)) != crit_idx

    preds: list[str] = []
    for row_prob in probs:
        if row_prob[crit_idx] >= critical_tau:
            preds.append("CRITICAL")
        else:
            sub_idx = int(np.argmax(row_prob[non_crit_mask]))
            preds.append(str(classes[non_crit_mask][sub_idx]))
    return preds


def _measure_single_latency_ms(fn: Any, sample_count: int = 100) -> float:
    t0 = time.perf_counter()
    for i in range(sample_count):
        fn(i)
    return round(((time.perf_counter() - t0) * 1000.0) / max(1, sample_count), 4)


@dataclass
class TrainedSeveritySuite:
    selected_model_name: str
    selected_pipeline: Pipeline
    critical_threshold: float
    model_comparisons: list[dict[str, Any]]

    def predict_severity(self, incident: dict[str, Any]) -> str:
        arr = _rows_to_arrays(extract_severity_features([incident]))
        return _predict_with_critical_threshold(
            self.selected_pipeline, arr, self.critical_threshold
        )[0]


def train_and_evaluate_severity_models(
    train_records: list[dict[str, Any]],
    val_records: list[dict[str, Any]],
    test_records: list[dict[str, Any]],
    seed: int = 42,
) -> TrainedSeveritySuite:
    """Train severity triage models on train set, tune/select on val set, evaluate on test set."""
    X_train = _rows_to_arrays(extract_severity_features(train_records))
    y_train = np.array([str(r["severity"]) for r in train_records])

    X_val = _rows_to_arrays(extract_severity_features(val_records))
    y_val = np.array([str(r["severity"]) for r in val_records])

    X_test = _rows_to_arrays(extract_severity_features(test_records))
    y_test = np.array([str(r["severity"]) for r in test_records])

    # Majority class derived strictly from train set
    vals, counts = np.unique(y_train, return_counts=True)
    majority_class = str(vals[int(np.argmax(counts))])

    # 1. Rule + Majority Baseline
    y_pred_rule = _rule_baseline_predict(test_records, majority_class)
    rule_metrics = _compute_classification_metrics(y_test, y_pred_rule)
    rule_latency = _measure_single_latency_ms(
        lambda i: _rule_baseline_predict([test_records[i % len(test_records)]], majority_class),
        sample_count=min(120, len(test_records)),
    )

    # 2. Logistic Regression (Balanced)
    best_lr_pipe: Pipeline | None = None
    best_lr_tau = 0.35
    best_lr_score = -1.0
    for c_val in (0.3, 1.0, 3.0):
        pipe = Pipeline(
            steps=[
                ("preprocessor", _build_preprocessor()),
                (
                    "classifier",
                    LogisticRegression(
                        alpha=1.0 / c_val,
                        max_iter=1000,
                        class_weight="balanced",
                        random_state=seed,
                    ),
                ),
            ]
        )
        pipe.fit(X_train, y_train)
        val_probs = pipe.predict_proba(X_val)
        tau = _tune_critical_threshold(val_probs, pipe.classes_, y_val)
        val_preds = _predict_with_critical_threshold(pipe, X_val, tau)
        m = _compute_classification_metrics(y_val, val_preds)
        obj = 0.52 * m["criticalRecall"] + 0.48 * m["macroF1"]
        if obj > best_lr_score:
            best_lr_score = obj
            best_lr_pipe = pipe
            best_lr_tau = tau

    assert best_lr_pipe is not None
    y_pred_lr = _predict_with_critical_threshold(best_lr_pipe, X_test, best_lr_tau)
    lr_metrics = _compute_classification_metrics(y_test, y_pred_lr)
    _ = _predict_with_critical_threshold(best_lr_pipe, X_test[0:1], best_lr_tau)
    lr_latency = _measure_single_latency_ms(
        lambda i: _predict_with_critical_threshold(
            best_lr_pipe, X_test[i : i + 1], best_lr_tau
        ),
        sample_count=min(120, len(test_records)),
    )

    # 3. RandomForest vs HistGradientBoosting (pick best tree ensemble on val set)
    candidates: list[tuple[str, Any]] = [
        (
            "RandomForestClassifier",
            RandomForestClassifier(
                n_estimators=220,
                max_depth=12,
                min_samples_leaf=4,
                class_weight="balanced_subsample",
                random_state=seed,
                n_jobs=1,
            ),
        ),
        (
            "HistGradientBoostingClassifier",
            HistGradientBoostingClassifier(
                max_iter=200,
                max_depth=6,
                learning_rate=0.06,
                min_samples_leaf=20,
                class_weight="balanced",
                random_state=seed,
            ),
        ),
    ]

    best_tree_name = ""
    best_tree_pipe: Pipeline | None = None
    best_tree_tau = 0.35
    best_tree_score = -1.0
    for name, est in candidates:
        pipe = Pipeline(
            steps=[
                ("preprocessor", _build_preprocessor()),
                ("classifier", est),
            ]
        )
        pipe.fit(X_train, y_train)
        val_probs = pipe.predict_proba(X_val)
        tau = _tune_critical_threshold(val_probs, pipe.classes_, y_val)
        val_preds = _predict_with_critical_threshold(pipe, X_val, tau)
        m = _compute_classification_metrics(y_val, val_preds)
        obj = 0.52 * m["criticalRecall"] + 0.48 * m["macroF1"]
        if obj > best_tree_score:
            best_tree_score = obj
            best_tree_name = name
            best_tree_pipe = pipe
            best_tree_tau = tau

    assert best_tree_pipe is not None
    y_pred_tree = _predict_with_critical_threshold(best_tree_pipe, X_test, best_tree_tau)
    tree_metrics = _compute_classification_metrics(y_test, y_pred_tree)
    _ = _predict_with_critical_threshold(best_tree_pipe, X_test[0:1], best_tree_tau)
    tree_latency = _measure_single_latency_ms(
        lambda i: _predict_with_critical_threshold(
            best_tree_pipe, X_test[i : i + 1], best_tree_tau
        ),
        sample_count=min(120, len(test_records)),
    )

    if best_tree_score >= best_lr_score:
        selected_name = best_tree_name
        selected_pipe = best_tree_pipe
        selected_tau = best_tree_tau
    else:
        selected_name = "LogisticRegression"
        selected_pipe = best_lr_pipe
        selected_tau = best_lr_tau

    comparisons = [
        {
            "modelName": "Rule & Majority Baseline",
            **rule_metrics,
            "inferenceLatencyMs": rule_latency,
            "selected": False,
        },
        {
            "modelName": "LogisticRegression",
            **lr_metrics,
            "inferenceLatencyMs": lr_latency,
            "selected": selected_name == "LogisticRegression",
        },
        {
            "modelName": best_tree_name,
            **tree_metrics,
            "inferenceLatencyMs": tree_latency,
            "selected": selected_name == best_tree_name,
        },
    ]

    return TrainedSeveritySuite(
        selected_model_name=selected_name,
        selected_pipeline=selected_pipe,
        critical_threshold=selected_tau,
        model_comparisons=comparisons,
    )
