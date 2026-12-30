import json
import os
import re

from fastapi import Depends, FastAPI, HTTPException, Query, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy import case, func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from . import assistant, auth, login_limit, models, rag_documents, risk, schemas
from .database import SessionLocal, engine, get_db
from .auth import get_current_admin, get_current_faculty_or_admin, get_current_user, get_signed_in_user
from .grades import course_result
from .importer import check_rows
from .upgrade import upgrade_database


def initialize_database():
    upgrade_database(engine)
    db = SessionLocal()
    try:
        admin = db.query(models.User).filter(models.User.username == "admin").first()
        if not admin:
            admin_password = os.getenv("ADMIN_PASSWORD")
            if not admin_password and os.getenv("ENVIRONMENT", "development").lower() == "production":
                raise RuntimeError("ADMIN_PASSWORD must be configured before first production startup")
            admin = models.User(
                username="admin",
                email="admin@school.com",
                hashed_password=auth.get_password_hash(admin_password or "admin123"),
                role="admin",
            )
            db.add(admin)
            db.commit()
            db.refresh(admin)

        department_count = db.query(models.Department).count()
        if department_count == 0:
            departments = [
                models.Department(name="Computer Science", code="CS"),
                models.Department(name="Information Technology", code="IT"),
                models.Department(name="Mechanical Engineering", code="ME"),
            ]
            db.add_all(departments)
            db.commit()

        if db.query(models.Course).count() == 0:
            cs_dept = db.query(models.Department).filter(models.Department.code == "CS").first()
            it_dept = db.query(models.Department).filter(models.Department.code == "IT").first()
            if cs_dept:
                db.add_all([
                    models.Course(code="CS101", title="Introduction to Programming", department_id=cs_dept.id),
                    models.Course(code="CS201", title="Data Structures", department_id=cs_dept.id),
                ])
            if it_dept:
                db.add_all([
                    models.Course(code="IT101", title="Web Technologies", department_id=it_dept.id),
                ])
            db.commit()
    finally:
        db.close()


def create_linked_user(db: Session, username_seed: str, email: str, role: str):
    username_base = re.sub(r"[^a-zA-Z0-9]+", "_", username_seed).strip("_").lower() or role
    username = f"{role}_{username_base}"
    suffix = 1
    while db.query(models.User).filter(models.User.username == username).first():
        suffix += 1
        username = f"{role}_{username_base}_{suffix}"

    account_email = email
    if db.query(models.User).filter(models.User.email == account_email).first():
        account_email = f"{role}_{username_base}_{suffix}@school.local"

    temporary_password = auth.generate_temporary_password()
    user = models.User(
        username=username,
        email=account_email,
        hashed_password=auth.get_password_hash(temporary_password),
        role=role,
        must_change_password=True,
    )
    db.add(user)
    db.flush()
    return user, temporary_password


def get_linkable_user(db: Session, user_id: int, role: str):
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    if user.role != role:
        raise HTTPException(status_code=400, detail=f"Only a {role} account can be linked to this profile")
    if user.student or user.faculty:
        raise HTTPException(status_code=400, detail="This account is already linked to a profile")
    return user


initialize_database()

app = FastAPI(title="Student Management System", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(IntegrityError)
def handle_conflict(request, exc):
    return JSONResponse(status_code=409, content={"detail": "This was not saved because it conflicts with an existing record. Check that the register number or code is not already in use."})


@app.get("/")
def root():
    return {
        "name": "Student Management System API",
        "status": "running",
        "docs": "/docs",
        "health": "/api/health",
    }


LOW_ATTENDANCE = 0.75


def find_or_404(db: Session, model, record_id: int, label: str):
    record = db.query(model).filter(model.id == record_id).first()
    if not record:
        raise HTTPException(status_code=404, detail=f"{label} not found")
    return record


def save_changes(db: Session, record, payload):
    """Apply only the fields that were sent, so fields the form does not show are kept."""
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(record, field, value)
    db.commit()
    db.refresh(record)
    return record


def require_teaching(db: Session, user: models.User, course_id: int):
    """Admins manage every course; faculty only the ones they are assigned to."""
    if user.role == "admin":
        return
    teaches = user.faculty and db.query(models.CourseFaculty).filter_by(faculty_id=user.faculty.id, course_id=course_id).first()
    if not teaches:
        raise HTTPException(status_code=403, detail="You are not assigned to this course")


def require_recordable(db: Session, user: models.User, student_id: int, course_id: int):
    """Check that this person may record attendance or marks for this student in this course."""
    find_or_404(db, models.Student, student_id, "Student")
    find_or_404(db, models.Course, course_id, "Course")
    require_teaching(db, user, course_id)
    if not db.query(models.Enrollment).filter_by(student_id=student_id, course_id=course_id).first():
        raise HTTPException(status_code=400, detail="This student is not enrolled in this course")


def limit_to_own_records(query, model, user: models.User):
    """Staff see every record; anyone else sees only rows for their own student profile."""
    if user.role in {"admin", "faculty"}:
        return query
    if model is models.Student:
        return query.filter(models.Student.user_id == user.id)
    return query.filter(model.student.has(models.Student.user_id == user.id))


@app.get("/api/health")
def health_check():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Database is unavailable") from exc
    return {"status": "ok", "database": "connected"}


@app.post("/api/auth/login")
def login_user(payload: schemas.UserLogin, request: Request, db: Session = Depends(get_db)):
    address = request.client.host if request.client else ""
    minutes = login_limit.minutes_blocked(payload.username, address)
    if minutes:
        raise HTTPException(status_code=429, detail=f"Too many wrong passwords. Try again in {minutes} {'minute' if minutes == 1 else 'minutes'}.")
    user = auth.authenticate_user(db, payload.username, payload.password)
    if not user:
        login_limit.record_failure(payload.username, address)
        raise HTTPException(status_code=401, detail="Incorrect username or password")
    login_limit.clear(payload.username, address)
    token = auth.create_user_token(user)
    return {"access_token": token, "token_type": "bearer", "user": schemas.CurrentUser.model_validate(user)}


@app.post("/api/auth/change-password")
def change_password(payload: schemas.PasswordChange, db: Session = Depends(get_db), current_user: models.User = Depends(get_signed_in_user)):
    if not auth.verify_password(payload.current_password, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="New passwords do not match")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="New password must be different")

    current_user.hashed_password = auth.get_password_hash(payload.new_password)
    current_user.must_change_password = False
    db.commit()
    return {"message": "Password changed successfully", "access_token": auth.create_user_token(current_user)}


@app.post("/api/users/{user_id}/reset-password")
def reset_password(user_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.role == "admin":
        raise HTTPException(status_code=400, detail="Admins must use Change password")
    temporary_password = auth.generate_temporary_password()
    user.hashed_password = auth.get_password_hash(temporary_password)
    user.must_change_password = True
    db.commit()
    return {"username": user.username, "temporary_password": temporary_password}


@app.get("/api/me", response_model=schemas.CurrentUser)
def get_me(current_user: models.User = Depends(get_signed_in_user)):
    return current_user


@app.get("/api/dashboard")
def get_dashboard(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    students = limit_to_own_records(db.query(models.Student), models.Student, current_user).all()
    faculty = db.query(models.Faculty).all()
    departments = db.query(models.Department).all()
    courses = db.query(models.Course).all()
    attendance = limit_to_own_records(db.query(models.AttendanceRecord), models.AttendanceRecord, current_user).order_by(models.AttendanceRecord.date.desc()).limit(10).all()
    marks = limit_to_own_records(db.query(models.MarkEntry), models.MarkEntry, current_user).order_by(models.MarkEntry.created_at.desc()).limit(10).all()

    # A student who was late still attended.
    attended = func.sum(case((models.AttendanceRecord.status != "Absent", 1), else_=0))
    by_student = limit_to_own_records(
        db.query(models.AttendanceRecord.student_id, func.count(), attended), models.AttendanceRecord, current_user
    ).group_by(models.AttendanceRecord.student_id).all()
    by_day = limit_to_own_records(
        db.query(models.AttendanceRecord.date, func.count(), attended), models.AttendanceRecord, current_user
    ).group_by(models.AttendanceRecord.date).order_by(models.AttendanceRecord.date.desc()).limit(7).all()
    low = sorted((row for row in by_student if row[2] / row[1] < LOW_ATTENDANCE), key=lambda row: row[2] / row[1])

    return {
        "count_enrollments": db.query(models.Enrollment).count(),
        "count_attended": int(sum(row[2] for row in by_student)),
        "count_low_attendance": len(low),
        "low_attendance": [{"student_id": row[0], "total": row[1], "attended": int(row[2])} for row in low[:5]],
        "attendance_by_day": [{"date": row[0].isoformat(), "total": row[1], "attended": int(row[2])} for row in reversed(by_day)],
        "count_students": db.query(models.Student).count(),
        "count_faculty": len(faculty),
        "count_departments": len(departments),
        "count_courses": len(courses),
        "count_attendance": limit_to_own_records(db.query(models.AttendanceRecord), models.AttendanceRecord, current_user).count(),
        "recent_attendance": [
            {
                "id": item.id,
                "student_id": item.student_id,
                "course_id": item.course_id,
                "date": item.date.isoformat(),
                "status": item.status,
                "notes": item.notes,
            }
            for item in attendance
        ],
        "recent_marks": [
            {
                "id": item.id,
                "student_id": item.student_id,
                "course_id": item.course_id,
                "exam_type": item.exam_type,
                "score": item.score,
                "total": item.total,
                "created_at": item.created_at.isoformat(),
            }
            for item in marks
        ],
        "students": [
            {
                "id": s.id,
                "name": s.name,
                "register_number": s.register_number,
                "email": s.email,
                "phone": s.phone,
                "department_id": s.department_id,
                "year": s.year,
                "section": s.section,
                "address": s.address,
                "user_id": s.user_id,
                "department": {"id": s.department.id, "name": s.department.name, "code": s.department.code} if s.department else None,
                "user": {"id": s.user.id, "username": s.user.username, "email": s.user.email, "role": s.user.role} if s.user else None,
            }
            for s in students
        ],
    }


@app.get("/api/departments")
def get_departments(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    departments = db.query(models.Department).all()
    return departments


@app.post("/api/departments", status_code=status.HTTP_201_CREATED)
def create_department(payload: schemas.DepartmentCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    department = models.Department(name=payload.name, code=payload.code)
    db.add(department)
    db.commit()
    db.refresh(department)
    return department


@app.get("/api/courses", response_model=list[schemas.CourseOut])
def get_courses(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    faculty_ids, counts = {}, dict(db.query(models.Enrollment.course_id, func.count()).group_by(models.Enrollment.course_id).all())
    for assignment in db.query(models.CourseFaculty):
        faculty_ids.setdefault(assignment.course_id, []).append(assignment.faculty_id)
    own_id = current_user.faculty.id if current_user.faculty else None
    return [
        schemas.CourseOut(
            id=course.id, code=course.code, title=course.title, department_id=course.department_id,
            faculty_ids=faculty_ids.get(course.id, []), student_count=counts.get(course.id, 0),
            can_manage=current_user.role == "admin" or own_id in faculty_ids.get(course.id, []),
        )
        for course in db.query(models.Course)
    ]


@app.get("/api/enrollments")
def get_enrollments(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    rows = limit_to_own_records(db.query(models.Enrollment), models.Enrollment, current_user)
    return [{"student_id": row.student_id, "course_id": row.course_id} for row in rows]


@app.put("/api/courses/{course_id}/people")
def set_course_people(course_id: int, payload: schemas.CoursePeople, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    """Replace who takes and who teaches a course. Attendance and marks already recorded are kept."""
    find_or_404(db, models.Course, course_id, "Course")
    for link, column, person, ids in (
        (models.Enrollment, "student_id", models.Student, set(payload.student_ids)),
        (models.CourseFaculty, "faculty_id", models.Faculty, set(payload.faculty_ids)),
    ):
        if ids - {row_id for (row_id,) in db.query(person.id)}:
            raise HTTPException(status_code=404, detail="Someone in this list no longer exists. Refresh and try again.")
        current = {getattr(row, column): row for row in db.query(link).filter_by(course_id=course_id)}
        for person_id, row in current.items():
            if person_id not in ids:
                db.delete(row)
        db.add_all([link(course_id=course_id, **{column: person_id}) for person_id in sorted(ids - set(current))])
    db.commit()
    return {"message": "Course updated"}


@app.post("/api/courses", status_code=status.HTTP_201_CREATED)
def create_course(payload: schemas.CourseCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    if not db.query(models.Department).filter(models.Department.id == payload.department_id).first():
        raise HTTPException(status_code=404, detail="Department not found")
    course = models.Course(code=payload.code, title=payload.title, department_id=payload.department_id)
    db.add(course)
    db.commit()
    db.refresh(course)
    return course


@app.put("/api/courses/{course_id}")
def update_course(course_id: int, payload: schemas.CourseCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    course = find_or_404(db, models.Course, course_id, "Course")
    find_or_404(db, models.Department, payload.department_id, "Department")
    return save_changes(db, course, payload)


@app.delete("/api/courses/{course_id}")
def delete_course(course_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    course = find_or_404(db, models.Course, course_id, "Course")
    for model in (models.AttendanceRecord, models.MarkEntry):
        if db.query(model).filter(model.course_id == course_id).first():
            raise HTTPException(status_code=409, detail="This course has attendance or marks, so it cannot be deleted")
    for model in (models.Enrollment, models.CourseFaculty):
        db.query(model).filter_by(course_id=course_id).delete()
    db.delete(course)
    db.commit()
    return {"message": "Course deleted"}


@app.get("/api/students", response_model=list[schemas.StudentOut])
def get_students(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    query = db.query(models.Student).options(joinedload(models.Student.department), joinedload(models.Student.user))
    return limit_to_own_records(query, models.Student, current_user).all()


@app.post("/api/students", status_code=status.HTTP_201_CREATED)
def create_student(payload: schemas.StudentCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    if not db.query(models.Department).filter(models.Department.id == payload.department_id).first():
        raise HTTPException(status_code=404, detail="Department not found")
    linked_user = get_linkable_user(db, payload.user_id, "student") if payload.user_id is not None else None
    temporary_password = None
    if linked_user is None:
        linked_user, temporary_password = create_linked_user(db, payload.register_number, payload.email, "student")

    student = models.Student(
        name=payload.name,
        register_number=payload.register_number,
        email=payload.email,
        phone=payload.phone,
        department_id=payload.department_id,
        year=payload.year,
        section=payload.section,
        address=payload.address,
        user_id=linked_user.id,
    )
    db.add(student)
    db.commit()
    db.refresh(student)
    return {"student": student, "account": {"username": linked_user.username, "temporary_password": temporary_password}}


@app.post("/api/students/import")
def import_students(payload: schemas.StudentImport, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    """Add many students. Nothing is saved unless every row is valid."""
    ready, errors = check_rows(db, payload.rows)
    if errors or payload.check_only:
        return {"errors": errors, "accounts": []}
    accounts = []
    for values in ready:
        course_ids = values.pop("course_ids")
        user, temporary_password = create_linked_user(db, values["register_number"], values["email"], "student")
        student = models.Student(**values, user_id=user.id)
        db.add(student)
        db.flush()
        db.add_all([models.Enrollment(student_id=student.id, course_id=course_id) for course_id in course_ids])
        accounts.append({"name": student.name, "register_number": student.register_number, "username": user.username, "temporary_password": temporary_password})
    db.commit()
    return {"errors": [], "accounts": accounts}


@app.get("/api/students/{student_id}/report")
def get_report(student_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    """A student's results. Students can open only their own."""
    student = limit_to_own_records(db.query(models.Student), models.Student, current_user).filter(models.Student.id == student_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    enrolled = {row.course_id for row in db.query(models.Enrollment).filter_by(student_id=student_id)}
    courses = []
    for course in db.query(models.Course).order_by(models.Course.code):
        marks = [mark for mark in student.marks if mark.course_id == course.id]
        attendance = [record for record in student.attendance if record.course_id == course.id]
        if course.id in enrolled or marks or attendance:
            courses.append({
                "id": course.id, "code": course.code, "title": course.title, **course_result(marks),
                "exams": [{"id": mark.id, "exam_type": mark.exam_type, "score": mark.score, "total": mark.total} for mark in marks],
                "attended": sum(record.status != "Absent" for record in attendance), "classes": len(attendance),
            })
    points = [course["points"] for course in courses if course["points"] is not None]
    return {
        "student": schemas.StudentOut.model_validate(student),
        "courses": courses,
        "grade_point_average": round(sum(points) / len(points), 2) if points else None,
    }


@app.post("/api/assistant")
def ask_assistant(payload: schemas.Question, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    """Answer a question from the help guide and the records this person may see. Sends one JSON event per line."""
    documents = rag_documents.build(db, current_user)
    who = f"{current_user.name or current_user.username}, who is signed in as {'an' if current_user.role == 'admin' else 'a'} {current_user.role}"
    history = [turn.model_dump() for turn in payload.history]
    events = assistant.answer(payload.question, history, documents, who)
    return StreamingResponse((json.dumps(event) + "\n" for event in events), media_type="application/x-ndjson")


@app.get("/api/risk")
def get_risk(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_faculty_or_admin)):
    """Chance of failing the final exam, for each enrolment whose final is not entered yet. Staff only."""
    model = risk.load_model()
    upcoming = [row for row in risk.collect(db) if row["final"] is None]
    predictions = [
        {"id": f"{row['student_id']}-{row['course_id']}", "student_id": row["student_id"], "course_id": row["course_id"], **risk.predict(model, row["features"])}
        for row in upcoming if row["features"]
    ]
    predictions.sort(key=lambda row: -row["chance"])
    details = {key: model[key] for key in ("source", "trained_on", "rows", "test")}
    return {"model": {**details, "pass_percent": risk.PASS_PERCENT}, "predictions": predictions, "waiting": len(upcoming) - len(predictions)}


@app.put("/api/students/{student_id}", response_model=schemas.StudentOut)
def update_student(student_id: int, payload: schemas.StudentDetails, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    student = find_or_404(db, models.Student, student_id, "Student")
    find_or_404(db, models.Department, payload.department_id, "Department")
    return save_changes(db, student, payload)


@app.delete("/api/students/{student_id}")
def delete_student(student_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    student = db.query(models.Student).filter(models.Student.id == student_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    linked_user = student.user
    db.query(models.AttendanceRecord).filter(models.AttendanceRecord.student_id == student.id).delete(synchronize_session=False)
    db.query(models.MarkEntry).filter(models.MarkEntry.student_id == student.id).delete(synchronize_session=False)
    db.query(models.Enrollment).filter_by(student_id=student.id).delete()
    db.delete(student)
    if linked_user and linked_user.role == "student":
        db.delete(linked_user)
    db.commit()
    return {"message": "Student and linked account deleted"}


@app.get("/api/faculty", response_model=list[schemas.FacultyOut])
def get_faculty(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    query = db.query(models.Faculty).options(joinedload(models.Faculty.department), joinedload(models.Faculty.user))
    members = [schemas.FacultyOut.model_validate(member) for member in query.all()]
    if current_user.role not in {"admin", "faculty"}:
        for member in members:
            member.user = None  # students do not need staff login details
    return members


@app.post("/api/faculty", status_code=status.HTTP_201_CREATED)
def create_faculty(payload: schemas.FacultyCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    if not db.query(models.Department).filter(models.Department.id == payload.department_id).first():
        raise HTTPException(status_code=404, detail="Department not found")
    linked_user = get_linkable_user(db, payload.user_id, "faculty") if payload.user_id is not None else None
    temporary_password = None
    if linked_user is None:
        linked_user, temporary_password = create_linked_user(db, payload.name, f"{payload.name.replace(' ', '.').lower()}@school.local", "faculty")

    faculty_member = models.Faculty(
        name=payload.name,
        designation=payload.designation,
        department_id=payload.department_id,
        user_id=linked_user.id,
    )
    db.add(faculty_member)
    db.commit()
    db.refresh(faculty_member)
    return {"faculty": faculty_member, "account": {"username": linked_user.username, "temporary_password": temporary_password}}


@app.put("/api/faculty/{faculty_id}", response_model=schemas.FacultyOut)
def update_faculty(faculty_id: int, payload: schemas.FacultyDetails, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    faculty_member = find_or_404(db, models.Faculty, faculty_id, "Faculty member")
    find_or_404(db, models.Department, payload.department_id, "Department")
    return save_changes(db, faculty_member, payload)


@app.delete("/api/faculty/{faculty_id}")
def delete_faculty(faculty_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_admin)):
    faculty_member = db.query(models.Faculty).filter(models.Faculty.id == faculty_id).first()
    if not faculty_member:
        raise HTTPException(status_code=404, detail="Faculty member not found")
    linked_user = faculty_member.user
    db.query(models.CourseFaculty).filter_by(faculty_id=faculty_member.id).delete()
    db.delete(faculty_member)
    if linked_user and linked_user.role == "faculty":
        db.delete(linked_user)
    db.commit()
    return {"message": "Faculty member and linked account deleted"}


@app.get("/api/attendance")
def get_attendance(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return limit_to_own_records(db.query(models.AttendanceRecord), models.AttendanceRecord, current_user).all()


@app.post("/api/attendance", status_code=status.HTTP_201_CREATED)
def create_attendance(payload: schemas.AttendanceCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_faculty_or_admin)):
    require_recordable(db, current_user, payload.student_id, payload.course_id)
    # One record per student, course and day: saving again corrects the existing one.
    attendance = db.query(models.AttendanceRecord).filter(
        models.AttendanceRecord.student_id == payload.student_id,
        models.AttendanceRecord.course_id == payload.course_id,
        models.AttendanceRecord.date == payload.date,
    ).order_by(models.AttendanceRecord.id.desc()).first()
    if attendance:
        attendance.status = payload.status
        attendance.notes = payload.notes
    else:
        attendance = models.AttendanceRecord(**payload.model_dump())
        db.add(attendance)
    db.commit()
    db.refresh(attendance)
    return attendance


@app.delete("/api/attendance/{record_id}")
def delete_attendance(record_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_faculty_or_admin)):
    record = find_or_404(db, models.AttendanceRecord, record_id, "Attendance record")
    require_teaching(db, current_user, record.course_id)
    db.delete(record)
    db.commit()
    return {"message": "Attendance record deleted"}


@app.get("/api/marks")
def get_marks(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return limit_to_own_records(db.query(models.MarkEntry), models.MarkEntry, current_user).all()


@app.post("/api/marks", status_code=status.HTTP_201_CREATED)
def create_mark(payload: schemas.MarkCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_faculty_or_admin)):
    require_recordable(db, current_user, payload.student_id, payload.course_id)
    mark = models.MarkEntry(**payload.model_dump())
    db.add(mark)
    db.commit()
    db.refresh(mark)
    return mark


@app.put("/api/marks/{mark_id}")
def update_mark(mark_id: int, payload: schemas.MarkDetails, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_faculty_or_admin)):
    mark = find_or_404(db, models.MarkEntry, mark_id, "Mark")
    require_teaching(db, current_user, mark.course_id)
    return save_changes(db, mark, payload)


@app.delete("/api/marks/{mark_id}")
def delete_mark(mark_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_faculty_or_admin)):
    mark = find_or_404(db, models.MarkEntry, mark_id, "Mark")
    require_teaching(db, current_user, mark.course_id)
    db.delete(mark)
    db.commit()
    return {"message": "Mark deleted"}


@app.get("/api/search")
def search_records(
    q: str = Query(...),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    students = limit_to_own_records(db.query(models.Student), models.Student, current_user).filter(
        (models.Student.name.ilike(f"%{q}%")) |
        (models.Student.register_number.ilike(f"%{q}%")) |
        (models.Student.email.ilike(f"%{q}%"))
    ).all()
    return {"students": students, "query": q}
