from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.modules.dxf_exchange.api import router as dxf
from app.modules.project_core.api import router as projects
from app.modules.user_management.api import router as auth
from app.modules.user_management.mailer import build_mailer


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    app = FastAPI(title="Smart Engineer API", version="0.1.0")
    engine = create_engine(settings.database_url, pool_pre_ping=True)
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessions = sessionmaker(engine, expire_on_commit=False)
    app.state.mailer = build_mailer(settings)
    if settings.cors_origins:
        app.add_middleware(CORSMiddleware, allow_origins=list(settings.cors_origins),
                           allow_methods=["*"], allow_headers=["Authorization", "Content-Type"])
    app.include_router(auth, prefix="/api/v1")
    app.include_router(projects, prefix="/api/v1")
    app.include_router(dxf, prefix="/api/v1")

    @app.get("/health")
    def health():
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "ok"}

    return app
