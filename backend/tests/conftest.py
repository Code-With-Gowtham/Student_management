"""Every test runs against its own temporary SQLite database, never the real one."""
import os
import tempfile

# These must be set before the app is imported, because it connects on import.
_folder = tempfile.mkdtemp(prefix="vertex-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_folder}/test.db".replace("\\", "/")
os.environ["ENVIRONMENT"] = "development"
os.environ["ADMIN_PASSWORD"] = "admin-test-password"
os.environ["SECRET_KEY"] = "test-secret"
os.environ["OLLAMA_URL"] = "http://127.0.0.1:9"  # nothing listens here, so tests never use a real AI model

import pytest
from fastapi.testclient import TestClient

from app import auth, login_limit
from app.database import Base, engine
from app.main import app, initialize_database


auth.pwd_context.update(bcrypt__rounds=4)  # fast hashing, for tests only


class Session:
    """A signed-in person: session.get("students"), session.post("marks", {...})."""

    def __init__(self, client, username, password):
        self.client = client
        response = client.post("/api/auth/login", json={"username": username, "password": password})
        assert response.status_code == 200, response.text
        self.use(response.json()["access_token"])

    def replace_temporary_password(self, temporary, password="my-own-password"):
        body = {"current_password": temporary, "new_password": password, "confirm_password": password}
        self.use(self.post("auth/change-password", body).json()["access_token"])
        self.password = password

    def use(self, token):
        self.headers = {"Authorization": f"Bearer {token}"}

    def request(self, method, path, body=None):
        return self.client.request(method, f"/api/{path}", json=body, headers=self.headers)

    def get(self, path):
        return self.request("GET", path)

    def post(self, path, body=None):
        return self.request("POST", path, body)

    def put(self, path, body):
        return self.request("PUT", path, body)

    def delete(self, path):
        return self.request("DELETE", path)


@pytest.fixture
def client():
    login_limit._failures.clear()
    Base.metadata.drop_all(engine)
    initialize_database()
    return TestClient(app)


@pytest.fixture
def admin(client):
    return Session(client, "admin", "admin-test-password")


@pytest.fixture
def roster():
    """Who is in course 1. New students and faculty from the fixtures below join it."""
    return {"student_ids": [], "faculty_ids": []}


@pytest.fixture
def add_student(client, admin, roster):
    def add(number, **changes):
        body = {"name": f"Student {number}", "register_number": f"R{number}", "email": f"s{number}@x.com", "department_id": 1, "year": 1, **changes}
        result = admin.post("students", body)
        assert result.status_code == 201, result.text
        data = result.json()
        session = Session(client, data["account"]["username"], data["account"]["temporary_password"])
        session.profile, session.account = data["student"], data["account"]
        session.replace_temporary_password(data["account"]["temporary_password"])
        roster["student_ids"].append(session.profile["id"])
        assert admin.put("courses/1/people", roster).status_code == 200
        return session
    return add


@pytest.fixture
def faculty(client, admin, roster):
    data = admin.post("faculty", {"name": "Ravi Kumar", "designation": "Lecturer", "department_id": 1}).json()
    session = Session(client, data["account"]["username"], data["account"]["temporary_password"])
    session.profile, session.account = data["faculty"], data["account"]
    session.replace_temporary_password(data["account"]["temporary_password"])
    roster["faculty_ids"].append(session.profile["id"])
    assert admin.put("courses/1/people", roster).status_code == 200
    return session
