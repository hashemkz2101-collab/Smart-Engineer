"""Desktop mode on SQLite: migrated from empty, first-start setup, login, projects."""
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from app.config import Settings
from app.local_server import migrate, resource_dir
from app.main import create_app
from app.modules.building_model.schema import default_layer  # noqa: F401

PASSWORD = "local-pass-123"


@pytest.fixture()
def client(tmp_path):
    url = f"sqlite:///{(tmp_path / 'test.db').as_posix()}"
    migrate(url)
    app = create_app(Settings(database_url=url, local_mode=True))
    with TestClient(app) as test_client:
        yield test_client
    app.state.engine.dispose()


def setup(client, username="Hashem", password=PASSWORD):
    return client.post("/api/v1/local/setup", json={"username": username, "password": password})


def test_first_start_requires_setup(client):
    assert client.get("/api/v1/local/status").json() == {"local_mode": True, "setup_required": True}
    assert client.get("/api/v1/auth/me").status_code == 401


def test_setup_creates_the_only_user_and_signs_in(client):
    r = setup(client)
    assert r.status_code == 201
    token = r.json()["access_token"]
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}).json()
    assert me["display_name"] == "hashem"
    assert client.get("/api/v1/local/status").json()["setup_required"] is False


def test_setup_only_works_once(client):
    assert setup(client).status_code == 201
    r = setup(client, username="other")
    assert r.status_code == 409 and r.json()["detail"] == "already_set_up"


def test_weak_input_is_rejected(client):
    assert setup(client, password="short").status_code == 422
    assert setup(client, username="a b").status_code == 422
    assert setup(client, username="ab").status_code == 422
    assert client.get("/api/v1/local/status").json()["setup_required"] is True


def test_login_with_username(client):
    setup(client)
    assert client.post("/api/v1/local/login",
                       json={"username": " HASHEM ", "password": PASSWORD}).status_code == 200
    bad = client.post("/api/v1/local/login", json={"username": "hashem", "password": "wrong-one"})
    assert bad.status_code == 401 and bad.json()["detail"] == "invalid_credentials"


def test_login_is_rate_limited(client):
    setup(client)
    for _ in range(5):
        client.post("/api/v1/local/login", json={"username": "hashem", "password": "wrong-one"})
    r = client.post("/api/v1/local/login", json={"username": "hashem", "password": PASSWORD})
    assert r.status_code == 429


def test_registration_is_disabled(client):
    r = client.post("/api/v1/auth/register", json={
        "email": "a@example.com", "password": "correct-horse-battery", "display_name": "A"})
    assert r.status_code == 403


def test_projects_work_on_sqlite(client):
    token = setup(client).json()["access_token"]
    auth = {"Authorization": f"Bearer {token}"}
    created = client.post("/api/v1/projects", json={"name": "خانه"}, headers=auth)
    assert created.status_code == 201
    pid = created.json()["id"]
    assert [p["id"] for p in client.get("/api/v1/projects", headers=auth).json()] == [pid]
    detail = client.get(f"/api/v1/projects/{pid}", headers=auth).json()
    saved = client.post(f"/api/v1/projects/{pid}/versions", headers=auth,
                        json={"base_version": 1, "model": detail["model"]})
    assert saved.status_code == 201 and saved.json()["current_version"] == 2
    assert client.put(f"/api/v1/projects/{pid}/draft", headers=auth,
                      json={"base_version": 2, "model": detail["model"]}).status_code == 200
    assert client.delete(f"/api/v1/projects/{pid}", headers=auth).status_code == 204
    assert client.get("/api/v1/projects", headers=auth).json() == []


def test_data_survives_restart(tmp_path):
    url = f"sqlite:///{(tmp_path / 'keep.db').as_posix()}"
    migrate(url)
    first = create_app(Settings(database_url=url, local_mode=True))
    with TestClient(first) as c:
        setup(c)
    first.state.engine.dispose()
    migrate(url)  # a second start runs the migrations again without harm
    second = create_app(Settings(database_url=url, local_mode=True))
    with TestClient(second) as c:
        assert c.get("/api/v1/local/status").json()["setup_required"] is False
        assert c.post("/api/v1/local/login",
                      json={"username": "hashem", "password": PASSWORD}).status_code == 200
    second.state.engine.dispose()


def test_server_mode_has_no_local_login(tmp_path):
    url = f"sqlite:///{(tmp_path / 's.db').as_posix()}"
    migrate(url)
    app = create_app(Settings(database_url=url))
    with TestClient(app) as c:
        assert c.get("/api/v1/local/status").json() == {"local_mode": False, "setup_required": False}
        assert setup(c).status_code == 404
    app.state.engine.dispose()


def test_migrations_folder_is_found():
    assert (resource_dir() / "migrations" / "env.py").is_file()
    assert Config and command
