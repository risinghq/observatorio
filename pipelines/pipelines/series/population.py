"""District population from INEI's projections at June 30 of each year."""

import re
from pathlib import Path

from python_calamine import load_workbook

WORKBOOK_URL = (
    "https://cdn.www.gob.pe/uploads/document/file/8261096/"
    "6894980-peru-poblacion-total-proyectada-al-30-de-junio-de-cada-ano"
    "-segun-departamento-provincia-y-distrito-2018-2026.xlsx"
)

_DISTRICT = re.compile(r"\d{4}(?!00)\d{2}")


def _year(value: object) -> int | None:
    if isinstance(value, float) and value.is_integer() and 1900 <= value <= 2100:
        return int(value)
    return None


def read_population(path: Path) -> dict[str, dict[int, int]]:
    return population_rows(load_workbook(str(path)).get_sheet_by_index(0).to_python())


def population_rows(rows: list[list[object]]) -> dict[str, dict[int, int]]:
    """Return ubigeo -> year -> population for every district row.

    The year header is the first row with two or more year numbers. Codes
    ending in 00 are departments, provinces or the Peru total. A district
    created after a year holds text in that year's cell, which is skipped.
    """
    years: dict[int, int] = {}
    start = 0
    for i, row in enumerate(rows):
        found = {col: y for col, v in enumerate(row) if (y := _year(v)) is not None}
        if len(found) >= 2:
            years, start = found, i + 1
            break
    if not years:
        raise RuntimeError("the population workbook has no year header row")

    out: dict[str, dict[int, int]] = {}
    for row in rows[start:]:
        code = str(row[0]).strip() if row else ""
        if not _DISTRICT.fullmatch(code):
            continue
        for col, year in years.items():
            value = row[col] if col < len(row) else None
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                out.setdefault(code, {})[year] = int(value)
    return out
