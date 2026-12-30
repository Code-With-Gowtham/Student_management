"""Fill an empty local database with made-up people, attendance and marks for a demo.

    python -m app.seed_demo            add the sample data
    python -m app.seed_demo --remove   take the sample people and their records out again
"""
import os
import random
import secrets
import sys
from datetime import date, timedelta

from . import auth, models
from .database import SessionLocal, engine
from .upgrade import upgrade_database

DOMAIN = "@demo.example"
COURSES = [("CS", "CS301", "Database Systems"), ("IT", "IT201", "Computer Networks"), ("ME", "ME101", "Engineering Mechanics"), ("ME", "ME201", "Thermodynamics")]
FACULTY = [("Dr. Anita Rao", "Professor", "CS"), ("Kiran Das", "Senior Lecturer", "CS"), ("Meera Iyer", "Assistant Professor", "IT"), ("Dr. Joseph Paul", "Professor", "ME")]
STUDENTS = {
    "CS": ["Maya Patel", "Arjun Reddy", "Sara Thomas", "Divya Raman", "Rahul Verma", "Nisha Gupta", "Karthik Subramanian", "Fatima Sheikh", "Aditya Joshi", "Pooja Menon"],
    "IT": ["Vikram Singh", "Leela Nair", "Joel Mathew", "Ananya Bose", "Rohan Kulkarni", "Zara Ali", "Suresh Babu", "Priya Das"],
    "ME": ["Omar Khan", "Ganesh Pillai", "Ritu Sharma", "Manoj Yadav", "Tara Fernandes", "Imran Qureshi"],
}


def add_user(db, username, name, role, password_hash):
    user = models.User(username=username, email=f"{username}{DOMAIN}", role=role, hashed_password=password_hash)
    db.add(user)
    db.flush()
    return user


def seed(db):
    if db.query(models.Student).count() or db.query(models.Faculty).count():
        sys.exit("This database already has students or faculty, so no sample data was added.")
    chance = random.Random(7)
    departments = {row.code: row.id for row in db.query(models.Department)}
    known = {code for (code,) in db.query(models.Course.code)}
    db.add_all([models.Course(code=code, title=title, department_id=departments[dept]) for dept, code, title in COURSES if code not in known and dept in departments])
    db.flush()

    password = secrets.token_urlsafe(9)
    password_hash = auth.get_password_hash(password)
    teachers = {}
    for name, designation, dept in FACULTY:
        if dept in departments:
            user = add_user(db, "faculty_" + name.replace("Dr. ", "").replace(" ", "_").lower(), name, "faculty", password_hash)
            member = models.Faculty(name=name, designation=designation, department_id=departments[dept], user_id=user.id)
            db.add(member)
            db.flush()
            teachers.setdefault(dept, []).append(member.id)

    days = [day for day in (date.today() - timedelta(days=back) for back in range(14, 0, -1)) if day.weekday() < 5]
    number, marks = 0, []
    for dept, names in STUDENTS.items():
        if dept not in departments:
            continue
        courses = db.query(models.Course).filter(models.Course.department_id == departments[dept], models.Course.code != "").order_by(models.Course.id).all()
        for index, course in enumerate(courses):
            db.add(models.CourseFaculty(course_id=course.id, faculty_id=teachers[dept][index % len(teachers[dept])]))
        for index, name in enumerate(names):
            number += 1
            user = add_user(db, f"student_stu_{number:03}", name, "student", password_hash)
            student = models.Student(name=name, register_number=f"STU-{number:03}", email=f"{name.replace(' ', '.').lower()}{DOMAIN}", department_id=departments[dept], year=index % 4 + 1, section="AB"[index % 2], user_id=user.id)
            db.add(student)
            db.flush()
            absence = 0.42 if index in (3, 5) else 0.08
            ability = chance.gauss(72, 12)
            for course in courses:
                db.add(models.Enrollment(student_id=student.id, course_id=course.id))
                for day in days:
                    status = "Absent" if chance.random() < absence else chance.choice(["Present"] * 9 + ["Late"])
                    db.add(models.AttendanceRecord(student_id=student.id, course_id=course.id, date=day, status=status))
                for exam, total in (("Quiz", 20), ("Midterm", 50)):
                    share = min(0.98, max(0.25, chance.gauss(ability, 7) / 100))
                    marks.append(models.MarkEntry(student_id=student.id, course_id=course.id, exam_type=exam, score=round(share * total), total=total))
    # Quizzes come before midterms, in mixed student order, as they would be entered in real use.
    chance.shuffle(marks)
    db.add_all(sorted(marks, key=lambda mark: mark.total))
    db.commit()
    print(f"Added {number} students and {sum(map(len, teachers.values()))} faculty members.")
    print(f"Sample student: student_stu_001    Sample faculty: faculty_anita_rao    Password for all sample accounts: {password}")


def remove(db):
    users = db.query(models.User).filter(models.User.email.like(f"%{DOMAIN}")).all()
    for user in users:
        if user.student:
            for model in (models.AttendanceRecord, models.MarkEntry, models.Enrollment):
                db.query(model).filter_by(student_id=user.student.id).delete()
            db.delete(user.student)
        if user.faculty:
            db.query(models.CourseFaculty).filter_by(faculty_id=user.faculty.id).delete()
            db.delete(user.faculty)
        db.delete(user)
    db.flush()
    for _, code, title in COURSES:
        course = db.query(models.Course).filter_by(code=code, title=title).first()
        used = course and any(db.query(model).filter_by(course_id=course.id).first() for model in (models.AttendanceRecord, models.MarkEntry, models.Enrollment, models.CourseFaculty))
        if course and not used:
            db.delete(course)
    db.commit()
    print(f"Removed {len(users)} sample accounts and their records.")


if __name__ == "__main__":
    if os.getenv("ENVIRONMENT", "development").lower() == "production":
        sys.exit("Sample data is only for local use, so nothing was changed.")
    upgrade_database(engine)
    with SessionLocal() as session:
        remove(session) if "--remove" in sys.argv else seed(session)
