"""DXF export of a saved project and import preview. Neither endpoint changes stored data."""
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.modules.building_model.schema import BuildingModel, upgrade_model
from app.modules.project_core.api import _owned, _version
from app.modules.user_management.api import current_user
from app.modules.user_management.models import User

from .convert import (
    DxfError, declared_insunits, import_primitives, model_to_primitives, resolve_units,
)
from .dxf_io import read_dxf, write_dxf

MAX_DXF_BYTES = 5 * 1024 * 1024

router = APIRouter(prefix="/projects", tags=["dxf"])


class DxfReport(BaseModel):
    units: str
    units_source: str
    imported: int
    axes_added: int
    skipped: dict[str, int]
    notes: dict[str, int]
    layers_added: list[str]
    bounds_mm: list[int]


class DxfPreview(BaseModel):
    """The proposed model. The client saves it with the normal save request after review."""
    base_version: int
    model: BuildingModel
    report: DxfReport


def _current(db: Session, project_id: uuid.UUID, user: User) -> tuple[int, BuildingModel]:
    project = _owned(db, project_id, user)
    row = _version(db, project, project.current_version)
    return row.number, BuildingModel.model_validate(upgrade_model(row.model))


@router.get("/{project_id}/export.dxf", response_class=Response,
            responses={200: {"content": {"application/dxf": {}}}})
def export_dxf(project_id: uuid.UUID, user: User = Depends(current_user),
               db: Session = Depends(get_db)):
    number, model = _current(db, project_id, user)
    data = write_dxf(*model_to_primitives(model))
    name = f"project-{project_id}-v{number}.dxf"
    return Response(data, media_type="application/dxf",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


async def dxf_body(request: Request, user: User = Depends(current_user)) -> bytes:
    """Reads the upload only for a signed-in user and stops at the size limit."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_DXF_BYTES:
            raise HTTPException(413, "file_too_large")
    if not data:
        raise HTTPException(422, {"code": "empty_file"})
    return bytes(data)


@router.post("/{project_id}/dxf/preview", response_model=DxfPreview,
             openapi_extra={"requestBody": {"required": True, "content": {
                 "application/dxf": {"schema": {"type": "string", "format": "binary"}}}}})
def preview_dxf(project_id: uuid.UUID, units: str | None = Query(None, max_length=10),
                level: str | None = Query(None, max_length=100),
                user: User = Depends(current_user), data: bytes = Depends(dxf_body),
                db: Session = Depends(get_db)):
    number, model = _current(db, project_id, user)
    try:
        unit, source = resolve_units(declared_insunits(data), units)
        layers, primitives = read_dxf(data, unit)
        merged, report = import_primitives(model, layers, primitives, unit, level_id=level)
    except DxfError as error:
        raise HTTPException(422, {"code": error.code}) from None
    return {"base_version": number, "model": merged,
            "report": {"units": unit, "units_source": source, **report}}
