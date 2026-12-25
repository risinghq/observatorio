import sqlite3
from pathlib import Path
from types import SimpleNamespace

import duckdb
import pytest

from pipelines.dataset import tables, upload

NEWS_FILE = """
CREATE TABLE articles (id INTEGER PRIMARY KEY, url TEXT, outlet TEXT, title TEXT, published TEXT, text TEXT, status TEXT);
CREATE TABLE readings (article_id INTEGER PRIMARY KEY, status TEXT);
CREATE TABLE incidents (id INTEGER PRIMARY KEY, article_id INTEGER, crime TEXT, outcome TEXT, news TEXT, date TEXT,
  happened TEXT, evidence TEXT, department TEXT, province TEXT, district TEXT, spot TEXT, summary TEXT, method TEXT,
  weapon TEXT, target TEXT, people TEXT);
CREATE TABLE act_members (incident_id INTEGER PRIMARY KEY, act_id INTEGER, step_id INTEGER, how TEXT);
CREATE TABLE acts (id INTEGER PRIMARY KEY, crime TEXT, outcome TEXT, date TEXT, dated INTEGER, moved TEXT, told TEXT,
  ubigeo TEXT, spot TEXT, summary TEXT, method TEXT, weapon TEXT, arms TEXT, target TEXT, stories INTEGER, people TEXT);
CREATE TABLE act_steps (id INTEGER PRIMARY KEY, act_id INTEGER, outcome TEXT, date TEXT, dated INTEGER, summary TEXT, stories INTEGER);
CREATE TABLE act_groups (act_id INTEGER, group_id INTEGER, role TEXT, backing TEXT);
CREATE TABLE groups (id INTEGER PRIMARY KEY, key TEXT, name TEXT, joined_to INTEGER, hidden INTEGER);
CREATE TABLE places (ubigeo TEXT PRIMARY KEY, name TEXT);
CREATE TABLE scenes (act_id INTEGER PRIMARY KEY, stories INTEGER, hour INTEGER, shift TEXT, setting TEXT, doing TEXT);
CREATE TABLE victims (act_id INTEGER, harm TEXT, sex TEXT, age INTEGER, trade TEXT);
CREATE TABLE attacks (act_id INTEGER PRIMARY KEY, stories INTEGER, amount REAL, currency TEXT, period TEXT,
  attackers INTEGER, vehicle TEXT, relation TEXT, feminicide INTEGER, motive TEXT, model TEXT);
CREATE TABLE threats (act_id INTEGER, threat TEXT);
CREATE TABLE suspects (act_id INTEGER, sex TEXT, age INTEGER, nationality TEXT);

INSERT INTO articles VALUES
  (1, 'https://a.pe/1', 'a', 'Robo en Trujillo', '2026-01-31', 'Dos detenidos.', 'stored'),
  (2, 'https://b.pe/2', 'b', 'Robo en Trujillo', '2026-02-01', 'Dos detenidos.', 'stored'),
  (3, 'https://a.pe/3', 'a', 'Feria del libro', '', 'Abre hoy.', 'stored'),
  (4, 'https://a.pe/4', 'a', 'Sin leer', '2026-02-01', NULL, 'listed');
INSERT INTO readings VALUES (1, 'read'), (2, 'read'), (3, 'unrelated');
INSERT INTO incidents (id, article_id, crime, outcome, happened, summary, people) VALUES
  (10, 1, 'robo', 'captura', '2026-01', 'Capturan a dos', '{"detenidos":2}'),
  (11, 2, 'robo', 'captura', NULL, 'Recuerdan un robo', '{}');
INSERT INTO act_members VALUES (10, 7, 70, 'nuevo'), (11, NULL, NULL, 'nuevo');
INSERT INTO acts (id, crime, outcome, date, dated, told, ubigeo, summary, stories, people) VALUES
  (7, 'robo', 'captura', '2026-01-01', 2, '2026-01-31', '1301', 'Capturan a dos', 1, '{"detenidos":2}');
INSERT INTO act_steps VALUES (70, 7, 'captura', '2026-01-31', 1, 'Capturan a dos', 1);
INSERT INTO groups VALUES (1, 'pulpos', 'Los Pulpos', NULL, 0), (2, 'pulpo', 'El Pulpo', 1, 0), (3, 'x', 'Oculto', NULL, 1);
INSERT INTO act_groups VALUES (7, 2, 'autor', 'uno'), (7, 3, 'autor', 'uno');
INSERT INTO places VALUES ('13', 'La Libertad'), ('1301', 'Trujillo');
INSERT INTO attacks (act_id, stories, amount, feminicide) VALUES (7, 1, 5000, 0), (99, 1, 800, 0);
INSERT INTO threats VALUES (7, 'nota'), (7, 'llamada');
INSERT INTO suspects VALUES (7, 'hombre', 24, NULL), (99, 'mujer', 30, NULL);
"""


@pytest.fixture
def exported(tmp_path: Path) -> Path:
    news = tmp_path / "news.db"
    with sqlite3.connect(news) as db:
        db.executescript(NEWS_FILE)

    tables.export(news, tmp_path / "export")
    return tmp_path / "export"


def rows(query: str) -> list[tuple]:
    return duckdb.sql(query).fetchall()


def test_stories_go_to_the_file_of_their_month(exported: Path):
    files = {f.stem: rows(f"SELECT id FROM '{f}'") for f in (exported / "articles").iterdir()}
    assert files == {"2026-01": [(1,)], "2026-02": [(2,)], "undated": [(3,)]}


def test_a_repeated_text_points_to_its_first_story(exported: Path):
    stories = rows(
        f"SELECT id, copy_of, read_for_crime FROM '{exported}/articles/*.parquet' ORDER BY id"
    )
    assert stories == [(1, None, True), (2, 1, True), (3, None, False)]


def test_a_case_names_only_the_places_its_ubigeo_reaches(exported: Path):
    cases = rows(
        f"SELECT department, province, district, detenidos, muertos FROM '{exported}/cases.parquet'"
    )
    assert cases == [("La Libertad", "Trujillo", None, 2, None)]


def test_a_report_keeps_its_story_and_its_case(exported: Path):
    reports = rows(f"SELECT id, article_id, case_id, happened FROM '{exported}/reports.parquet'")
    assert reports == [(10, 1, 7, "2026-01"), (11, 2, None, None)]


def test_a_case_shows_the_joined_group_and_no_hidden_one(exported: Path):
    groups = rows(f"SELECT case_id, group_id, group_name FROM '{exported}/case_groups.parquet'")
    assert groups == [(7, 1, "Los Pulpos")]


def test_the_closer_read_leaves_out_cases_that_are_gone(exported: Path):
    details = rows(
        f"SELECT case_id, scene_read, attack_read, amount, threats FROM '{exported}/case_details.parquet'"
    )
    suspects = rows(f"SELECT case_id, age FROM '{exported}/suspects.parquet'")
    assert details == [(7, False, True, 5000.0, ["llamada", "nota"])]
    assert suspects == [(7, 24)]


class FakeHub:
    def __init__(self, private: bool):
        self.private = private
        self.uploaded: list[str] = []

    def create_repo(self, repo: str, **options: object) -> None:
        pass

    def dataset_info(self, repo: str) -> SimpleNamespace:
        return SimpleNamespace(private=self.private)

    def upload_folder(self, *, folder_path: Path, **options: object) -> SimpleNamespace:
        self.uploaded = sorted(f.name for f in folder_path.iterdir())
        return SimpleNamespace(commit_url="https://huggingface.co/commit")


def test_a_public_dataset_gets_no_stories(tmp_path: Path):
    hub = FakeHub(private=False)
    with pytest.raises(RuntimeError, match="public"):
        upload.publish(tmp_path, "someone/news", hub)
    assert hub.uploaded == []


def test_a_private_dataset_gets_the_export_and_its_card(exported: Path):
    hub = FakeHub(private=True)
    upload.publish(exported, "someone/news", hub)
    assert "cases.parquet" in hub.uploaded
    assert 'load_dataset("someone/news", "cases"' in (exported / "README.md").read_text("utf-8")
