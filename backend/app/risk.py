"""Estimates each student's chance of failing a final exam.

This uses the logistic regression model saved in risk_model.json by train_risk.py.
"""
import json
import math
from collections import defaultdict
from pathlib import Path

from . import models
from .grades import SCALE

MODEL_PATH = Path(__file__).with_name("risk_model.json")
FEATURES = ["attendance", "late", "marks"]  # all in percent
PASS_PERCENT = min(lowest for lowest, _, points in SCALE if points > 0)
MIN_CLASSES = 5  # with fewer classes, or no marks yet, there is too little to judge
HIGH, MEDIUM = 0.6, 0.3
REASONS = {
    "attendance": "Attended {:.0f}% of classes",
    "late": "Late to {:.0f}% of classes",
    "marks": "Average mark so far is {:.0f}%",
}


def load_model():
    return json.loads(MODEL_PATH.read_text(encoding="utf-8"))


def is_final(exam_type):
    return exam_type.strip().lower().startswith("final")


def collect(db):
    """One row per enrolment, with its features (None without enough data) and final exam percent (None until entered)."""
    statuses, marks = defaultdict(list), defaultdict(list)
    for student_id, course_id, status in db.query(models.AttendanceRecord.student_id, models.AttendanceRecord.course_id, models.AttendanceRecord.status):
        statuses[student_id, course_id].append(status)
    for mark in db.query(models.MarkEntry):
        if mark.total > 0:
            marks[mark.student_id, mark.course_id].append(mark)

    rows = []
    for student_id, course_id in db.query(models.Enrollment.student_id, models.Enrollment.course_id):
        key = student_id, course_id
        finals = [mark for mark in marks[key] if is_final(mark.exam_type)]
        # The final exam is what we predict, so it must never be one of the inputs.
        earlier = [mark for mark in marks[key] if not is_final(mark.exam_type)]
        classes, features = len(statuses[key]), None
        if classes >= MIN_CLASSES and earlier:
            features = {
                "attendance": 100 * sum(status != "Absent" for status in statuses[key]) / classes,
                "late": 100 * statuses[key].count("Late") / classes,
                "marks": share(earlier),
            }
        rows.append({"student_id": student_id, "course_id": course_id, "features": features, "final": share(finals) if finals else None})
    return rows


def share(marks):
    return 100 * sum(mark.score for mark in marks) / sum(mark.total for mark in marks)


def predict(model, features):
    """Return the chance of failing, the level, and the facts that raised the chance, strongest first."""
    pushes = {name: model["weights"][name] * (features[name] - model["means"][name]) / model["scales"][name] for name in FEATURES}
    chance = 1 / (1 + math.exp(-(model["intercept"] + sum(pushes.values()))))
    raised = sorted((name for name in FEATURES if pushes[name] > 0.25), key=pushes.get, reverse=True)
    return {
        "chance": round(chance, 3),
        "level": "High" if chance >= HIGH else "Medium" if chance >= MEDIUM else "Low",
        "reasons": [REASONS[name].format(features[name]) for name in raised],
    }
