"""Homicides by place and year, from the two official counts.

The interinstitutional committee (CEIC) counts by the place of the crime and
publishes years late. SINADEF, the death records, is months behind but knows
only the home of the dead. SINADEF has one row per person, so the build streams
it and keeps only the sums by department and year.
"""

import csv
from collections import Counter
from collections.abc import Iterable
from pathlib import Path
from typing import Any, NamedTuple

import duckdb

from pipelines.series.sidpol import slug

COMMITTEE_DATASET = "indicadores-de-seguridad-ciudadana-y-tendencias-territoriales-mininter"
RECORDS_DATASET = (
    "información-de-fallecidos-del-sistema-informático-nacional-de-defunciones-sinadef-ministerio"
)

COMMITTEE_NAME = "dataset-indicadores-para-planes-de-accion"
"""How the resource's name starts. The rest is the month of the release."""

_HOMICIDES = "30"
_PROVINCE = "2"


class Records(NamedTuple):
    counts: Counter[tuple[str, int]]
    """Homicides by department code and year."""
    through: str
    """The last day on file. The months before it still grow."""


def _csv_resources(catalog: dict[str, Any]) -> dict[str, str]:
    result = catalog["result"]
    dataset = result[0] if isinstance(result, list) else result
    return {
        slug(str(resource.get("name", ""))): str(resource["url"])
        for resource in dataset["resources"]
        if str(resource.get("format", "")).lower().lstrip(".") == "csv"
    }


def committee_url(catalog: dict[str, Any]) -> str:
    for name, url in _csv_resources(catalog).items():
        if name.startswith(COMMITTEE_NAME):
            return url
    raise RuntimeError(f"no indicators CSV in dataset {COMMITTEE_DATASET}")


def records_url(catalog: dict[str, Any]) -> str:
    """Return the newest file. Its name is the year, and it holds every year."""
    years = {name: url for name, url in _csv_resources(catalog).items() if name.isdigit()}
    if not years:
        raise RuntimeError(f"no yearly CSV in dataset {RECORDS_DATASET}")
    return years[max(years)]


def count_committee(csv_path: Path) -> list[tuple[str, int, int]]:
    """Return (province, year, homicides) rows. A province without any is left out."""
    con = duckdb.connect()
    rows = con.execute(
        """
        SELECT left(lpad(trim(UBIGEO_DASH), 6, '0'), 4) AS province,
               CAST(ANIO AS INTEGER) AS year,
               CAST(SUM(CAST(VALORES AS INTEGER)) AS INTEGER) AS homicides
        FROM read_csv(?, header = true, all_varchar = true)
        WHERE INDICADOR = ? AND FUENTE = 'CEIC' AND AMBITO = ?
        GROUP BY ALL
        ORDER BY province, year
        """,
        [str(csv_path), _HOMICIDES, _PROVINCE],
    ).fetchall()
    con.close()
    if not rows:
        raise RuntimeError("the indicators hold no CEIC homicides by province")
    return [(str(p), int(y), int(n)) for p, y, n in rows]


def count_records(lines: Iterable[str], departments: dict[str, str]) -> Records:
    """Count the homicides of the death records by the home of the dead.

    `departments` maps the slug of a name to its code. A home abroad or without
    a department is not counted.
    """
    # The file does not quote, so a quotation mark is part of a name.
    rows = csv.DictReader(lines, delimiter="|", quoting=csv.QUOTE_NONE)
    counts: Counter[tuple[str, int]] = Counter()
    through = ""
    for row in rows:
        day = row["FECHA"]
        through = max(through, day)
        if row["MUERTE VIOLENTA"] != "HOMICIDIO":
            continue
        home = slug(row["DEPARTAMENTO DOMICILIO"] or "").removeprefix("prov-const-del-")
        if home in departments:
            counts[departments[home], int(day[:4])] += 1
    if not counts:
        raise RuntimeError("SINADEF returned no homicides")
    return Records(counts, through)
