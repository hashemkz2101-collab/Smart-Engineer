import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.db import get_db, now
from app.modules.building_model.schema import (
    BuildingModel, check_model, empty_model, upgrade_model,
)
from app.modules.user_management.api import current_user
from app.modules.user_management.models import User

from .models import Project, ProjectDraft, ProjectVersion

router = APIRouter(prefix="/projects", tags=["projects"])


class NameIn(BaseModel):
    name: str = Field(min_length=1, max_length=200, pattern=r"^[^\x00]*$")


class ProjectSummary(BaseModel):
    id: str
    name: str
    current_version: int
    created_at: datetime
    updated_at: datetime


class ProjectDetail(ProjectSummary):
    model: BuildingModel


class VersionInfo(BaseModel):
    number: int
    created_at: datetime


class VersionDetail(VersionInfo):
    model: BuildingModel


class SaveIn(BaseModel):
    base_version: int = Field(ge=1)
    model: BuildingModel


class DraftOut(BaseModel):
    base_version: int
    model: BuildingModel
    updated_at: datetime


class RestoreIn(BaseModel):
    base_version: int = Field(ge=1)


def _owned(db: Session, project_id: uuid.UUID, user: User, lock: bool = False,
           include_deleted: bool = False) -> Project:
    query = select(Project).where(Project.id == project_id, Project.owner_id == user.id)
    if not include_deleted:
        query = query.where(Project.deleted_at.is_(None))
    if lock:
        query = query.with_for_update()
    project = db.scalar(query)
    if not project:
        # same answer for "missing" and "belongs to someone else"
        raise HTTPException(404, "project_not_found")
    return project


def _summary(p: Project) -> dict:
    return {"id": str(p.id), "name": p.name, "current_version": p.current_version,
            "created_at": p.created_at, "updated_at": p.updated_at}


def _version(db: Session, p: Project, number: int) -> ProjectVersion:
    row = db.get(ProjectVersion, (p.id, number))
    if not row:
        raise HTTPException(404, "version_not_found")
    return row


def _unearned_approvals(new: dict, current: dict) -> bool:
    """A client may not approve a wall by itself: "approved" is only kept for a wall that the
    server already holds as approved with the same geometry. Approving is a separate step."""
    held = {e["id"]: e for e in current.get("elements", []) if e.get("approval") == "approved"}
    if any(e.get("approval") == "approved" and held.get(e["id"]) != e for e in new.get("elements", [])):
        return True
    # the doors and windows of an approved wall are part of what was approved: they may not change either
    approved = {e["id"] for e in new.get("elements", []) if e.get("approval") == "approved"}

    def openings_of(model: dict) -> list:
        return sorted((o for o in model.get("openings", []) if o.get("wallId") in approved),
                      key=lambda o: o["id"])
    return openings_of(new) != openings_of(current)


def _append(db: Session, p: Project, base_version: int, model: dict) -> dict:
    """Optimistic concurrency: a save based on an old version is refused, never merged silently."""
    if base_version != p.current_version:
        raise HTTPException(409, {"code": "version_conflict", "current_version": p.current_version})
    p.current_version += 1
    p.updated_at = now()
    db.execute(delete(ProjectDraft).where(ProjectDraft.project_id == p.id))  # the new version replaces it
    db.add(ProjectVersion(project_id=p.id, number=p.current_version, model=model))
    db.commit()
    return _summary(p)


@router.post("", status_code=201,
             response_model=ProjectSummary)
def create(body: NameIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    project = Project(id=uuid.uuid4(), owner_id=user.id, name=body.name, current_version=1)
    db.add(project)
    db.flush()
    db.add(ProjectVersion(project_id=project.id, number=1, model=empty_model()))
    db.commit()
    return _summary(project)


@router.get("",
             response_model=list[ProjectSummary])
def list_projects(deleted: bool = False, user: User = Depends(current_user),
                  db: Session = Depends(get_db)):
    condition = Project.deleted_at.is_not(None) if deleted else Project.deleted_at.is_(None)
    rows = db.scalars(select(Project).where(Project.owner_id == user.id, condition)
                      .order_by(Project.updated_at.desc()))
    return [_summary(p) for p in rows]


@router.get("/{project_id}",
             response_model=ProjectDetail)
def read(project_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _owned(db, project_id, user)
    return {**_summary(p), "model": upgrade_model(_version(db, p, p.current_version).model)}


@router.patch("/{project_id}",
             response_model=ProjectSummary)
def rename(project_id: uuid.UUID, body: NameIn, user: User = Depends(current_user),
           db: Session = Depends(get_db)):
    p = _owned(db, project_id, user, lock=True)
    p.name = body.name
    db.commit()
    return _summary(p)


@router.delete("/{project_id}", status_code=204)
def remove(project_id: uuid.UUID, user: User = Depends(current_user),
           db: Session = Depends(get_db)):
    _owned(db, project_id, user, lock=True).deleted_at = now()
    db.commit()
    return Response(status_code=204)


@router.post("/{project_id}/undelete",
             response_model=ProjectSummary)
def undelete(project_id: uuid.UUID, user: User = Depends(current_user),
             db: Session = Depends(get_db)):
    p = _owned(db, project_id, user, lock=True, include_deleted=True)
    p.deleted_at = None
    db.commit()
    return _summary(p)


@router.post("/{project_id}/versions", status_code=201,
             response_model=ProjectSummary)
def save(project_id: uuid.UUID, body: SaveIn, user: User = Depends(current_user),
         db: Session = Depends(get_db)):
    errors = check_model(body.model)
    if errors:
        raise HTTPException(422, {"code": "invalid_model", "errors": errors})
    p = _owned(db, project_id, user, lock=True)
    new = body.model.model_dump(mode="json")
    if _unearned_approvals(new, _version(db, p, p.current_version).model):
        raise HTTPException(422, {"code": "approval_not_allowed"})
    return _append(db, p, body.base_version, new)


@router.get("/{project_id}/versions",
             response_model=list[VersionInfo])
def versions(project_id: uuid.UUID, user: User = Depends(current_user),
             db: Session = Depends(get_db)):
    p = _owned(db, project_id, user)
    rows = db.execute(select(ProjectVersion.number, ProjectVersion.created_at)
                      .where(ProjectVersion.project_id == p.id)
                      .order_by(ProjectVersion.number.desc()))
    return [{"number": n, "created_at": c} for n, c in rows]


@router.get("/{project_id}/versions/{number}",
             response_model=VersionDetail)
def read_version(project_id: uuid.UUID, number: int, user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    p = _owned(db, project_id, user)
    row = _version(db, p, number)
    return {"number": row.number, "created_at": row.created_at,
            "model": upgrade_model(row.model)}


@router.post("/{project_id}/versions/{number}/restore", status_code=201,
             response_model=ProjectSummary)
def restore(project_id: uuid.UUID, number: int, body: RestoreIn,
            user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Restoring adds a new version; history is never rewritten."""
    p = _owned(db, project_id, user, lock=True)
    return _append(db, p, body.base_version, upgrade_model(_version(db, p, number).model))


@router.put("/{project_id}/draft", response_model=DraftOut)
def put_draft(project_id: uuid.UUID, body: SaveIn, user: User = Depends(current_user),
              db: Session = Depends(get_db)):
    """Autosave. The model is checked like a save, but no version is created. A draft that is not
    based on the current version is refused: the project has moved on and must be reopened."""
    errors = check_model(body.model)
    if errors:
        raise HTTPException(422, {"code": "invalid_model", "errors": errors})
    p = _owned(db, project_id, user, lock=True)
    if body.base_version != p.current_version:
        raise HTTPException(409, {"code": "version_conflict", "current_version": p.current_version})
    draft = db.get(ProjectDraft, p.id) or ProjectDraft(project_id=p.id)
    draft.base_version, draft.updated_at = body.base_version, now()
    draft.model = body.model.model_dump(mode="json")
    db.add(draft)
    db.commit()
    return {"base_version": draft.base_version, "model": upgrade_model(draft.model),
            "updated_at": draft.updated_at}


@router.get("/{project_id}/draft", response_model=DraftOut)
def read_draft(project_id: uuid.UUID, user: User = Depends(current_user),
               db: Session = Depends(get_db)):
    p = _owned(db, project_id, user)
    draft = db.get(ProjectDraft, p.id)
    if not draft or draft.base_version != p.current_version:
        raise HTTPException(404, "draft_not_found")
    return {"base_version": draft.base_version, "model": upgrade_model(draft.model),
            "updated_at": draft.updated_at}


@router.delete("/{project_id}/draft", status_code=204)
def delete_draft(project_id: uuid.UUID, user: User = Depends(current_user),
                 db: Session = Depends(get_db)):
    p = _owned(db, project_id, user, lock=True)
    db.execute(delete(ProjectDraft).where(ProjectDraft.project_id == p.id))
    db.commit()
    return Response(status_code=204)
