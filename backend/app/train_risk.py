"""Train the student risk model and save it to risk_model.json.

    pip install -r requirements-ml.txt
    python -m app.train_risk                  learn from simulated students (for demos)
    python -m app.train_risk --from-database  learn from your own past final exam results
"""
import json
import sys
from datetime import date

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import precision_score, recall_score, roc_auc_score
from sklearn.model_selection import GroupShuffleSplit
from sklearn.preprocessing import StandardScaler

from .database import SessionLocal
from .risk import FEATURES, MEDIUM, MODEL_PATH, PASS_PERCENT, collect

SIMULATED_ROWS = 3000
MIN_ROWS, MIN_EACH = 100, 20


def simulate():
    """Made-up students. The link between attendance, marks and results is our assumption, not a finding."""
    random = np.random.default_rng(42)
    effort = random.normal(0, 1, SIMULATED_ROWS)
    ability = random.normal(0, 1, SIMULATED_ROWS)
    attendance = np.clip(82 + 13 * effort + random.normal(0, 8, SIMULATED_ROWS), 10, 100)
    late = np.clip(8 - 3 * effort + random.normal(0, 5, SIMULATED_ROWS), 0, 100 - attendance.clip(max=95))
    marks = np.clip(62 + 6 * effort + 13 * ability + random.normal(0, 7, SIMULATED_ROWS), 0, 100)
    final = 0.75 * marks + 0.3 * attendance - 0.15 * late - 14 + random.normal(0, 9, SIMULATED_ROWS)
    return np.column_stack([attendance, late, marks]), final < PASS_PERCENT, np.arange(SIMULATED_ROWS)


def from_database():
    with SessionLocal() as db:
        rows = [row for row in collect(db) if row["features"] and row["final"] is not None]
    failed = np.array([row["final"] < PASS_PERCENT for row in rows], dtype=bool)
    fails = int(failed.sum())
    if len(rows) < MIN_ROWS or min(fails, len(rows) - fails) < MIN_EACH:
        sys.exit(f"Not enough past results: found {len(rows)} final exams with {fails} fails. At least {MIN_ROWS} are needed, with {MIN_EACH} passes and {MIN_EACH} fails. The model was not changed.")
    return np.array([[row["features"][name] for name in FEATURES] for row in rows]), failed, np.array([row["student_id"] for row in rows])


def fit(inputs, failed):
    scaler = StandardScaler().fit(inputs)
    return scaler, LogisticRegression().fit(scaler.transform(inputs), failed)


def scores(actual, flagged):
    return {"caught": round(float(recall_score(actual, flagged, zero_division=0)), 3), "correct": round(float(precision_score(actual, flagged, zero_division=0)), 3)}


def train(inputs, failed, students, source):
    # Test on students the model has never seen. Splitting by student keeps one person out of both groups.
    learn, test = next(GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=42).split(inputs, failed, students))
    if len(set(failed[learn])) < 2 or len(set(failed[test])) < 2:
        sys.exit("The past results are too uneven to test the model fairly. The model was not changed.")
    scaler, model = fit(inputs[learn], failed[learn])
    chance = model.predict_proba(scaler.transform(inputs[test]))[:, 1]
    test_results = {
        "rows": len(test), "fails": int(failed[test].sum()), "auc": round(float(roc_auc_score(failed[test], chance)), 3),
        "model": scores(failed[test], chance >= MEDIUM),
        "attendance_rule": scores(failed[test], inputs[test][:, 0] < 75),
    }
    # The saved model then learns from every row.
    scaler, model = fit(inputs, failed)
    named = lambda values: {name: round(float(value), 5) for name, value in zip(FEATURES, values)}
    return {
        "source": source, "trained_on": date.today().isoformat(), "rows": len(inputs),
        "intercept": round(float(model.intercept_[0]), 5), "weights": named(model.coef_[0]),
        "means": named(scaler.mean_), "scales": named(scaler.scale_), "test": test_results,
    }


if __name__ == "__main__":
    real = "--from-database" in sys.argv
    result = train(*(from_database() if real else simulate()), "database" if real else "simulated")
    MODEL_PATH.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=2))
