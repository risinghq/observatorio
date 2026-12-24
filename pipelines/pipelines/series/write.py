"""Write the map files. docs/series.md is the contract the web reads."""

import json
from collections.abc import Iterable
from datetime import date
from pathlib import Path
from typing import Any

from pipelines.series.homicides import Records
from pipelines.series.sidpol import slug


def month_axis(first: tuple[int, int], last: tuple[int, int]) -> list[str]:
    months = []
    year, month = first
    while (year, month) <= last:
        months.append(f"{year:04d}-{month:02d}")
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return months


def sidpol_files(
    counts: list[tuple[str, str, int, int, int]], built: date
) -> dict[str, dict[str, Any]]:
    """Return the index file and one file per modality, keyed by file name.

    Every modality shares the index's month axis, so a district's list holds
    one count per month and a zero where SIDPOL has no row.
    """
    if not counts:
        raise RuntimeError("SIDPOL returned no rows")
    first = min((y, m) for _, _, y, m, _ in counts)
    last = max((y, m) for _, _, y, m, _ in counts)
    months = month_axis(first, last)
    index = {month: i for i, month in enumerate(months)}

    by_modality: dict[str, dict[str, list[int]]] = {}
    for modality, ubigeo, year, month, reports in counts:
        rows = by_modality.setdefault(modality, {})
        rows.setdefault(ubigeo, [0] * len(months))[index[f"{year:04d}-{month:02d}"]] += reports

    out: dict[str, dict[str, Any]] = {}
    modalities = []
    for name, rows in by_modality.items():
        file = f"sidpol-{slug(name)}.json"
        out[file] = {"rows": rows}
        total = sum(sum(series) for series in rows.values())
        modalities.append({"name": name, "file": file, "total": total})
    modalities.sort(key=lambda m: -m["total"])
    out["sidpol.json"] = {
        "built": built.isoformat(),
        "months": months,
        "modalities": modalities,
    }
    return out


def population_file(population: dict[str, dict[int, int]], kept: set[str]) -> dict[str, Any]:
    """Return population per district as one list per district on a year axis.

    Districts the map does not draw are left out. A year before a district
    existed holds null.
    """
    years = sorted({y for by_year in population.values() for y in by_year})
    rows = {
        ubigeo: [by_year.get(y) for y in years]
        for ubigeo, by_year in sorted(population.items())
        if ubigeo in kept
    }
    return {"years": years, "rows": rows}


def _by_year(counts: Iterable[tuple[str, int, int]]) -> dict[str, Any]:
    """Return one count per year for each place, with a zero where there is none."""
    counts = list(counts)
    years = list(range(min(y for _, y, _ in counts), max(y for _, y, _ in counts) + 1))
    rows: dict[str, list[int]] = {}
    for place, year, n in sorted(counts):
        rows.setdefault(place, [0] * len(years))[year - years[0]] += n
    return {"years": years, "rows": rows}


def homicides_file(
    committee: list[tuple[str, int, int]], records: Records, built: date
) -> dict[str, Any]:
    deaths = ((place, year, n) for (place, year), n in records.counts.items())
    return {
        "built": built.isoformat(),
        "ceic": _by_year(committee),
        "sinadef": {**_by_year(deaths), "through": records.through},
    }


def write_json(out_dir: Path, files: dict[str, Any]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, payload in files.items():
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        (out_dir / name).write_text(text, encoding="utf-8")
