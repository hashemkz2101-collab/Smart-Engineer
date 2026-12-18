import re
from datetime import datetime, timedelta

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_db, now

from .models import AuthAttempt, User, UserToken
from .security import hash_password, new_token, token_hash, verify_password

router = APIRouter(prefix="/auth", tags=["auth"])
bearer = HTTPBearer(auto_error=False)

LOGIN_LIMIT, RESET_LIMIT = 5, 3
LOGIN_WINDOW, RESET_WINDOW = timedelta(minutes=15), timedelta(hours=1)
RESET_LIFETIME = timedelta(minutes=30)
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
# compared against when the account does not exist, to keep response time similar
_DUMMY_HASH = hash_password("not-a-real-password")


class EmailIn(BaseModel):
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def normalise(cls, v: str) -> str:
        v = v.strip().lower()
        if not _EMAIL.match(v):
            raise ValueError("invalid email")
        return v


NO_NUL = r"^[^\x00]*$"  # PostgreSQL cannot store NUL characters in text


class ProfileOut(BaseModel):
    id: str
    email: str
    display_name: str


class SessionOut(BaseModel):
    access_token: str
    token_type: str
    expires_at: datetime


class AcceptedOut(BaseModel):
    status: str


class RegisterIn(EmailIn):
    password: str = Field(min_length=10, max_length=200)
    display_name: str = Field(min_length=1, max_length=100, pattern=NO_NUL)


class LoginIn(EmailIn):
    password: str = Field(max_length=200)


class ResetIn(BaseModel):
    token: str = Field(max_length=200)
    password: str = Field(min_length=10, max_length=200)


class ProfileIn(BaseModel):
    display_name: str = Field(min_length=1, max_length=100, pattern=NO_NUL)


def _profile(u: User) -> dict:
    return {"id": str(u.id), "email": u.email, "display_name": u.display_name}


def _limit(db: Session, email: str, kind: str, limit: int, window: timedelta) -> None:
    count = db.scalar(select(func.count()).select_from(AuthAttempt).where(
        AuthAttempt.email == email, AuthAttempt.kind == kind,
        AuthAttempt.created_at > now() - window))
    if count >= limit:
        raise HTTPException(429, "too_many_attempts")


def current_token(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> UserToken:
    if credentials:
        row = db.get(UserToken, token_hash(credentials.credentials))
        if row and row.purpose == "session" and row.expires_at > now():
            return row
    raise HTTPException(401, "not_authenticated", headers={"WWW-Authenticate": "Bearer"})


def current_user(token: UserToken = Depends(current_token), db: Session = Depends(get_db)) -> User:
    return db.get(User, token.user_id)


@router.post("/register", status_code=201, response_model=ProfileOut)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    if request.app.state.settings.local_mode:
        raise HTTPException(403, "disabled_in_local_mode")  # the desktop version has one user
    user = User(email=body.email, display_name=body.display_name,
                password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        raise HTTPException(409, "email_already_registered") from None
    return _profile(user)


@router.post("/login", response_model=SessionOut)
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    _limit(db, body.email, "login", LOGIN_LIMIT, LOGIN_WINDOW)
    user = db.scalar(select(User).where(User.email == body.email))
    valid = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)
    if not (user and valid):
        db.add(AuthAttempt(email=body.email, kind="login"))
        db.commit()
        raise HTTPException(401, "invalid_credentials")
    token = new_token()
    expires = now() + timedelta(days=request.app.state.settings.session_days)
    db.add(UserToken(token_hash=token_hash(token), user_id=user.id, purpose="session",
                     expires_at=expires))
    db.execute(delete(AuthAttempt).where(AuthAttempt.email == body.email,
                                         AuthAttempt.kind == "login"))
    db.commit()
    return {"access_token": token, "token_type": "bearer", "expires_at": expires}


@router.post("/logout", status_code=204)
def logout(token: UserToken = Depends(current_token), db: Session = Depends(get_db)):
    db.delete(token)
    db.commit()
    return Response(status_code=204)


@router.get("/me", response_model=ProfileOut)
def me(user: User = Depends(current_user)):
    return _profile(user)


@router.patch("/me", response_model=ProfileOut)
def update_me(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.display_name = body.display_name
    db.commit()
    return _profile(user)


@router.post("/password-reset/request", status_code=202, response_model=AcceptedOut)
def request_reset(body: EmailIn, request: Request, tasks: BackgroundTasks,
                  db: Session = Depends(get_db)):
    mailer = request.app.state.mailer
    if mailer is None:
        raise HTTPException(503, "email_not_configured")
    _limit(db, body.email, "reset", RESET_LIMIT, RESET_WINDOW)
    db.add(AuthAttempt(email=body.email, kind="reset"))
    user = db.scalar(select(User).where(User.email == body.email))
    if user:
        token = new_token()
        db.add(UserToken(token_hash=token_hash(token), user_id=user.id, purpose="reset",
                         expires_at=now() + RESET_LIFETIME))
        tasks.add_task(mailer.send_reset, user.email, token)
    db.commit()
    # identical answer whether or not the account exists
    return {"status": "accepted"}


@router.post("/password-reset/confirm", status_code=204)
def confirm_reset(body: ResetIn, db: Session = Depends(get_db)):
    row = db.get(UserToken, token_hash(body.token), with_for_update=True)
    if not row or row.purpose != "reset" or row.expires_at <= now():
        raise HTTPException(400, "invalid_or_expired_token")
    user = db.get(User, row.user_id)
    user.password_hash = hash_password(body.password)
    # ends every session and invalidates every other reset token
    db.execute(delete(UserToken).where(UserToken.user_id == user.id))
    db.execute(delete(AuthAttempt).where(AuthAttempt.email == user.email))
    db.commit()
    return Response(status_code=204)
