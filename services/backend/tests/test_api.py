"""API tests against a real PostgreSQL database that is migrated from empty."""
import os
from datetime import timedelta
from pathlib import Path

import pytest

URL = os.environ.get("SE_DATABASE_URL")
if not URL:
    pytest.skip("SE_DATABASE_URL is not set", allow_module_level=True)

from alembic import command  # noqa: E402
from alembic.autogenerate import compare_metadata  # noqa: E402
from alembic.config import Config  # noqa: E402
from alembic.migration import MigrationContext  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select, text, update  # noqa: E402

from app.config import Settings  # noqa: E402
from app.db import Base, now  # noqa: E402
from app.main import create_app  # noqa: E402
from app.modules.building_model.schema import default_layer  # noqa: E402
from app.modules.project_core.models import ProjectVersion  # noqa: E402
from app.modules.user_management.models import UserToken  # noqa: E402

BACKEND = Path(__file__).parents[1]
PASSWORD = "correct-horse-battery"


class FakeMailer:
    def __init__(self):
        self.sent = []

    def send_reset(self, email, token):
        self.sent.append((email, token))


@pytest.fixture(scope="session")
def app():
    config = Config(str(BACKEND / "alembic.ini"))
    command.upgrade(config, "head")
    command.downgrade(config, "base")  # test database only
    command.upgrade(config, "head")
    application = create_app(Settings(database_url=URL))
    yield application
    application.state.engine.dispose()


@pytest.fixture()
def client(app):
    with app.state.engine.begin() as conn:
        conn.execute(text(
            "TRUNCATE project_drafts, project_versions, projects, auth_attempts, user_tokens, users"))
    app.state.mailer = FakeMailer()
    with TestClient(app) as test_client:
        yield test_client


def register(client, email="a@example.com"):
    return client.post("/api/v1/auth/register",
                       json={"email": email, "password": PASSWORD, "display_name": "A"})


def login(client, email="a@example.com", password=PASSWORD):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


def auth(client, email="a@example.com"):
    register(client, email)
    return {"Authorization": f"Bearer {login(client, email).json()['access_token']}"}


def test_migrations_match_models(app):
    with app.state.engine.connect() as conn:
        assert compare_metadata(MigrationContext.configure(conn), Base.metadata) == []


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_register_login_logout(client):
    assert register(client).status_code == 201
    assert register(client, "A@Example.com").status_code == 409
    assert login(client, password="wrong").status_code == 401
    headers = {"Authorization": f"Bearer {login(client).json()['access_token']}"}
    assert client.get("/api/v1/auth/me", headers=headers).json()["email"] == "a@example.com"
    renamed = client.patch("/api/v1/auth/me", headers=headers, json={"display_name": "B"})
    assert renamed.json()["display_name"] == "B"
    assert client.post("/api/v1/auth/logout", headers=headers).status_code == 204
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_weak_password_is_refused(client):
    response = client.post("/api/v1/auth/register", json={
        "email": "a@example.com", "password": "short", "display_name": "A"})
    assert response.status_code == 422


def test_login_rate_limit(client):
    register(client)
    for _ in range(5):
        assert login(client, password="wrong").status_code == 401
    assert login(client).status_code == 429


def test_expired_session(app, client):
    headers = auth(client)
    with app.state.sessions() as db:
        db.execute(update(UserToken).values(expires_at=now() - timedelta(seconds=1)))
        db.commit()
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401


def test_password_reset(app, client):
    headers = auth(client)
    url = "/api/v1/auth/password-reset"
    unknown = client.post(f"{url}/request", json={"email": "nobody@example.com"})
    known = client.post(f"{url}/request", json={"email": "a@example.com"})
    assert (unknown.status_code, unknown.json()) == (known.status_code, known.json())
    [(email, token)] = app.state.mailer.sent
    assert email == "a@example.com"
    # a reset token is not a login token
    bad = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/v1/auth/me", headers=bad).status_code == 401
    body = {"token": token, "password": "a-brand-new-password"}
    assert client.post(f"{url}/confirm", json=body).status_code == 204
    assert client.post(f"{url}/confirm", json=body).status_code == 400
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    assert login(client).status_code == 401
    assert login(client, password="a-brand-new-password").status_code == 200


def test_reset_without_email_configuration(app, client):
    app.state.mailer = None
    response = client.post("/api/v1/auth/password-reset/request",
                           json={"email": "a@example.com"})
    assert response.status_code == 503


def model_with_site():
    return {
        "schemaVersion": 7, "units": "mm",
        "site": {"boundary": [{"x": 0, "y": 0}, {"x": 9000, "y": 0}, {"x": 0, "y": 9000}],
                 "northAngleDeg": 0},
        "levels": [{"id": "l0", "name": "همکف", "elevationMm": 0, "hidden": False, "locked": False}], "elements": [],
        "layers": [default_layer()],
        "drawings": [{"id": "d1", "type": "circle", "layerId": "layer-0", "levelId": None,
                      "locked": False, "center": {"x": 0, "y": 0}, "radiusMm": 500}],
        "axes": [{"id": "a1", "label": "A", "start": {"x": 0, "y": 0}, "end": {"x": 9000, "y": 0}}],
        "openings": [],
    }


def test_project_versions_and_restore(client):
    headers = auth(client)
    project = client.post("/api/v1/projects", headers=headers, json={"name": "خانه"}).json()
    base = f"/api/v1/projects/{project['id']}"
    saved = client.post(f"{base}/versions", headers=headers,
                        json={"base_version": 1, "model": model_with_site()})
    assert saved.status_code == 201 and saved.json()["current_version"] == 2
    assert client.get(base, headers=headers).json()["model"] == model_with_site()
    stale = client.post(f"{base}/versions", headers=headers,
                        json={"base_version": 1, "model": model_with_site()})
    assert stale.status_code == 409
    restored = client.post(f"{base}/versions/1/restore", headers=headers,
                           json={"base_version": 2})
    assert restored.json()["current_version"] == 3
    assert client.get(base, headers=headers).json()["model"]["site"]["boundary"] is None
    assert client.get(f"{base}/versions/2", headers=headers).json()["model"] == model_with_site()
    numbers = [v["number"] for v in client.get(f"{base}/versions", headers=headers).json()]
    assert numbers == [3, 2, 1]


def wall(approval="unapproved", end=3000):
    return {"id": "w1", "type": "wall", "levelId": "l0", "locked": False, "approval": approval,
            "start": {"x": 0, "y": 0}, "end": {"x": end, "y": 0}, "thicknessMm": 200, "heightMm": 2800}


def test_client_cannot_approve_a_wall(client):
    headers = auth(client)
    pid = client.post("/api/v1/projects", headers=headers, json={"name": "x"}).json()["id"]
    url = f"/api/v1/projects/{pid}/versions"

    def save(base, element):
        model = model_with_site()
        model["elements"] = [element]
        return client.post(url, headers=headers, json={"base_version": base, "model": model})

    refused = save(1, wall("approved"))
    assert refused.status_code == 422 and refused.json()["detail"]["code"] == "approval_not_allowed"
    assert client.get(f"/api/v1/projects/{pid}", headers=headers).json()["current_version"] == 1
    assert save(1, wall()).status_code == 201
    assert save(2, wall("approved")).status_code == 422  # flipping the flag is not allowed either


def opening(id="o1", wall_id="w1", offset=500):
    return {"id": id, "type": "door", "wallId": wall_id, "locked": False, "offsetMm": offset,
            "widthMm": 900, "heightMm": 2100, "sillMm": 0, "hinge": "start", "swing": "left"}


def test_openings_of_an_approved_wall_cannot_be_changed_by_a_client(app, client):
    headers = auth(client)
    pid = client.post("/api/v1/projects", headers=headers, json={"name": "x"}).json()["id"]
    url = f"/api/v1/projects/{pid}/versions"
    approved, other = wall("approved"), {**wall(), "id": "w2"}
    held = {**model_with_site(), "elements": [approved, other], "openings": [opening()]}
    with app.state.sessions() as db:  # approval itself is a separate server step that does not exist yet
        db.execute(update(ProjectVersion).values(model=held))
        db.commit()

    def save(base, openings):
        return client.post(url, headers=headers, json={"base_version": base,
                           "model": {**held, "openings": openings}})

    for openings in ([], [opening(offset=600)], [opening(), opening("o2", offset=1800)]):
        refused = save(1, openings)
        assert refused.status_code == 422 and refused.json()["detail"]["code"] == "approval_not_allowed"
    # the unapproved wall may get an opening; the approved wall's opening stays as it was
    assert save(1, [opening(), opening("o3", "w2", 300)]).status_code == 201


def test_invalid_model_is_not_saved(client):
    headers = auth(client)
    pid = client.post("/api/v1/projects", headers=headers, json={"name": "x"}).json()["id"]
    model = model_with_site()
    model["site"]["boundary"] = model["site"]["boundary"][:2]
    response = client.post(f"/api/v1/projects/{pid}/versions", headers=headers,
                           json={"base_version": 1, "model": model})
    assert response.status_code == 422
    assert response.json()["detail"]["errors"] == ["site_too_few_points"]
    assert client.get(f"/api/v1/projects/{pid}", headers=headers).json()["current_version"] == 1


def test_isolation_and_soft_delete(client):
    owner = auth(client)
    other = auth(client, "b@example.com")
    pid = client.post("/api/v1/projects", headers=owner, json={"name": "x"}).json()["id"]
    base = f"/api/v1/projects/{pid}"
    assert client.get(base).status_code == 401
    assert client.get("/api/v1/projects", headers=other).json() == []
    for response in (
        client.get(base, headers=other),
        client.patch(base, headers=other, json={"name": "y"}),
        client.delete(base, headers=other),
        client.post(f"{base}/undelete", headers=other),
        client.get(f"{base}/versions/1", headers=other),
        client.post(f"{base}/versions", headers=other,
                    json={"base_version": 1, "model": model_with_site()}),
    ):
        assert response.status_code == 404
    assert client.delete(base, headers=owner).status_code == 204
    assert client.get(base, headers=owner).status_code == 404
    deleted = client.get("/api/v1/projects?deleted=true", headers=owner).json()
    assert [p["id"] for p in deleted] == [pid]
    assert client.post(f"{base}/undelete", headers=owner).status_code == 200
    assert client.get(base, headers=owner).status_code == 200


def test_nul_characters_are_rejected(client):
    headers = auth(client)
    response = client.post("/api/v1/projects", headers=headers, json={"name": "a\x00b"})
    assert response.status_code == 422


def test_old_versions_are_upgraded_on_read_and_left_untouched(app, client):
    headers = auth(client)
    pid = client.post("/api/v1/projects", headers=headers, json={"name": "old"}).json()["id"]
    old = {"schemaVersion": 1, "units": "mm", "site": {"boundary": None, "northAngleDeg": None},
           "levels": [], "elements": []}
    with app.state.sessions() as db:
        db.execute(update(ProjectVersion).values(model=old))
        db.commit()
    base = f"/api/v1/projects/{pid}"
    assert client.get(base, headers=headers).json()["model"]["schemaVersion"] == 7
    assert client.get(f"{base}/versions/1", headers=headers).json()["model"]["drawings"] == []
    restored = client.post(f"{base}/versions/1/restore", headers=headers, json={"base_version": 1})
    assert restored.status_code == 201
    with app.state.sessions() as db:
        first = db.scalar(select(ProjectVersion.model).where(ProjectVersion.number == 1))
    assert first == old


def test_dxf_export_preview_and_save(client):
    headers = auth(client)
    created = client.post("/api/v1/projects", json={"name": "P"}, headers=headers).json()
    base = f"/api/v1/projects/{created['id']}"
    model = client.get(base, headers=headers).json()["model"]
    model["drawings"] = [{"id": "a", "type": "line", "layerId": "layer-0", "levelId": None,
                          "locked": False, "start": {"x": 0, "y": 0},
                          "end": {"x": 1000, "y": 0}}]
    client.post(f"{base}/versions", json={"base_version": 1, "model": model}, headers=headers)

    exported = client.get(f"{base}/export.dxf", headers=headers)
    assert exported.status_code == 200
    assert "attachment" in exported.headers["content-disposition"]

    preview = client.post(f"{base}/dxf/preview", content=exported.content, headers=headers)
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert (body["base_version"], body["report"]["imported"]) == (2, 1)
    assert len(body["model"]["drawings"]) == 2
    # a preview stores nothing
    assert client.get(base, headers=headers).json()["current_version"] == 2
    saved = client.post(f"{base}/versions", headers=headers,
                        json={"base_version": 2, "model": body["model"]})
    assert saved.status_code == 201


def test_dxf_endpoints_refuse_bad_requests(client, monkeypatch):
    headers = auth(client)
    created = client.post("/api/v1/projects", json={"name": "P"}, headers=headers).json()
    base = f"/api/v1/projects/{created['id']}"
    other = auth(client, "b@example.com")
    assert client.get(f"{base}/export.dxf", headers=other).status_code == 404
    assert client.post(f"{base}/dxf/preview", content=b"x", headers=other).status_code == 404
    assert client.get(f"{base}/export.dxf").status_code == 401
    assert client.post(f"{base}/dxf/preview", content=b"x").status_code == 401

    def refusal(content, query=""):
        response = client.post(f"{base}/dxf/preview{query}", content=content, headers=headers)
        return response.status_code, response.json()["detail"]

    assert refusal(b"") == (422, {"code": "empty_file"})
    assert refusal(b"no units here") == (422, {"code": "units_required"})
    assert refusal(b"garbage", "?units=mm") == (422, {"code": "invalid_dxf"})
    monkeypatch.setattr("app.modules.dxf_exchange.api.MAX_DXF_BYTES", 10)
    assert refusal(b"x" * 11) == (413, "file_too_large")


def test_draft_autosave_lifecycle(client):
    headers = auth(client)
    other = auth(client, "b@example.com")
    pid = client.post("/api/v1/projects", headers=headers, json={"name": "x"}).json()["id"]
    url = f"/api/v1/projects/{pid}/draft"
    versions = f"/api/v1/projects/{pid}/versions"
    assert client.get(url, headers=headers).status_code == 404
    drawn = model_with_site()
    saved = client.put(url, headers=headers, json={"base_version": 1, "model": drawn})
    assert saved.status_code == 200 and saved.json()["base_version"] == 1
    drawn["drawings"][0]["radiusMm"] = 700  # a second autosave replaces the first
    assert client.put(url, headers=headers, json={"base_version": 1, "model": drawn}).status_code == 200
    got = client.get(url, headers=headers).json()
    assert got["model"]["drawings"][0]["radiusMm"] == 700
    # a draft is not a version
    assert client.get(f"/api/v1/projects/{pid}", headers=headers).json()["current_version"] == 1
    assert [v["number"] for v in client.get(versions, headers=headers).json()] == [1]
    # refused: invalid model, a draft on an old version, someone else's project, a deleted project
    broken = model_with_site()
    broken["drawings"][0]["radiusMm"] = 0
    assert client.put(url, headers=headers, json={"base_version": 1, "model": broken}).status_code == 422
    stale = client.put(url, headers=headers, json={"base_version": 5, "model": drawn})
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "version_conflict"
    for response in (client.get(url, headers=other), client.delete(url, headers=other),
                     client.put(url, headers=other, json={"base_version": 1, "model": drawn})):
        assert response.status_code == 404
    assert client.get(url, headers=headers).status_code == 200  # untouched by the other user
    # saving a version removes the draft
    assert client.post(versions, headers=headers, json={"base_version": 1, "model": drawn}).status_code == 201
    assert client.get(url, headers=headers).status_code == 404
    # delete is idempotent
    client.put(url, headers=headers, json={"base_version": 2, "model": drawn})
    assert client.delete(url, headers=headers).status_code == 204
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get(url, headers=headers).status_code == 404
    client.put(url, headers=headers, json={"base_version": 2, "model": drawn})
    client.delete(f"/api/v1/projects/{pid}", headers=headers)
    assert client.get(url, headers=headers).status_code == 404
    assert client.put(url, headers=headers, json={"base_version": 2, "model": drawn}).status_code == 404
