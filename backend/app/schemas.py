from datetime import date, datetime
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, StringConstraints, model_validator

# Text that must not be blank. The ...Out classes use plain str, so older blank rows can still be listed and fixed.
Required = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class TokenData(BaseModel):
    username: Optional[str] = None
    role: Optional[str] = None


class UserLogin(BaseModel):
    username: str
    password: str


class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str


class UserSummary(BaseModel):
    id: int
    username: str
    email: str
    role: str

    class Config:
        from_attributes = True


class CurrentUser(UserSummary):
    name: Optional[str] = None
    student_id: Optional[int] = None
    must_change_password: bool = False


class DepartmentCreate(BaseModel):
    name: Required
    code: Required


class DepartmentOut(DepartmentCreate):
    id: int
    name: str
    code: str

    class Config:
        from_attributes = True


class CourseCreate(BaseModel):
    code: Required
    title: Required
    department_id: int


class CourseOut(CourseCreate):
    id: int
    code: str
    title: str
    faculty_ids: list[int] = []
    student_count: int = 0
    can_manage: bool = False

    class Config:
        from_attributes = True


class CoursePeople(BaseModel):
    student_ids: list[int]
    faculty_ids: list[int]


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(..., max_length=2000)


class Question(BaseModel):
    question: Required = Field(..., max_length=500)
    history: list[ChatTurn] = Field(default=[], max_length=10)


class ImportRow(BaseModel):
    line: Optional[int] = None  # row number in the spreadsheet, for error messages
    name: str = ""
    register_number: str = ""
    email: str = ""
    department: str = ""
    year: str = ""
    section: str = ""
    courses: str = ""


class StudentImport(BaseModel):
    rows: list[ImportRow] = Field(..., min_length=1, max_length=1000)
    check_only: bool = False


class StudentDetails(BaseModel):
    name: Required
    register_number: Required
    email: Required
    phone: Optional[str] = None
    department_id: int
    year: int = Field(..., ge=1, le=8)
    section: str = "A"
    address: Optional[str] = None


class StudentCreate(StudentDetails):
    user_id: Optional[int] = None


class StudentOut(StudentCreate):
    id: int
    name: str
    register_number: str
    email: str
    year: int  # no range check, so older out-of-range rows can still be listed
    created_at: Optional[datetime] = None
    department: Optional[DepartmentOut] = None
    user: Optional[UserSummary] = None

    class Config:
        from_attributes = True


class FacultyDetails(BaseModel):
    name: Required
    designation: Required
    department_id: int


class FacultyCreate(FacultyDetails):
    user_id: Optional[int] = None


class FacultyOut(FacultyCreate):
    id: int
    name: str
    designation: str
    department: Optional[DepartmentOut] = None
    user: Optional[UserSummary] = None

    class Config:
        from_attributes = True


class AttendanceCreate(BaseModel):
    student_id: int
    course_id: int
    date: date
    status: Literal["Present", "Absent", "Late"]
    notes: Optional[str] = None


class AttendanceOut(AttendanceCreate):
    id: int

    class Config:
        from_attributes = True


class MarkDetails(BaseModel):
    exam_type: str
    score: float = Field(..., ge=0, allow_inf_nan=False)
    total: float = Field(100.0, gt=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def score_within_total(self):
        if self.score > self.total:
            raise ValueError("Score cannot be greater than total")
        return self


class MarkCreate(MarkDetails):
    student_id: int
    course_id: int


class MarkOut(MarkCreate):
    id: int
    created_at: datetime

    class Config:
        from_attributes = True


class DashboardData(BaseModel):
    count_students: int
    count_faculty: int
    count_departments: int
    count_courses: int
    recent_attendance: list[AttendanceOut]
    recent_marks: list[MarkOut]
    students: list[StudentOut]
