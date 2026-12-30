"""The grading scale: lowest percentage, grade and grade points. Change it here to match your college."""

SCALE = [(90, "O", 10), (80, "A+", 9), (70, "A", 8), (60, "B+", 7), (50, "B", 6), (40, "C", 5), (0, "F", 0)]


def grade_for(percent: float):
    return next((grade, points) for lowest, grade, points in SCALE if percent >= lowest)


def course_result(marks):
    """Combine every exam in one course: total scored out of total possible."""
    possible = sum(mark.total for mark in marks)
    if possible <= 0:
        return {"percent": None, "grade": None, "points": None}
    percent = round(sum(mark.score for mark in marks) / possible * 100, 1)
    grade, points = grade_for(percent)
    return {"percent": percent, "grade": grade, "points": points}
