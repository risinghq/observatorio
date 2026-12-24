"""District polygons from the IGN boundaries layer (IDEP geoportal)."""

import json
import re
from importlib.resources import files
from typing import Any

from pipelines.series.sidpol import slug

IGN_URL = (
    "https://www.idep.gob.pe/geoportal/rest/services/"
    "DATOS_GEOESPACIALES/L%C3%8DMITES/FeatureServer/5/query"
)
PAGE_SIZE = 1000

# The server simplifies the outlines: 0.002 degrees is about 200 m, under
# the width of the smallest Lima district, and keeps the national file near
# 0.7 MB gzipped.
QUERY = {
    "where": "1=1",
    "outFields": "UBIGEO,NOMBDIST,NOMBPROV,NOMBDEP",
    "returnGeometry": "true",
    "outSR": "4326",
    "maxAllowableOffset": "0.002",
    "geometryPrecision": "4",
    "orderByFields": "OBJECTID",
    "resultRecordCount": str(PAGE_SIZE),
    "f": "geojson",
}


PARTICLES = {"de", "del", "la", "las", "los", "el", "y", "e"}


def display_name(name: str) -> str:
    """Write an IGN name, stored in capitals, the way a place name is read.

    Particles stay lower case after the first word: "SAN JUAN DE LURIGANCHO"
    becomes "San Juan de Lurigancho", "EL PORVENIR" stays "El Porvenir".
    """

    def word(m: re.Match[str]) -> str:
        w = m.group(0).lower()
        return w if m.start() > 0 and w in PARTICLES else w.capitalize()

    return re.sub(r"\w+", word, name.strip())


def page_params(offset: int) -> dict[str, str]:
    return {**QUERY, "resultOffset": str(offset)}


def department_codes(collection: dict[str, Any]) -> dict[str, str]:
    """Return the two-digit code of each department by the slug of its name."""
    return {
        slug(f["properties"]["departamento"]): f["properties"]["ubigeo"][:2]
        for f in collection["features"]
    }


def _patch() -> dict[str, Any]:
    """Polygons for districts the IGN layer stores without geometry.

    040101 (Arequipa) and 040126 (Yanahuara) come back empty. The patch holds
    the same IGN boundaries from OCHA's COD-AB release.
    """
    text = files("pipelines.series").joinpath("district_patch.geojson").read_text("utf-8")
    return {f["properties"]["ubigeo"]: f["geometry"] for f in json.loads(text)["features"]}


def build_districts(features: list[dict[str, Any]]) -> dict[str, Any]:
    """Return the map's FeatureCollection with Spanish property names.

    Raises when a district has no geometry and the patch has none either, so
    a new gap in the IGN layer stops the build instead of leaving a hole.
    """
    patch = _patch()
    out = []
    missing = []
    for feature in features:
        props = feature.get("properties") or {}
        ubigeo = str(props["UBIGEO"]).zfill(6)
        geometry = feature.get("geometry")
        if not geometry or not geometry.get("coordinates"):
            geometry = patch.get(ubigeo)
        if geometry is None:
            missing.append(ubigeo)
            continue
        out.append(
            {
                "type": "Feature",
                "properties": {
                    "ubigeo": ubigeo,
                    "nombre": display_name(props["NOMBDIST"]),
                    "provincia": display_name(props["NOMBPROV"]),
                    "departamento": display_name(props["NOMBDEP"]),
                },
                "geometry": geometry,
            }
        )
    if missing:
        raise RuntimeError("districts without geometry: " + ", ".join(sorted(missing)))
    return {"type": "FeatureCollection", "features": out}
