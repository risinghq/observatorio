from datetime import date
from pathlib import Path

import pytest

from pipelines.series import districts, population, sidpol, write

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
