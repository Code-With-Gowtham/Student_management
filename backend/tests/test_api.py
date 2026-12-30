import pytest


def attendance(student, day=1, status="Present", course=1):
    return {"student_id": student.profile["id"], "course_id": course, "date": f"2026-01-{day:02}", "status": status}


def mark(student, score=80, total=100):
    return {"student_id": student.profile["id"], "course_id": 1, "exam_type": "Midterm", "score": score, "total": total}


# Sign-in and passwords

def test_wrong_password_and_missing_token_are_rejected(client):
    assert client.post("/api/auth/login", json={"username": "admin", "password": "nope"}).status_code == 401
    assert client.get("/api/students").status_code == 401


def test_there_is_no_public_sign_up(client):
    assert client.post("/api/auth/register", json={}).status_code == 404


def test_new_accounts_get_different_random_passwords(add_student):
    passwords = {add_student(number).account["temporary_password"] for number in range(3)}
    assert len(passwords) == 3 and "welcome123" not in passwords


def test_changing_a_password_saves_it_and_ends_old_sessions(client, add_student):
    student = add_student(1)
    body = {"current_password": student.password, "new_password": "brand-new-pass", "confirm_password": "brand-new-pass"}
    result = student.post("auth/change-password", body)
    assert result.status_code == 200
    assert student.get("me").status_code == 401
    student.use(result.json()["access_token"])
    assert student.get("me").json()["name"] == "Student 1"
    login = {"username": student.account["username"], "password": "brand-new-pass"}
    assert client.post("/api/auth/login", json=login).status_code == 200


def test_only_admins_can_reset_passwords(admin, faculty, add_student):
    student = add_student(1)
    path = f"users/{student.profile['user_id']}/reset-password"
    assert student.post(path).status_code == faculty.post(path).status_code == 403
    assert admin.post(path).status_code == 200
    assert student.get("me").status_code == 401


def test_token_of_a_deleted_account_does_not_open_its_replacement(admin, faculty):
    admin.delete(f"faculty/{faculty.profile['id']}")
    replacement = admin.post("faculty", {"name": "Ravi Kumar", "designation": "Lecturer", "department_id": 1}).json()
    assert replacement["account"]["username"] == faculty.account["username"]
    assert faculty.get("me").status_code == 401


# Who can see and do what

def test_students_see_only_their_own_records(faculty, add_student):
    first, second = add_student(1), add_student(2)
    for student in (first, second):
        assert faculty.post("attendance", attendance(student)).status_code == 201
        assert faculty.post("marks", mark(student)).status_code == 201
    own = first.profile["id"]
    assert [row["id"] for row in first.get("students").json()] == [own]
    assert [row["student_id"] for row in first.get("attendance").json()] == [own]
    assert [row["student_id"] for row in first.get("marks").json()] == [own]
    assert len(first.get("search?q=Student").json()["students"]) == 1
    assert len(faculty.get("students").json()) == 2


def test_students_cannot_change_anything(faculty, add_student):
    student = add_student(1)
    mark_id = faculty.post("marks", mark(student)).json()["id"]
    record_id = faculty.post("attendance", attendance(student)).json()["id"]
    own = f"students/{student.profile['id']}"
    refused = [
        student.post("marks", mark(student)), student.put(f"marks/{mark_id}", {"exam_type": "Final", "score": 100}),
        student.delete(f"marks/{mark_id}"), student.post("attendance", attendance(student)), student.delete(f"attendance/{record_id}"),
        student.put(own, {"name": "X", "register_number": "X", "email": "x@x.com", "department_id": 1, "year": 1}), student.delete(own),
    ]
    assert [response.status_code for response in refused] == [403] * len(refused)


def test_faculty_cannot_manage_people_or_courses(faculty):
    assert faculty.delete("courses/1").status_code == 403
    assert faculty.put("courses/1", {"code": "X", "title": "X", "department_id": 1}).status_code == 403
    assert faculty.delete(f"faculty/{faculty.profile['id']}").status_code == 403


# Records

def test_attendance_is_one_record_per_day_and_can_be_corrected(faculty, add_student):
    student = add_student(1)
    faculty.post("attendance", attendance(student, status="Present"))
    faculty.post("attendance", attendance(student, status="Absent"))
    records = faculty.get("attendance").json()
    assert [record["status"] for record in records] == ["Absent"]
    assert faculty.post("attendance", attendance(student, status="banana")).status_code == 422
    assert faculty.delete(f"attendance/{records[0]['id']}").status_code == 200
    assert faculty.get("attendance").json() == []


@pytest.mark.parametrize("score,total,status", [(0, 50, 201), (50, 50, 201), (150, 100, 422), (-5, 100, 422), (5, 0, 422)])
def test_marks_must_be_possible(faculty, add_student, score, total, status):
    assert faculty.post("marks", mark(add_student(1), score, total)).status_code == status


def test_marks_can_be_corrected_and_deleted(faculty, add_student):
    path = f"marks/{faculty.post('marks', mark(add_student(1))).json()['id']}"
    assert faculty.put(path, {"exam_type": "Final", "score": 91, "total": 100}).json()["score"] == 91
    assert faculty.put(path, {"exam_type": "Final", "score": 101, "total": 100}).status_code == 422
    assert faculty.delete(path).status_code == 200
    assert faculty.delete(path).status_code == 404


def test_editing_a_student_keeps_fields_that_were_not_sent(admin, add_student):
    student = add_student(1, phone="12345")
    body = {"name": "New Name", "register_number": "R1", "email": "new@x.com", "department_id": 2, "year": 3, "section": "B"}
    updated = admin.put(f"students/{student.profile['id']}", body).json()
    assert (updated["name"], updated["phone"], updated["department"]["code"]) == ("New Name", "12345", "IT")
    assert admin.put(f"students/{student.profile['id']}", {**body, "department_id": 99}).status_code == 404


def test_duplicates_are_explained(admin, add_student):
    first, second = add_student(1), add_student(2)
    body = {"name": "X", "register_number": first.profile["register_number"], "email": "x@x.com", "department_id": 1, "year": 1}
    assert admin.post("students", body).status_code == 409
    assert admin.put(f"students/{second.profile['id']}", body).status_code == 409


def test_courses_in_use_cannot_be_deleted(admin, faculty, add_student):
    faculty.post("marks", mark(add_student(1)))
    assert admin.delete("courses/1").status_code == 409
    assert admin.put("courses/2", {"code": "CS202", "title": "Algorithms", "department_id": 1}).json()["code"] == "CS202"
    assert admin.delete("courses/2").status_code == 200


def test_an_admin_account_cannot_be_linked_to_a_student(admin):
    body = {"name": "X", "register_number": "X", "email": "x@x.com", "department_id": 1, "year": 1, "user_id": 1}
    assert admin.post("students", body).status_code == 400


def test_dashboard_reports_attendance(admin, faculty, add_student):
    good, low = add_student(1), add_student(2)
    for day in range(1, 5):
        faculty.post("attendance", attendance(good, day, "Late" if day == 1 else "Present"))
        faculty.post("attendance", attendance(low, day, "Absent" if day > 2 else "Present"))
    data = admin.get("dashboard").json()
    assert (data["count_attendance"], data["count_attended"]) == (8, 6)
    assert data["low_attendance"] == [{"student_id": low.profile["id"], "total": 4, "attended": 2}]
    assert [(day["date"][-2:], day["attended"]) for day in data["attendance_by_day"]] == [("01", 2), ("02", 2), ("03", 1), ("04", 1)]
