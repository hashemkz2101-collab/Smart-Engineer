from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import sessionmaker

from app.config import LOCAL_ORIGINS, Settings
from app.modules.dxf_exchange.api import router as dxf
from app.modules.local_mode.api import router as local
from app.modules.project_core.api import router as projects
from app.modules.user_management.api import router as auth
from app.modules.user_management.mailer import build_mailer


def _create_engine(url: str):
    if not url.startswith("sqlite"):
        return create_engine(url, pool_pre_ping=True)
    # SQLite (desktop version): requests run in worker threads; foreign keys are off by default
    engine = create_engine(url, connect_args={"check_same_thread": False, "timeout": 15})

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_connection, _record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.close()

    return engine


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    app = FastAPI(title="Smart Engineer API", version="0.1.0")
    engine = _create_engine(settings.database_url)
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessions = sessionmaker(engine, expire_on_commit=False)
    app.state.mailer = build_mailer(settings)
    origins = list(settings.cors_origins) + (list(LOCAL_ORIGINS) if settings.local_mode else [])
    if origins:
        app.add_middleware(CORSMiddleware, allow_origins=origins,
                           allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])
    app.include_router(auth, prefix="/api/v1")
    app.include_router(projects, prefix="/api/v1")
    app.include_router(dxf, prefix="/api/v1")
    app.include_router(local, prefix="/api/v1")

    @app.get("/health")
    def health():
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "ok"}

    return app
