"""Police reports by shift (turno) from MININTER's live SIDPOL ArcGIS layer.

The yearly CSVs carry no time of day; the layer does, for the current span it
publishes. Only statistics queries are sent, so no row, coordinate or address
leaves the server. The layer's points are mostly police sector centroids that
MININTER filled in (docs/sources.md), which is one more reason to ask for counts.

Run alone: uv run python -m pipelines.series.shifts OUT_DIR [--modality NAME].
"""

import argparse
import time
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any
from urllib.robotparser import RobotFileParser

import httpx

from pipelines.series import USER_AGENT, write
from pipelines.series.sidpol import slug

SERVICE_URL = (
    "https://services6.arcgis.com/lMIZrqiJkpM748BR/arcgis/rest/services/"
    "SIDPOL_DELITOS_TOTAL/FeatureServer"
)
ROBOTS_URL = "https://services6.arcgis.com/robots.txt"

# The map's modality names come from the CSV's P_MODALIDADES. The layer has no
# such column, so each modality is the layer subtype that matched the CSV's
# 2026 totals within 10 % on 2026-11-25. "Otros" has no counterpart: the layer
# carries a selection of subtypes, not all of them.
MODALITIES = {
    "Extorsión": "subtipo_hecho = 'EXTORSION'",
    "Robo": "subtipo_hecho = 'ROBO'",
    "Hurto": "subtipo_hecho = 'HURTO'",
    "Estafa": "subtipo_hecho = 'ESTAFA Y OTRAS DEFRAUDACIONES'",
    "Secuestro": "subtipo_hecho = 'VIOLACION DE LA LIBERTAD PERSONAL'",
    "Violencia contra la mujer e integrantes": (
        "tipo_hecho = 'LEY DE VIOLENCIA CONTRA LA MUJER Y GRUPOS VULNERABLES'"
    ),
}

SHIFTS = ("madrugada", "mañana", "tarde", "noche")

# A smaller cell could single out the people behind a district's reports.
MIN_CELL = 5

GROUP = ("ubigeo_hecho_delito", "año_hecho", "mes_hecho", "turno_hecho")
UPLOAD_GROUP = ("fecha_actualizacion", "año_hecho", "mes_hecho")
PAGE_SIZE = 2000
DELAY = 1.0

Cell = tuple[str, str, int, int, str, int]
"""(modality, ubigeo, year, month, shift, reports)."""


def layer_url(service: dict[str, Any]) -> str:
    """Return the query URL of the service's one layer.

    MININTER renumbers the layer when it republishes (1 until 2026-10, 25
    after), so the id is read from the service instead of stored.
    """
    layers = service.get("layers", [])
    if len(layers) != 1:
        raise RuntimeError(f"SIDPOL layer: expected one layer, found {len(layers)}")
    return f"{SERVICE_URL}/{layers[0]['id']}/query"


def count_params(where: str, group: tuple[str, ...], offset: int = 0) -> dict[str, str]:
    return {
        "where": where,
        "groupByFieldsForStatistics": ",".join(group),
        "outStatistics": (
            '[{"statisticType":"count","onStatisticField":"OBJECTID","outStatisticFieldName":"n"}]'
        ),
        "orderByFields": ",".join(group),
        "returnGeometry": "false",
        "resultOffset": str(offset),
        "resultRecordCount": str(PAGE_SIZE),
        "f": "json",
    }


def cell_params(where: str, offset: int) -> dict[str, str]:
    return count_params(where, GROUP, offset) | {"havingClause": f"COUNT(OBJECTID) >= {MIN_CELL}"}


def repeated_uploads(features: list[dict[str, Any]]) -> list[str]:
    """Return the uploads whose count for every month equals an earlier upload's.

    MININTER adds reports in monthly uploads and can load one twice: the upload
    of 2026-12-02 is the one of 2026-11-02 again, report by report.
    """
    uploads: dict[str, list[tuple[int, int, int]]] = {}
    for feature in features:
        a = feature["attributes"]
        month = (int(a["año_hecho"]), int(a["mes_hecho"]), a["n"])
        uploads.setdefault(a["fecha_actualizacion"], []).append(month)

    kept: list[list[tuple[int, int, int]]] = []
    repeated = []
    for stamp, months in sorted(uploads.items()):
        if sorted(months) in kept:
            repeated.append(stamp)
        else:
            kept.append(sorted(months))
    return repeated


def without_uploads(where: str, stamps: list[str]) -> str:
    """Narrow a filter to the reports outside the given uploads."""
    if not stamps:
        return where
    times = [datetime.fromisoformat(s).astimezone(UTC) for s in stamps]
    listed = ", ".join(f"TIMESTAMP '{t:%Y-%m-%d %H:%M:%S}'" for t in times)
    return f"{where} AND fecha_actualizacion NOT IN ({listed})"


def read_cells(modality: str, features: list[dict[str, Any]]) -> list[Cell]:
    """Turn one page of grouped counts into cells, dropping any under MIN_CELL.

    The having clause already drops them on the server; the filter here keeps
    the rule if a server ignores the clause.
    """
    cells = []
    for feature in features:
        a = feature["attributes"]
        shift = str(a["turno_hecho"] or "").strip().lower()
        if shift not in SHIFTS:
            raise RuntimeError(f"SIDPOL layer: unknown shift {a['turno_hecho']!r}")
        if a["n"] < MIN_CELL or not a["ubigeo_hecho_delito"]:
            continue
        ubigeo = str(a["ubigeo_hecho_delito"]).strip().zfill(6)
        cells.append((modality, ubigeo, int(a["año_hecho"]), int(a["mes_hecho"]), shift, a["n"]))
    return cells


def shift_files(cells: list[Cell], built: date) -> dict[str, dict[str, Any]]:
    """Return the shift index and one file per modality, keyed by file name.

    A district's list holds one [madrugada, mañana, tarde, noche] entry per
    month of the index; a suppressed or empty cell is 0.
    """
    if not cells:
        raise RuntimeError("SIDPOL layer returned no cells")
    first = min((y, m) for _, _, y, m, _, _ in cells)
    last = max((y, m) for _, _, y, m, _, _ in cells)
    months = write.month_axis(first, last)
    at = {month: i for i, month in enumerate(months)}

    by_modality: dict[str, dict[str, list[list[int]]]] = {}
    for modality, ubigeo, year, month, shift, reports in cells:
        rows = by_modality.setdefault(modality, {})
        row = rows.setdefault(ubigeo, [[0] * len(SHIFTS) for _ in months])
        row[at[f"{year:04d}-{month:02d}"]][SHIFTS.index(shift)] += reports

    out: dict[str, dict[str, Any]] = {}
    modalities = []
    for name in MODALITIES:
        rows = by_modality.get(name)
        if not rows:
            continue
        file = f"turnos-{slug(name)}.json"
        out[file] = {"rows": rows}
        modalities.append({"name": name, "file": file})
    out["turnos.json"] = {
        "built": built.isoformat(),
        "months": months,
        "shifts": list(SHIFTS),
        "modalities": modalities,
    }
    return out


def check_robots(client: httpx.Client) -> None:
    """Obey robots.txt where the host has one.

    The ArcGIS host answers 403 "Invalid URL" for the path: it has none, which
    is not a ban.
    """
    response = client.get(ROBOTS_URL)
    if response.status_code == 429:
        raise RuntimeError(f"{ROBOTS_URL}: HTTP 429, the host asks to stop")
    if response.status_code != 200:
        return
    rules = RobotFileParser()
    rules.parse(response.text.splitlines())
    agent = client.headers.get("User-Agent", "*")
    if not rules.can_fetch(agent, SERVICE_URL):
        raise RuntimeError(f"{ROBOTS_URL} disallows {SERVICE_URL}")


def _json(response: httpx.Response) -> dict[str, Any]:
    response.raise_for_status()
    body = response.json()
    if "error" in body:
        raise RuntimeError(f"SIDPOL layer: {body['error']}")
    return dict(body)


def fetch_cells(client: httpx.Client, modalities: list[str]) -> list[Cell]:
    check_robots(client)
    url = layer_url(_json(client.get(SERVICE_URL, params={"f": "json"})))

    uploads = _json(client.post(url, data=count_params("1=1", UPLOAD_GROUP)))
    repeated = repeated_uploads(uploads["features"])
    if repeated:
        print(f"turnos: cargas repetidas que no se cuentan: {', '.join(repeated)}")

    cells: list[Cell] = []
    for modality in modalities:
        where = without_uploads(MODALITIES[modality], repeated)
        offset = 0
        kept = 0
        while True:
            time.sleep(DELAY)
            page = _json(client.post(url, data=cell_params(where, offset)))
            features = page.get("features", [])
            found = read_cells(modality, features)
            cells.extend(found)
            kept += len(found)
            offset += len(features)
            if len(features) < PAGE_SIZE and not page.get("exceededTransferLimit"):
                break
        print(f"turnos {modality}: {kept} de {offset} celdas con {MIN_CELL} denuncias o más")
    return cells


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, help="carpeta de salida")
    parser.add_argument(
        "--modality", action="append", choices=list(MODALITIES), help="solo esta modalidad"
    )
    args = parser.parse_args()
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=120) as client:
        cells = fetch_cells(client, args.modality or list(MODALITIES))
    files = shift_files(cells, date.today())
    write.write_json(args.out, files)
    index = files["turnos.json"]
    print(f"{len(cells)} celdas, {index['months'][0]} a {index['months'][-1]}, en {args.out}")


if __name__ == "__main__":
    main()
