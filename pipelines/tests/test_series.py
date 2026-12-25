from datetime import date
from pathlib import Path
from urllib.parse import parse_qs

import httpx
import pytest

from pipelines.series import districts, homicides, population, shifts, sidpol, write

HEADER = "ANIO_REGISTRO,MES_REGISTRO,DPTO_HECHO_NEW,PROV_HECHO,DIST_HECHO,UBIGEO_HECHO,P_MODALIDADES,cantidad\n"


def test_yearly_csv_urls_keeps_one_csv_per_year():
    catalog = {
        "result": {
            "resources": [
                {"format": "CSV", "name": "DataSet - Denuncias Policiales - 2025", "url": "a"},
                {"format": "csv", "name": "DataSet - Denuncias Policiales - 2018", "url": "b"},
                {
                    "format": "xlsx",
                    "name": "Diccionario de datos - Denuncias Policiales",
                    "url": "c",
                },
                {"format": "csv", "name": "Otro recurso", "url": "d"},
            ]
        }
    }
    assert sidpol.yearly_csv_urls(catalog) == {2025: "a", 2018: "b"}


def test_yearly_csv_urls_fails_when_the_catalog_changes_shape():
    catalog = {
        "result": {"resources": [{"format": "csv", "name": "Denuncias enero 2018 a mayo 2026"}]}
    }
    with pytest.raises(RuntimeError):
        sidpol.yearly_csv_urls(catalog)


def test_slug_drops_accents_and_spaces():
    assert sidpol.slug("Extorsión") == "extorsion"
    assert (
        sidpol.slug("Violencia contra la mujer e integrantes")
        == "violencia-contra-la-mujer-e-integrantes"
    )


def test_count_reports_sums_rows_across_years_and_pads_ubigeo(tmp_path: Path):
    (tmp_path / "2025.csv").write_text(
        HEADER
        + "2025,12,AMAZONAS,BAGUA,COPALLIN,10203,Extorsión,2\n"
        + "2025,12,AMAZONAS,BAGUA,COPALLIN,10203,Extorsión,3\n"
        + "2025,12,LIMA,LIMA,LIMA,150101,Robo,7\n",
        encoding="utf-8",
    )
    (tmp_path / "2026.csv").write_text(
        HEADER + "2026,2,AMAZONAS,BAGUA,COPALLIN,10203,Extorsión,1\n", encoding="utf-8"
    )
    rows = sidpol.count_reports(sorted(tmp_path.glob("*.csv")))
    assert rows == [
        ("Extorsión", "010203", 2025, 12, 5),
        ("Extorsión", "010203", 2026, 2, 1),
        ("Robo", "150101", 2025, 12, 7),
    ]


def test_sidpol_files_share_one_month_axis_with_zeros_for_gaps():
    counts = [
        ("Extorsión", "010203", 2025, 12, 5),
        ("Extorsión", "010203", 2026, 2, 1),
        ("Robo", "150101", 2025, 11, 7),
    ]
    files = write.sidpol_files(counts, date(2026, 11, 24))
    assert files["sidpol.json"] == {
        "built": "2026-11-24",
        "months": ["2025-11", "2025-12", "2026-01", "2026-02"],
        "modalities": [
            {"name": "Robo", "file": "sidpol-robo.json", "total": 7},
            {"name": "Extorsión", "file": "sidpol-extorsion.json", "total": 6},
        ],
    }
    assert files["sidpol-extorsion.json"] == {"rows": {"010203": [0, 5, 0, 1]}}
    assert files["sidpol-robo.json"] == {"rows": {"150101": [7, 0, 0, 0]}}


def test_population_rows_keep_districts_and_skip_years_before_creation():
    rows: list[list[object]] = [
        ["CUADRO Nº 01", "", ""],
        ["UBIGEO", "Departamento, provincia y distrito", "Población"],
        ["", "", 2025.0, 2026.0],
        ["000000", "PERÚ", 34350244.0, 34660114.0],
        ["010000", "AMAZONAS", 430251.0, 430305.0],
        ["010100", "CHACHAPOYAS", 65024.0, 65320.0],
        ["010101", "CHACHAPOYAS", 41843.0, 42342.0],
        ["160806", "SANTA ROSA DE LORETO", "Distrito creado en 2025", 1200.0],
        ["Fuente: Instituto Nacional de Estadística e Informática.", "", ""],
    ]
    assert population.population_rows(rows) == {
        "010101": {2025: 41843, 2026: 42342},
        "160806": {2026: 1200},
    }


def test_population_file_aligns_years_and_drops_unmapped_districts():
    people = {"010101": {2025: 10, 2026: 11}, "160806": {2026: 5}, "999999": {2026: 1}}
    assert write.population_file(people, {"010101", "160806"}) == {
        "years": [2025, 2026],
        "rows": {"010101": [10, 11], "160806": [None, 5]},
    }


def _feature(ubigeo: str, geometry: dict | None) -> dict:
    props = {"UBIGEO": ubigeo, "NOMBDIST": "D", "NOMBPROV": "P", "NOMBDEP": "AREQUIPA"}
    return {"type": "Feature", "properties": props, "geometry": geometry}


def test_build_districts_fills_empty_geometry_from_the_patch():
    square = {"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 0]]]}
    out = districts.build_districts([_feature("040101", None), _feature("40102", square)])
    by_code = {f["properties"]["ubigeo"]: f for f in out["features"]}
    assert set(by_code) == {"040101", "040102"}
    assert by_code["040101"]["geometry"]["coordinates"]
    assert by_code["040102"]["properties"] == {
        "ubigeo": "040102",
        "nombre": "D",
        "provincia": "P",
        "departamento": "Arequipa",
    }


def test_display_name_reads_like_a_place_name():
    assert districts.display_name("SAN JUAN DE LURIGANCHO") == "San Juan de Lurigancho"
    assert districts.display_name("EL PORVENIR") == "El Porvenir"
    assert districts.display_name("HUAY-HUAY") == "Huay-Huay"
    assert districts.display_name("QUISQUI (KICHKI)") == "Quisqui (Kichki)"
    assert districts.display_name("MAÑAZO") == "Mañazo"


def test_build_districts_stops_on_a_new_gap():
    with pytest.raises(RuntimeError, match="150101"):
        districts.build_districts([_feature("150101", None)])


def _group(ubigeo, year, month, shift, n):
    return {
        "attributes": {
            "ubigeo_hecho_delito": ubigeo,
            "año_hecho": year,
            "mes_hecho": month,
            "turno_hecho": shift,
            "n": n,
        }
    }


def test_read_cells_drops_small_cells_and_pads_ubigeo():
    features = [
        _group("150101", 2026, 3, "NOCHE", 12),
        _group("10101", 2026, 3, "Mañana", 5),
        _group("150102", 2026, 3, "tarde", 4),
        _group(None, 2026, 3, "tarde", 40),
    ]
    assert shifts.read_cells("Robo", features) == [
        ("Robo", "150101", 2026, 3, "noche", 12),
        ("Robo", "010101", 2026, 3, "mañana", 5),
    ]


def test_read_cells_stops_on_an_unknown_shift():
    with pytest.raises(RuntimeError):
        shifts.read_cells("Robo", [_group("150101", 2026, 3, "vespertino", 9)])


def test_layer_url_reads_the_one_layer_id():
    assert shifts.layer_url({"layers": [{"id": 25}]}).endswith("/FeatureServer/25/query")
    with pytest.raises(RuntimeError):
        shifts.layer_url({"layers": [{"id": 1}, {"id": 2}]})


def _layer(uploads: list[tuple[str, int, int]], filters: list[str]) -> httpx.Client:
    """A layer that holds these (upload, month, reports) and records each cell filter."""

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(403)
        if request.method == "GET":
            return httpx.Response(200, json={"layers": [{"id": 25}]})
        asked = parse_qs(request.content.decode())
        if asked["groupByFieldsForStatistics"][0].startswith("fecha_actualizacion"):
            rows = [
                {"fecha_actualizacion": stamp, "año_hecho": 2026, "mes_hecho": month, "n": n}
                for stamp, month, n in uploads
            ]
            return httpx.Response(200, json={"features": [{"attributes": row} for row in rows]})
        filters.append(asked["where"][0])
        return httpx.Response(200, json={"features": [_group("150101", 2026, 10, "noche", 9)]})

    return httpx.Client(transport=httpx.MockTransport(answer))


def test_an_upload_the_ministry_loaded_twice_is_counted_once(monkeypatch):
    monkeypatch.setattr(shifts, "DELAY", 0)
    november = [("2026-11-02T10:00:00+00:00", 9, 3828), ("2026-11-02T10:00:00+00:00", 10, 44062)]
    again = [("2026-12-02T10:00:00+00:00", month, n) for _, month, n in november]
    other = [("2026-12-02T10:00:00+00:00", 10, 700), ("2026-12-02T10:00:00+00:00", 11, 43000)]

    filters: list[str] = []
    shifts.fetch_cells(_layer(november + again, filters), ["Robo"])
    shifts.fetch_cells(_layer(november + other, filters), ["Robo"])
    robberies = "subtipo_hecho = 'ROBO'"
    skipped = " AND fecha_actualizacion NOT IN (TIMESTAMP '2026-12-02 10:00:00')"
    assert filters == [robberies + skipped, robberies]


def test_shift_files_fill_every_month_and_list_modalities_in_map_order():
    cells = [
        ("Robo", "150101", 2026, 3, "noche", 12),
        ("Extorsión", "150101", 2026, 1, "madrugada", 6),
        ("Extorsión", "150101", 2026, 1, "madrugada", 2),
    ]
    files = shifts.shift_files(cells, date(2026, 11, 25))
    index = files["turnos.json"]
    assert index["months"] == ["2026-01", "2026-02", "2026-03"]
    assert [m["name"] for m in index["modalities"]] == ["Extorsión", "Robo"]
    assert files["turnos-extorsion.json"]["rows"]["150101"] == [[8, 0, 0, 0], [0] * 4, [0] * 4]
    assert files["turnos-robo.json"]["rows"]["150101"][2] == [0, 0, 0, 12]


def _catalog(*names: str) -> dict:
    resources = [{"format": "csv", "name": name, "url": name} for name in names]
    return {"result": [{"resources": resources}]}


def test_homicide_sources_are_found_by_name_in_the_catalog():
    indicators = "DataSet Indicadores para Planes de Acción de Seguridad Ciudadana - Octubre 2026"
    trends = "DataSet Tendencias Territoriales - Octubre 2026"
    assert homicides.committee_url(_catalog(trends, indicators)) == indicators
    assert homicides.records_url(_catalog("Diccionario", "2025", "2026")) == "2026"
    with pytest.raises(RuntimeError):
        homicides.committee_url(_catalog(trends))
    with pytest.raises(RuntimeError):
        homicides.records_url(_catalog("Diccionario"))


def test_homicides_file_holds_sums_by_place_and_year_and_no_person(tmp_path: Path):
    indicators = tmp_path / "indicators.csv"
    indicators.write_text(
        "\ufeffANIO,AMBITO,UBIGEO_DASH,INDICADOR,VALORES,FUENTE\n"
        "2022,2,10100,30,4,CEIC\n"
        "2024,2,150100,30,1219,CEIC\n"
        "2024,1,15,30,1300,CEIC\n"
        "2024,3,150101,30,90,CEIC\n"
        "2024,2,150100,113,7,SIPCOPM\n",
        encoding="utf-8",
    )
    records = homicides.count_records(
        [
            "FECHA|DEPARTAMENTO DOMICILIO|DISTRITO DOMICILIO|MUERTE VIOLENTA",
            '2025-03-01|LIMA|EL "ALTO|HOMICIDIO',
            "2025-04-01|PROV. CONST. DEL CALLAO|CALLAO|HOMICIDIO",
            "2024-04-01|LIMA|ATE|HOMICIDIO",
            "2025-05-01|LIMA|ATE|SUICIDIO",
            "2025-06-01|EXTRANJERO||HOMICIDIO",
            "2025-11-30|LIMA|ATE|SIN REGISTRO",
        ],
        {"lima": "15", "callao": "07"},
    )
    committee = homicides.count_committee(indicators)
    assert write.homicides_file(committee, records, date(2026, 12, 24)) == {
        "built": "2026-12-24",
        "ceic": {
            "years": [2022, 2023, 2024],
            "rows": {"0101": [4, 0, 0], "1501": [0, 0, 1219]},
        },
        "sinadef": {
            "years": [2024, 2025],
            "rows": {"07": [0, 1], "15": [1, 1]},
            "through": "2025-11-30",
        },
    }
