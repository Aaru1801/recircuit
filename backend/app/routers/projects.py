"""Project recommendations (mounted at /api): POST /api/recommendations."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from .. import db
from ..catalog import Catalog, current_catalog
from ..models import RecommendationRequest, RecommendationResponse
from ..services.recommend import recommend
from ..services.reverse import is_known_city

router = APIRouter()


@router.post("/recommendations", response_model=RecommendationResponse)
def recommendations(
    body: RecommendationRequest, catalog: Annotated[Catalog, Depends(current_catalog)]
) -> RecommendationResponse:
    if not is_known_city(body.city):
        raise HTTPException(status_code=404, detail="ReCircuit only has city data for Oakville so far.")
    return recommend(catalog, db.list_items(), body.constraints)
