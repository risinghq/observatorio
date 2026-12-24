"""Build the map files: uv run python -m pipelines.series OUT_DIR.

Each source is downloaded unless a local copy is given, so a Base without
network can rebuild from files carried in.
"""

import argparse
import json
import tempfile
from datetime import date
from pathlib import Path
from typing import Any

import httpx

from pipelines.series import (
    USER_AGENT,
    districts,
    homicides,
    population,
    shifts,
    sidpol,
    write,
)


def download(client: httpx.Client, url: str, dest: Path) -> Path:
    print(f"descargando {url}")
    with client.stream("GET", url) as response:
        response.raise_for_status()
        with dest.open("wb") as fh:
            for chunk in response.iter_bytes():
                fh.write(chunk)
    return dest


def fetch_catalog(client: httpx.Client, dataset: str) -> dict[str, Any]:
    response = client.get(sidpol.CATALOG_URL, params={"id": dataset})
    response.raise_for_status()
    return response.json()


def fetch_sidpol(client: httpx.Client, work: Path) -> list[Path]:
    urls = sidpol.yearly_csv_urls(fetch_catalog(client, sidpol.DATASET_ID))
    return [
        download(client, url, work / f"sidpol-{year}.csv") for year, url in sorted(urls.items())
    ]


def fetch_records(client: httpx.Client, departments: dict[str, str]) -> homicides.Records:
    """Count the death records as they arrive, so no row reaches the disk."""
    url = homicides.records_url(fetch_catalog(client, homicides.RECORDS_DATASET))
    print(f"contando {url}")
    with client.stream("GET", url) as response:
        response.raise_for_status()
        return homicides.count_records(response.iter_lines(), departments)


def fetch_districts(client: httpx.Client) -> list[dict[str, Any]]:
    features: list[dict[str, Any]] = []
    while True:
        response = client.get(districts.IGN_URL, params=districts.page_params(len(features)))
        response.raise_for_status()
        page = response.json()
        if "error" in page:
            raise RuntimeError(f"IGN: {page['error']}")
        features.extend(page["features"])
        if len(page["features"]) < districts.PAGE_SIZE:
            return features


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, help="carpeta de salida")
    parser.add_argument("--sidpol", type=Path, help="carpeta con los CSV anuales de SIDPOL")
    parser.add_argument("--population", type=Path, help="libro xlsx de población del INEI")
    parser.add_argument("--districts", type=Path, help="GeoJSON de distritos del IGN")
    parser.add_argument("--ceic", type=Path, help="CSV de indicadores con los homicidios del CEIC")
    parser.add_argument("--sinadef", type=Path, help="CSV de defunciones del SINADEF")
    parser.add_argument(
        "--no-shifts", action="store_true", help="sin la serie por turno (pide la capa en línea)"
    )
    args = parser.parse_args()

    with (
        tempfile.TemporaryDirectory() as tmp,
        httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=120) as client,
    ):
        work = Path(tmp)
        csvs = sorted(args.sidpol.glob("*.csv")) if args.sidpol else fetch_sidpol(client, work)
        xlsx = args.population or download(client, population.WORKBOOK_URL, work / "pob.xlsx")
        raw = (
            json.loads(args.districts.read_text("utf-8"))["features"]
            if args.districts
            else fetch_districts(client)
        )
        collection = districts.build_districts(raw)
        counts = sidpol.count_reports(csvs)
        people = population.read_population(xlsx)
        cells = [] if args.no_shifts else shifts.fetch_cells(client, list(shifts.MODALITIES))

        indicators = args.ceic or download(
            client,
            homicides.committee_url(fetch_catalog(client, homicides.COMMITTEE_DATASET)),
            work / "indicadores.csv",
        )
        committee = homicides.count_committee(indicators)
        departments = districts.department_codes(collection)
        if args.sinadef:
            with args.sinadef.open(encoding="utf-8") as lines:
                records = homicides.count_records(lines, departments)
        else:
            records = fetch_records(client, departments)

    kept = {f["properties"]["ubigeo"] for f in collection["features"]}
    files: dict[str, Any] = {
        "districts.geojson": collection,
        "population.json": write.population_file(people, kept),
        **write.sidpol_files(counts, date.today()),
        "homicides.json": write.homicides_file(committee, records, date.today()),
        **(shifts.shift_files(cells, date.today()) if cells else {}),
    }
    write.write_json(args.out, files)
    unmapped = {u for _, u, *_ in counts} - kept
    if unmapped:
        print(f"aviso: {len(unmapped)} ubigeos de SIDPOL no están en el mapa del IGN")
    print(f"{len(files)} archivos en {args.out}")


if __name__ == "__main__":
    main()
