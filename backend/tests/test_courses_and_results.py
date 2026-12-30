import sqlite3

from sqlalchemy import create_engine, inspect

from app.grades import grade_for
from app.upgrade import upgrade_database
from conftest import Session


def record(student, course=1):
    return {"student_id": student.profile["id"], "course_id": course, "date": "2026-01-05", "status": "Present"}


def mark(student, score, course=1, exam="Midterm"):
    return {"student_id": student.profile["id"], "course_id": course, "exam_type": exam, "score": score, "total": 100}


def row(number, **changes):
    return {"name": f"Person {number}", "register_number": f"I{number}", "email": f"p{number}@x.com", "department": "cs", "year": "2", "section": "", "courses": "CS101; cs201", **changes}


def test_blank_names_are_refused_but_old_blank_rows_still_load(admin):
    assert admin.post("courses", {"code": "", "title": "  ", "department_id": 1}).status_code == 422
    assert admin.post("departments", {"name": " ", "code": "X"}).status_code == 422
    from app import models
    from app.database import SessionLocal
    with SessionLocal() as db:
        db.add(models.Course(code="", title="", department_id=1))
        db.commit()
    blank = [course["id"] for course in admin.get("courses").json() if not course["code"]]
    assert len(blank) == 1
    assert admin.delete(f"courses/{blank[0]}").status_code == 200


# Enrolment and teaching

def test_only_enrolled_students_can_be_recorded(admin, faculty, add_student):
    student = add_student(1)
    assert faculty.post("attendance", record(student)).status_code == 201
    assert admin.post("attendance", record(student, course=2)).status_code == 400
    assert admin.post("marks", mark(student, 50, course=2)).status_code == 400


def test_faculty_can_only_work_on_their_own_courses(admin, faculty, add_student):
    student = add_student(1)
    admin.put("courses/2/people", {"student_ids": [student.profile["id"]], "faculty_ids": []})
    assert faculty.post("marks", mark(student, 50, course=2)).status_code == 403
    mark_id = admin.post("marks", mark(student, 50, course=2)).json()["id"]
    record_id = admin.post("attendance", record(student, course=2)).json()["id"]
    assert faculty.put(f"marks/{mark_id}", {"exam_type": "Final", "score": 99}).status_code == 403
    assert faculty.delete(f"marks/{mark_id}").status_code == 403
    assert faculty.delete(f"attendance/{record_id}").status_code == 403
    assert [course["id"] for course in faculty.get("courses").json() if course["can_manage"]] == [1]


def test_course_people_can_be_replaced_and_records_are_kept(admin, faculty, add_student):
    first, second = add_student(1), add_student(2)
    faculty.post("attendance", record(first))
    body = {"student_ids": [second.profile["id"]], "faculty_ids": []}
    assert faculty.put("courses/1/people", body).status_code == 403
    assert admin.put("courses/1/people", body).status_code == 200
    assert admin.get("enrollments").json() == [{"student_id": second.profile["id"], "course_id": 1}]
    assert first.get("enrollments").json() == []
    assert len(admin.get("attendance").json()) == 1
    assert admin.put("courses/1/people", {"student_ids": [999], "faculty_ids": []}).status_code == 404


def test_people_and_courses_with_enrolments_can_be_deleted(admin, faculty, add_student):
    student = add_student(1)
    admin.put("courses/2/people", {"student_ids": [student.profile["id"]], "faculty_ids": [faculty.profile["id"]]})
    assert admin.delete("courses/2").status_code == 200
    assert admin.delete(f"students/{student.profile['id']}").status_code == 200
    assert admin.delete(f"faculty/{faculty.profile['id']}").status_code == 200
    assert admin.get("enrollments").json() == []


# Report cards

def test_grade_boundaries():
    assert [grade_for(percent)[0] for percent in (100, 90, 89.9, 80, 70, 60, 50, 40, 39.9, 0)] == ["O", "O", "A+", "A+", "A", "B+", "B", "C", "F", "F"]


def test_report_combines_exams_and_averages_courses(admin, add_student):
    student, other = add_student(1), add_student(2)
    student_id = student.profile["id"]
    admin.put("courses/2/people", {"student_ids": [student_id], "faculty_ids": []})
    admin.post("marks", mark(student, 80))
    admin.post("marks", mark(student, 100, exam="Final"))
    admin.post("marks", mark(student, 30, course=2))
    admin.post("attendance", record(student))
    report = student.get(f"students/{student_id}/report").json()
    assert [(course["code"], course["percent"], course["grade"], course["classes"]) for course in report["courses"]] == [("CS101", 90.0, "O", 1), ("CS201", 30.0, "F", 0)]
    assert report["grade_point_average"] == 5.0
    assert other.get(f"students/{student_id}/report").status_code == 404
    assert other.get(f"students/{other.profile['id']}/report").json()["grade_point_average"] is None


# Import

def test_import_adds_students_and_enrols_them(client, admin):
    result = admin.post("students/import", {"rows": [row(1), row(2, courses="")]}).json()
    assert result["errors"] == [] and len(result["accounts"]) == 2
    assert {course["code"]: course["student_count"] for course in admin.get("courses").json()} == {"CS101": 1, "CS201": 1, "IT101": 0}
    account = result["accounts"][0]
    assert Session(client, account["username"], account["temporary_password"]).get("me").json()["must_change_password"]


def test_import_saves_nothing_when_a_row_is_wrong(admin, add_student):
    add_student(1)
    rows = [row(1), row(2, department="XX", year="9"), row(3, email="nope", line=7), row(1), row(4, register_number="r1", courses="ZZ9")]
    errors = admin.post("students/import", {"rows": rows}).json()["errors"]
    assert [error["line"] for error in errors] == [3, 7, 5, 6]
    assert "year must be 1 to 8" in errors[0]["message"] and "already in use" in errors[3]["message"] and "ZZ9" in errors[3]["message"]
    assert len(admin.get("students").json()) == 1


def test_import_check_only_saves_nothing(admin, faculty):
    assert admin.post("students/import", {"rows": [row(1)], "check_only": True}).json() == {"errors": [], "accounts": []}
    assert admin.get("students").json() == []
    assert faculty.post("students/import", {"rows": [row(1)]}).status_code == 403


# Sign-in protection

def test_temporary_password_must_be_replaced_first(client, admin):
    account = admin.post("faculty", {"name": "New Person", "designation": "Lecturer", "department_id": 1}).json()["account"]
    person = Session(client, account["username"], account["temporary_password"])
    assert person.get("me").json()["must_change_password"] is True
    assert person.get("students").status_code == 403
    person.replace_temporary_password(account["temporary_password"])
    assert person.get("students").status_code == 200
    assert person.get("me").json()["must_change_password"] is False


def test_too_many_wrong_passwords_block_sign_in(client, admin, monkeypatch):
    def sign_in(password, username="admin"):
        return client.post("/api/auth/login", json={"username": username, "password": password}).status_code

    assert [sign_in("wrong") for _ in range(4)] == [401] * 4
    assert sign_in("admin-test-password") == 200  # a correct password starts the count again
    assert [sign_in("wrong") for _ in range(6)] == [401] * 5 + [429]
    assert sign_in("admin-test-password") == 429
    assert sign_in("wrong", "someone-else") == 401
    import app.login_limit as limit
    later = limit.time.monotonic() + limit.WINDOW_SECONDS + 1
    monkeypatch.setattr(limit.time, "monotonic", lambda: later)
    assert sign_in("admin-test-password") == 200


# Upgrading

def test_an_older_database_is_upgraded_without_losing_data(tmp_path):
    path = tmp_path / "old.db"
    with sqlite3.connect(path) as old:
        old.executescript("""
            CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(50), email VARCHAR(120), hashed_password VARCHAR(255), role VARCHAR(20), created_at DATETIME);
            CREATE TABLE students (id INTEGER PRIMARY KEY, user_id INTEGER, name VARCHAR(120));
            CREATE TABLE attendance_records (id INTEGER PRIMARY KEY, student_id INTEGER, course_id INTEGER, date DATE, status VARCHAR(20), notes VARCHAR(255));
            CREATE TABLE marks (id INTEGER PRIMARY KEY, student_id INTEGER, course_id INTEGER, exam_type VARCHAR(40), score FLOAT, total FLOAT, created_at DATETIME);
            INSERT INTO users VALUES (1, 'admin', 'a@x.com', 'hash', 'admin', NULL);
            INSERT INTO attendance_records VALUES (1, 5, 1, '2026-01-01', 'Present', NULL), (2, 5, 1, '2026-01-02', 'Present', NULL);
            INSERT INTO marks VALUES (1, 5, 2, 'Final', 50, 100, NULL);
        """)
    engine = create_engine(f"sqlite:///{path}")
    upgrade_database(engine)
    upgrade_database(engine)  # running it again changes nothing
    with sqlite3.connect(path) as new:
        assert new.execute("SELECT username, must_change_password FROM users").fetchall() == [("admin", 0)]
        assert new.execute("SELECT student_id, course_id FROM enrollments ORDER BY course_id").fetchall() == [(5, 1), (5, 2)]
    assert "course_faculty" in inspect(engine).get_table_names()
    engine.dispose()
