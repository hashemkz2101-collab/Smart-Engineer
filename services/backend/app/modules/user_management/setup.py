"""First-run activation of the desktop edition: the one local account is created here.

The account is stored like any other (the login identifier is `username@local.invalid`), so
sign-in, sessions and rate limiting need no special case."""
import re

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db

from .api import NO_NUL, ProfileOut, _profile
from .models import User
from .security import hash_password

router = APIRouter(prefix="/setup", tags=["setup"])

LOCAL_EMAIL_DOMAIN = "local.invalid"
_USERNAME = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")


class SetupStatus(BaseModel):
    mode: str
    needs_setup: bool


class SetupIn(BaseModel):
    username: str = Field(max_length=32)
    display_name: str | None = Field(default=None, max_length=100, pattern=NO_NUL)
    password: str = Field(min_length=10, max_length=200)

    @field_validator("username")
    @classmethod
    def valid_username(cls, v: str) -> str:
        v = v.strip()
        if not _USERNAME.match(v):
            raise ValueError("invalid username")
        return v.lower()


def _count(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(User))


@router.get("/status", response_model=SetupStatus)
def status(request: Request, db: Session = Depends(get_db)):
    desktop = request.app.state.settings.desktop
    return {"mode": "desktop" if desktop else "server",
            "needs_setup": desktop and _count(db) == 0}


@router.post("", status_code=201, response_model=ProfileOut)
def activate(body: SetupIn, request: Request, db: Session = Depends(get_db)):
    if not request.app.state.settings.desktop:
        raise HTTPException(403, "setup_not_available")
    if _count(db) > 0:
        raise HTTPException(409, "already_set_up")
    user = User(email=f"{body.username}@{LOCAL_EMAIL_DOMAIN}",
                display_name=body.display_name or body.username,
                password_hash=hash_password(body.password))
    db.add(user)
    db.commit()
    return _profile(user)
