"""Desktop (Windows) version: one local user, created at first start.

Setup and login use a username; internally the username is stored as the account's email
(`<username>@local.app`) so that the ordinary session and project code is shared.
"""
import re

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.modules.user_management.api import LoginIn, SessionOut, login
from app.modules.user_management.models import User
from app.modules.user_management.security import hash_password

router = APIRouter(prefix="/local", tags=["local"])

DOMAIN = "local.app"
_USERNAME = re.compile(r"^[a-z0-9][a-z0-9_.-]{2,31}$")
MIN_PASSWORD = 8


class StatusOut(BaseModel):
    local_mode: bool
    setup_required: bool


class SetupIn(BaseModel):
    username: str = Field(max_length=32)
    password: str = Field(min_length=MIN_PASSWORD, max_length=200)
    display_name: str | None = Field(default=None, max_length=100, pattern=r"^[^\x00]*$")

    @field_validator("username")
    @classmethod
    def normalise(cls, v: str) -> str:
        v = v.strip().lower()
        if not _USERNAME.match(v):
            raise ValueError("invalid username")
        return v


class LocalLoginIn(BaseModel):
    username: str = Field(max_length=32)
    password: str = Field(max_length=200)


def _require_local(request: Request) -> None:
    if not request.app.state.settings.local_mode:
        raise HTTPException(404, "not_found")


@router.get("/status", response_model=StatusOut)
def status(request: Request, db: Session = Depends(get_db)):
    if not request.app.state.settings.local_mode:
        return {"local_mode": False, "setup_required": False}
    users = db.scalar(select(func.count()).select_from(User))
    return {"local_mode": True, "setup_required": users == 0}


@router.post("/setup", status_code=201, response_model=SessionOut)
def setup(body: SetupIn, request: Request, db: Session = Depends(get_db)):
    """First-start activation: creates the only user. Refused once any user exists."""
    _require_local(request)
    if db.scalar(select(func.count()).select_from(User)):
        raise HTTPException(409, "already_set_up")
    email = f"{body.username}@{DOMAIN}"
    db.add(User(email=email, display_name=body.display_name or body.username,
                password_hash=hash_password(body.password)))
    db.commit()
    return login(LoginIn(email=email, password=body.password), request, db)


@router.post("/login", response_model=SessionOut)
def local_login(body: LocalLoginIn, request: Request, db: Session = Depends(get_db)):
    _require_local(request)
    username = body.username.strip().lower()
    return login(LoginIn(email=f"{username}@{DOMAIN}", password=body.password), request, db)
