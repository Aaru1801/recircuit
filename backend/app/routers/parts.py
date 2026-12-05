"""Parametric parts: the snap-on mouse cradle (defaults, live mesh, STL, cardboard SVG)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from manifold3d import Error

from ..models import CradleDefaults, CradleParams, MeshResponse, PartRequest
from ..services.geometry.cradle import CradlePart, build_cradle, compute_layout
from ..services.geometry.guide import cradle_defaults
from ..services.geometry.mesh_io import binary_stl, is_closed_mesh, mesh_arrays
from ..services.geometry.template_svg import cardboard_template_svg

router = APIRouter()


def _build(req: PartRequest) -> CradlePart:
    try:
        return build_cradle(req.params, req.variant)
    except ValueError as exc:  # geometry that cannot exist, explained in plain words
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _attachment(content: bytes, media_type: str, filename: str) -> Response:
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/cradle/defaults", response_model=CradleDefaults)
def get_cradle_defaults() -> CradleDefaults:
    return cradle_defaults()


@router.post("/cradle/mesh", response_model=MeshResponse)
def cradle_mesh(req: PartRequest) -> MeshResponse:
    part = _build(req)
    verts, tris = mesh_arrays(part.manifold)
    x0, y0, z0, x1, y1, z1 = part.manifold.bounding_box()
    return MeshResponse(
        variant=req.variant,
        positions=verts.round(3).ravel().tolist(),
        indices=tris.ravel().tolist(),
        triangle_count=len(tris),
        bbox_min=[round(x0, 3), round(y0, 3), round(z0, 3)],
        bbox_max=[round(x1, 3), round(y1, 3), round(z1, 3)],
        volume_mm3=round(part.manifold.volume(), 1),
        watertight=part.manifold.status() == Error.NoError and is_closed_mesh(tris),
        derived=part.derived,
        warnings=part.warnings,
        params=req.params,
    )


@router.post("/cradle/stl")
def cradle_stl(req: PartRequest) -> Response:
    part = _build(req)
    # Export deck-down, ready to slice: turn it over about Y and rest the flat top on z = 0.
    printable = part.manifold.rotate((0.0, 180.0, 0.0)).translate((0.0, 0.0, part.layout.top))
    verts, tris = mesh_arrays(printable)
    header = (
        f"ReCircuit mouse cradle ({req.variant}), mm, deck-down print orientation, "
        f"cradle width {req.params.cradle_width:.1f}"
    )
    filename = f"recircuit-cradle-{req.variant}-{req.params.cradle_width:.1f}mm.stl"
    return _attachment(binary_stl(verts, tris, header), "model/stl", filename)


@router.post("/cradle/template.svg")
def cradle_template(params: CradleParams) -> Response:
    try:
        layout = compute_layout(params)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    svg = cardboard_template_svg(params, layout)
    filename = f"recircuit-cradle-cardboard-{params.cradle_width:.1f}mm.svg"
    return _attachment(svg.encode("utf-8"), "image/svg+xml", filename)
