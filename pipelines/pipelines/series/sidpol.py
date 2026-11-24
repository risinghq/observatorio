"""Police reports (SIDPOL) per district, month and modality.

MININTER publishes one CSV per registration year on datosabiertos.gob.pe and
revises past counts, so every build reads every year again. A report is not a
crime: the counts say what the police registered, by registration month.
"""

import re
import unicodedata
from pathlib import Path
from typing import Any

import duckdb

CATALOG_URL = "https://www.datosabiertos.gob.pe/api/3/action/package_show"
DATASET_ID = "denuncias-policiales-registradas-nivel-nacional-mininter"

_YEAR_NAME = re.compile(r"denuncias policiales\s*-\s*(\d{4})\s*$")


def yearly_csv_urls(catalog: dict[str, Any]) -> dict[int, str]:
    """Map each registration year to its CSV URL in a CKAN package_show reply.

    The resource names read "DataSet - Denuncias Policiales - 2025"; the
    dictionary and metadata resources are not CSV and are skipped.
    """
    result = catalog["result"]
    dataset = result[0] if isinstance(result, list) else result
    urls: dict[int, str] = {}
    for resource in dataset["resources"]:
        if str(resource.get("format", "")).lower().lstrip(".") != "csv":
            continue
        found = _YEAR_NAME.search(str(resource.get("name", "")).casefold())
        if found:
            urls[int(found[1])] = str(resource["url"])
    if not urls:
        raise RuntimeError(f"no yearly CSV in dataset {DATASET_ID}")
    return urls


def slug(name: str) -> str:
    """Return a file-safe slug: "Extorsión" becomes "extorsion"."""
    decomposed = unicodedata.normalize("NFKD", name.casefold())
    letters = "".join(c for c in decomposed if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "-", letters).strip("-")


def count_reports(csv_paths: list[Path]) -> list[tuple[str, str, int, int, int]]:
    """Return (modality, ubigeo, year, month, reports) rows summed over the files."""
    con = duckdb.connect()
    rows = con.execute(
        """
        SELECT trim(P_MODALIDADES) AS modality,
               lpad(trim(UBIGEO_HECHO), 6, '0') AS ubigeo,
               CAST(ANIO_REGISTRO AS INTEGER) AS year,
               CAST(MES_REGISTRO AS INTEGER) AS month,
               CAST(SUM(CAST(cantidad AS INTEGER)) AS INTEGER) AS reports
        FROM read_csv(?, header = true, all_varchar = true, union_by_name = true)
        GROUP BY ALL
        ORDER BY modality, ubigeo, year, month
        """,
        [[str(p) for p in csv_paths]],
    ).fetchall()
    con.close()
    return [(str(m), str(u), int(y), int(mo), int(r)) for m, u, y, mo, r in rows]
