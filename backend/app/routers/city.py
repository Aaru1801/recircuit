"""City API (mounted at /api/city): venues, sample needs and the reverse flow."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from ..catalog import Catalog, current_catalog
from ..models import CityData, NeedMatch, NeedMatchRequest, ReverseResult
from ..services.reverse import city_data, find_need, is_known_city, match_needs, need_collect

router = APIRouter()

CatalogDep = Annotated[Catalog, Depends(current_catalog)]


def _require_city(city_id: str) -> None:
    if not is_known_city(city_id):
        raise HTTPException(status_code=404, detail="ReCircuit only has city data for Oakville so far.")


@router.get("/{city_id}", response_model=CityData)
def get_city(city_id: str, catalog: CatalogDep) -> CityData:
    _require_city(city_id)
    return city_data(catalog)


@router.get("/{city_id}/needs/{need_id}/collect", response_model=ReverseResult)
def get_need_collect(city_id: str, need_id: str, catalog: CatalogDep) -> ReverseResult:
    _require_city(city_id)
    need = find_need(catalog, need_id)
    if need is None:
        raise HTTPException(status_code=404, detail="That community need doesn't exist.")
    return need_collect(catalog, need)


@router.post("/{city_id}/match-need", response_model=list[NeedMatch])
def post_match_need(city_id: str, body: NeedMatchRequest, catalog: CatalogDep) -> list[NeedMatch]:
    _require_city(city_id)
    return match_needs(catalog, body.text)
