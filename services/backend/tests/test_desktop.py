"""Desktop edition on a temporary SQLite file: migrations, activation, login, projects."""
import pytest

pytest.importorskip("sqlalchemy")
from fastapi.testclient import TestClient  # noqa: E402

from app import desktop  # noqa: E402
from app.config import Settings  # noqa: E402
from app.main import create_app  # noqa: E402

PASSWORD = "local-password-1"


@pytest.fixture()
def client(tmp_path):
    url = desktop.sqlite_url(tmp_path / "t.db")
    desktop.migrate(url)
    app = create_app(Settings(database_url=url, mode="desktop"))
    with TestClient(app) as c:
        yield c


def activate(c, username="Hashem"):
    return c.post("/api/v1/setup", json={"username": username, "password": PASSWORD})


def test_status_before_and_after_activation(client):
    assert client.get("/api/v1/setup/status").json() == {"mode": "desktop", "needs_setup": True}
    assert activate(client).status_code == 201
    assert client.get("/api/v1/setup/status").json()["needs_setup"] is False


def test_activation_works_once_only(client):
    assert activate(client).status_code == 201
    assert activate(client, "other").status_code == 409


def test_activation_validates_input(client):
    assert client.post("/api/v1/setup", json={"username": "a b", "password": PASSWORD}
                       ).status_code == 422
    assert client.post("/api/v1/setup", json={"username": "abc", "password": "short"}
                       ).status_code == 422


def test_registration_is_closed(client):
    r = client.post("/api/v1/auth/register", json={
        "email": "x@y.zz", "password": PASSWORD, "display_name": "x"})
    assert r.status_code == 403 and r.json()["detail"] == "registration_closed"


def test_login_projects_and_persistence(client, tmp_path):
    activate(client)
    bad = client.post("/api/v1/auth/login", json={
        "email": "hashem@local.invalid", "password": "wrong-password-1"})
    assert bad.status_code == 401
    token = client.post("/api/v1/auth/login", json={
        "email": "hashem@local.invalid", "password": PASSWORD}).json()["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    me = client.get("/api/v1/auth/me", headers=h).json()
    assert me["display_name"] == "Hashem"
    made = client.post("/api/v1/projects", json={"name": "Test"}, headers=h)
    assert made.status_code == 201
    listed = client.get("/api/v1/projects", headers=h).json()
    assert [p["name"] for p in listed] == ["Test"]
    # a second app instance on the same file sees the same data (state survives a restart)
    again = TestClient(create_app(Settings(
        database_url=desktop.sqlite_url(tmp_path / "t.db"), mode="desktop")))
    assert again.get("/api/v1/setup/status").json()["needs_setup"] is False
    assert again.get("/api/v1/projects", headers=h).json()[0]["name"] == "Test"


def test_setup_refused_in_server_mode(tmp_path):
    url = desktop.sqlite_url(tmp_path / "s.db")
    desktop.migrate(url)
    c = TestClient(create_app(Settings(database_url=url)))
    assert c.get("/api/v1/setup/status").json() == {"mode": "server", "needs_setup": False}
    assert activate(c).status_code == 403


def test_timestamps_are_timezone_aware(client):
    activate(client)
    token = client.post("/api/v1/auth/login", json={
        "email": "hashem@local.invalid", "password": PASSWORD}).json()
    assert token["expires_at"].endswith(("Z", "+00:00"))
