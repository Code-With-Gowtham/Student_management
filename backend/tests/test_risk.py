import pytest

from app import risk


def add_history(admin, student, present, late, absent, score):
    statuses = ["Present"] * present + ["Late"] * late + ["Absent"] * absent
    for day, status in enumerate(statuses, 1):
        assert admin.post("attendance", {"student_id": student.profile["id"], "course_id": 1, "date": f"2026-01-{day:02}", "status": status}).status_code == 201
    if score is not None:
        add_mark(admin, student, "Midterm", score)


def add_mark(admin, student, exam, score):
    assert admin.post("marks", {"student_id": student.profile["id"], "course_id": 1, "exam_type": exam, "score": score, "total": 100}).status_code == 201


def test_struggling_student_is_ranked_first_with_reasons(admin, faculty, add_student):
    good, weak = add_student(1), add_student(2)
    add_history(admin, good, 9, 1, 0, 85)
    add_history(admin, weak, 4, 0, 6, 30)
    first, second = faculty.get("risk").json()["predictions"]
    assert (first["student_id"], first["level"]) == (weak.profile["id"], "High")
    assert set(first["reasons"]) == {"Average mark so far is 30%", "Attended 40% of classes"}
    assert (second["student_id"], second["level"], second["reasons"]) == (good.profile["id"], "Low", [])


def test_only_staff_can_see_risk(add_student):
    assert add_student(1).get("risk").status_code == 403


def test_no_prediction_without_enough_data(admin, add_student):
    few_classes, no_marks = add_student(1), add_student(2)
    add_history(admin, few_classes, 4, 0, 0, 50)
    add_history(admin, no_marks, 6, 0, 0, None)
    result = admin.get("risk").json()
    assert (result["predictions"], result["waiting"]) == ([], 2)


def test_final_exam_ends_the_prediction_and_is_never_an_input(admin, add_student):
    student = add_student(1)
    add_history(admin, student, 6, 0, 0, 80)
    add_mark(admin, student, " final exam", 10)
    result = admin.get("risk").json()
    assert (result["predictions"], result["waiting"]) == ([], 0)
    from app.database import SessionLocal
    with SessionLocal() as db:
        row = risk.collect(db)[0]
    assert (row["features"]["marks"], row["final"]) == (80, 10)


def test_saved_model_matches_the_code_and_points_the_right_way():
    model = risk.load_model()
    assert list(model["weights"]) == risk.FEATURES
    assert model["weights"]["attendance"] < 0 and model["weights"]["marks"] < 0


def test_training_matches_scikit_learn_and_can_be_repeated():
    pytest.importorskip("sklearn")
    from app import train_risk
    inputs, failed, students = train_risk.simulate()
    model = train_risk.train(inputs, failed, students, "simulated")
    saved = risk.load_model()
    if saved["source"] == "simulated":
        assert model["weights"] == pytest.approx(saved["weights"], abs=1e-3)
    scaler, fitted = train_risk.fit(inputs, failed)
    expected = fitted.predict_proba(scaler.transform(inputs[:20]))[:, 1]
    actual = [risk.predict(model, dict(zip(risk.FEATURES, row)))["chance"] for row in inputs[:20]]
    assert actual == pytest.approx(expected, abs=1e-3)


def test_training_refuses_too_few_real_results(client):
    pytest.importorskip("sklearn")
    from app import train_risk
    with pytest.raises(SystemExit, match="Not enough past results"):
        train_risk.from_database()
