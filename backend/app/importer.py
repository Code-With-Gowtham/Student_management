"""Checks rows from a student spreadsheet before anything is saved."""
import re

from . import models


def check_rows(db, rows):
    """Return (ready, errors): student values with course ids, and messages that name the spreadsheet row."""
    departments = {row.code.lower(): row.id for row in db.query(models.Department)}
    courses = {row.code.lower(): row.id for row in db.query(models.Course)}
    taken = {number.lower() for (number,) in db.query(models.Student.register_number)}
    seen, ready, errors = set(), [], []

    for index, row in enumerate(rows):
        values = {field: value.strip() for field, value in row.model_dump(exclude={"line"}).items()}
        number, problems = values["register_number"].lower(), []
        if not 1 <= len(values["name"]) <= 120:
            problems.append("name is missing or too long")
        if not 1 <= len(number) <= 38:
            problems.append("register number is missing or too long")
        elif number in taken:
            problems.append(f"register number {values['register_number']} is already in use")
        elif number in seen:
            problems.append(f"register number {values['register_number']} appears twice")
        seen.add(number)
        if len(values["email"]) > 120 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", values["email"]):
            problems.append("email is not valid")
        if values["department"].lower() not in departments:
            problems.append(f"department code \"{values['department']}\" does not exist")
        if not re.fullmatch(r"[1-8]", values["year"]):
            problems.append("year must be 1 to 8")
        if len(values["section"]) > 10:
            problems.append("section is too long")
        codes = [code.strip().lower() for code in re.split(r"[;|,]", values["courses"]) if code.strip()]
        unknown = [code.upper() for code in codes if code not in courses]
        if unknown:
            problems.append(f"course {', '.join(unknown)} does not exist")

        if problems:
            errors.append({"line": row.line or index + 2, "message": "; ".join(problems)})
        else:
            ready.append({
                "name": values["name"], "register_number": values["register_number"], "email": values["email"],
                "department_id": departments[values["department"].lower()], "year": int(values["year"]),
                "section": values["section"] or "A", "course_ids": sorted({courses[code] for code in codes}),
            })
    return ready, errors
