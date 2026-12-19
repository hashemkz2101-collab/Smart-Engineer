"""Settings come from environment variables only; no secret is stored in the repository."""
import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Settings:
    database_url: str
    cors_origins: tuple[str, ...] = ()
    session_days: int = 14
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = field(default=None, repr=False)
    mail_from: str | None = None
    reset_url: str | None = None  # web page that receives ?token=
    mode: str = "server"  # "desktop": single local user, SQLite, closed registration

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ.get
        url = env("SE_DATABASE_URL")
        if not url:
            raise RuntimeError("SE_DATABASE_URL is required")
        return cls(
            database_url=url,
            cors_origins=tuple(o.strip() for o in env("SE_CORS_ORIGINS", "").split(",") if o.strip()),
            session_days=int(env("SE_SESSION_DAYS", "14")),
            smtp_host=env("SE_SMTP_HOST") or None,
            smtp_port=int(env("SE_SMTP_PORT", "587")),
            smtp_user=env("SE_SMTP_USER"),
            smtp_password=env("SE_SMTP_PASSWORD"),
            mail_from=env("SE_MAIL_FROM") or None,
            reset_url=env("SE_RESET_URL") or None,
            mode=env("SE_MODE", "server"),
        )

    @property
    def desktop(self) -> bool:
        return self.mode == "desktop"
