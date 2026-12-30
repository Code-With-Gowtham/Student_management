"""The documents the assistant can search: help guides, and live records written as short texts.

Only what this person may already see on the website is included, so the AI model never receives anything else.
"""
import re
from collections import defaultdict
from pathlib import Path

from sqlalchemy import case, func
from sqlalchemy.orm import joinedload

from . import models, risk
from .grades import course_result

KNOWLEDGE = Path(__file__).with_name("knowledge")
LOW_ATTENDANCE = 75
LIST_LIMIT = 40  # names per list, so one document cannot fill the whole prompt


def document(title, text, link=None, kind="record", note=""):
    """kind is guide, exact (a guide that is quoted word for word), person, own (a student's own record), course or record. The note is always shown under an answer that relies on it."""
    return {"title": title, "text": text, "link": link, "kind": kind, "note": note}


def guides(role):
    """Every '## ' section of the .md files in the knowledge folder. A comment under the heading says who it is for."""
    allowed = {"everyone", role} | ({"staff"} if role in {"admin", "faculty"} else set())
    found = []
    for path in sorted(KNOWLEDGE.glob("*.md")):
        for section in re.split(r"^## ", path.read_text(encoding="utf-8"), flags=re.M)[1:]:
            title, _, body = section.partition("\n")
            settings = dict(re.findall(r"(for|link|kind):\s*([^;\s]+)", "".join(re.findall(r"<!--(.*?)-->", body))))
            # A section without a "for" is shown to staff only, which is the safer mistake.
            if settings.get("for", "staff") in allowed:
                found.append(document(title.strip(), re.sub(r"<!--.*?-->", "", body, flags=re.S).strip(), settings.get("link"), settings.get("kind", "guide")))
    return found


def listed(items):
    more = len(items) - LIST_LIMIT
    return "; ".join(items[:LIST_LIMIT]) + (f"; and {more} more" if more > 0 else "") if items else "none"


def build(db, user):
    staff = user.role in {"admin", "faculty"}
    departments = db.query(models.Department).all()
    courses = {row.id: row for row in db.query(models.Course).options(joinedload(models.Course.department)) if row.code}
    faculty = {row.id: row for row in db.query(models.Faculty).options(joinedload(models.Faculty.department))}
    teachers, enrolled = defaultdict(list), defaultdict(set)
    for row in db.query(models.CourseFaculty):
        if row.faculty_id in faculty:
            teachers[row.course_id].append(faculty[row.faculty_id].name)

    def own(query, column):
        return query if staff else query.filter(column == (user.student.id if user.student else -1))

    students = {row.id: row for row in own(db.query(models.Student).options(joinedload(models.Student.department)), models.Student.id)}
    for row in own(db.query(models.Enrollment), models.Enrollment.student_id):
        enrolled[row.course_id].add(row.student_id)
    attended = func.sum(case((models.AttendanceRecord.status != "Absent", 1), else_=0))
    attendance = {
        (student_id, course_id): (int(present), total)
        for student_id, course_id, present, total in own(
            db.query(models.AttendanceRecord.student_id, models.AttendanceRecord.course_id, attended, func.count()), models.AttendanceRecord.student_id
        ).group_by(models.AttendanceRecord.student_id, models.AttendanceRecord.course_id)
    }
    marks = defaultdict(list)
    for mark in own(db.query(models.MarkEntry), models.MarkEntry.student_id):
        marks[mark.student_id, mark.course_id].append(mark)

    found = guides(user.role)
    found.append(document("Departments", "The college has these departments: " + listed([f"{row.name} ({row.code})" for row in departments]) + ".", "/courses"))
    found.append(document("All courses", f"The college has {len(courses)} courses: " + listed([f"{row.code} {row.title}" for row in courses.values()]) + ".", "/courses"))
    found.append(document("All faculty members", f"The college has {len(faculty)} faculty members: " + listed([f"{row.name}, {row.designation}, {row.department.code}" for row in faculty.values()]) + ".", "/faculty"))
    for member in faculty.values():
        taught = [f"{course.code} {course.title}" for course in courses.values() if member.name in teachers[course.id]]
        found.append(document(member.name, f"{member.name} is a faculty member. Designation: {member.designation}. Department: {member.department.name} ({member.department.code}). Teaches: {listed(taught)}.", "/faculty", "person"))

    # Per student
    overall, averages = {}, {}
    for student in students.values():
        lines, points = [], []
        present = total = 0
        for course in courses.values():
            key = student.id, course.id
            if student.id not in enrolled[course.id] and key not in attendance and not marks[key]:
                continue
            came, classes = attendance.get(key, (0, 0))
            present, total = present + came, total + classes
            result = course_result(marks[key])
            if result["points"] is not None:
                points.append(result["points"])
            exams = ", ".join(f"{mark.exam_type} {mark.score:g} out of {mark.total:g}" for mark in marks[key]) or "no marks yet"
            score = f"{result['percent']:g}%, grade {result['grade']}, {'passing' if result['points'] else 'failing'} (the pass mark is {risk.PASS_PERCENT}%)" if result["grade"] else "no grade yet"
            lines.append(f"{course.code} {course.title}, taught by {listed(teachers[course.id])}: attendance {f'{100 * came / classes:.0f}% ({came} of {classes} classes)' if classes else 'not recorded'}; marks: {exams}; result {score}.")
        if total:
            overall[student.id] = 100 * present / total
        if points:
            averages[student.id] = sum(points) / len(points)
        text = (
            f"{student.name}, register number {student.register_number}, is a student in {student.department.name} ({student.department.code}), year {student.year}, section {student.section}. "
            f"Overall attendance: {f'{overall[student.id]:.0f}%' if total else 'not recorded'}. Grade point average: {f'{averages[student.id]:.2f} out of 10' if points else 'none yet'}.\n" + "\n".join(lines)
        )
        title = student.name if staff else f"Your record: {student.name}"
        found.append(document(title, text, f"/students/{student.id}/report" if staff else "/report", "person" if staff else "own"))

    for course in courses.values():
        text = f"{course.code} {course.title} is a course in {course.department.name}. Taught by: {listed(teachers[course.id])}."
        if staff:
            members = enrolled[course.id]
            came = [attendance[student_id, course.id] for student_id in members if (student_id, course.id) in attendance]
            scores = [result["percent"] for student_id in members if (result := course_result(marks[student_id, course.id]))["percent"] is not None]
            text += f" Enrolled students: {len(members)}."
            if came:
                text += f" Average attendance of the whole class: {100 * sum(row[0] for row in came) / sum(row[1] for row in came):.0f}%."
            if scores:
                text += f" Average mark of the whole class: {sum(scores) / len(scores):.0f}%."
            text += " Students: " + listed(sorted(students[student_id].name for student_id in members if student_id in students)) + "."
        elif user.student:
            text += " You are enrolled in this course." if enrolled[course.id] else " You are not enrolled in this course."
        found.append(document(f"Course {course.code} {course.title}", text, "/courses", "course"))
    if not staff:
        return found

    # Lists and totals, worked out here because a language model counts and compares badly.
    named = lambda student_id: f"{students[student_id].name} ({students[student_id].department.code})"
    sizes = {row.id: [student for student in students.values() if student.department_id == row.id] for row in departments}
    found.append(document("College totals", f"Number of students: {len(students)}. Number of faculty members: {len(faculty)}. Number of courses: {len(courses)}. Number of departments: {len(departments)}. Students by department: " + listed([f"{row.name} {len(sizes[row.id])}" for row in departments]) + ".", "/"))
    low = sorted((student_id for student_id, share in overall.items() if share < LOW_ATTENDANCE), key=overall.get)
    found.append(document("Low attendance, all departments", f"Students with overall attendance below {LOW_ATTENDANCE}%: {len(low)}. Lowest first: " + listed([f"{named(student_id)} {overall[student_id]:.0f}%" for student_id in low]) + ".", "/"))
    ranked = sorted(averages, key=averages.get, reverse=True)
    found.append(document("Top students by grade point average", "Best results, highest grade point average first: " + "; ".join(f"{named(student_id)} {averages[student_id]:.2f}" for student_id in ranked[:10]) + ".", "/students"))
    for department in departments:
        members = sizes[department.id]
        if not members:
            continue
        ids = {student.id for student in members}
        found.append(document(f"Students in {department.name} ({department.code})", f"{department.name} ({department.code}) has {len(members)} students: " + listed([f"{student.name}, year {student.year}" for student in members]) + ".", "/students"))
        found.append(document(f"Low attendance in {department.name} ({department.code})", f"{department.name} ({department.code}) students with overall attendance below {LOW_ATTENDANCE}%: " + listed([f"{students[student_id].name} {overall[student_id]:.0f}%" for student_id in low if student_id in ids]) + ".", "/"))

    model = risk.load_model()
    warnings = []
    for row in risk.collect(db):
        if row["features"] and row["final"] is None and row["student_id"] in students and row["course_id"] in courses:
            guess = risk.predict(model, row["features"])
            if guess["level"] != "Low":
                warnings.append((guess["chance"], f"{named(row['student_id'])} in {courses[row['course_id']].code}: {guess['level']} risk, {guess['chance']:.0%} chance of failing"))
    warnings.sort(reverse=True)
    note = "This prediction comes from a demo model that learned from simulated students. Do not use it for real decisions." if model["source"] == "simulated" else ""
    found.append(document("Students at risk of failing the final exam", "Predicted by the student risk model, highest first: " + listed([text for _, text in warnings]) + ".", "/risk", note=note))
    return found
