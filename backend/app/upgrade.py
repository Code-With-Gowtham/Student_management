"""Brings a database made by an earlier version up to date without losing data."""
from sqlalchemy import inspect, text

from . import models
from .database import Base


def upgrade_database(engine):
    tables = inspect(engine).get_table_names()
    if "users" in tables and "must_change_password" not in {column["name"] for column in inspect(engine).get_columns("users")}:
        with engine.begin() as connection:
            connection.execute(text("ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE"))

    Base.metadata.create_all(bind=engine)

    if "students" in tables and "enrollments" not in tables:
        # Students who already have attendance or marks in a course must have been taking it.
        with engine.begin() as connection:
            pairs = set()
            for model in (models.AttendanceRecord, models.MarkEntry):
                table = model.__table__
                pairs |= {tuple(row) for row in connection.execute(table.select().with_only_columns(table.c.student_id, table.c.course_id).distinct())}
            if pairs:
                connection.execute(models.Enrollment.__table__.insert(), [{"student_id": student, "course_id": course} for student, course in sorted(pairs)])
