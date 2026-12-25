"""Write the news file's tables as Parquet. card.md describes every column."""

from datetime import date
from pathlib import Path

import duckdb

UNDATED = "undated"
# The host also serves the site and collects the news.
LIMITS = {"memory_limit": "2GB", "threads": 4}

STORED = """
SELECT
    a.id, a.url, a.outlet, a.title,
    try_cast(a.published AS DATE) AS published,
    a.text, md5(a.text) AS same_text,
    coalesce(r.status = 'read', false) AS read_for_crime
FROM news.articles a
LEFT JOIN news.readings r ON r.article_id = a.id
WHERE a.status = 'stored'
"""

PEOPLE = ["muertos", "heridos", "detenidos", "cabecillas", "profugos", "menores", "agentes"]


def people_columns(row: str) -> str:
    return ", ".join(f"({row}.people->>'$.{part}')::INTEGER AS {part}" for part in PEOPLE)


TABLES = {
    "cases": f"""
        SELECT
            c.id, c.crime, c.outcome, c.date::DATE AS date, c.dated,
            c.moved::DATE AS moved, c.told::DATE AS told,
            c.ubigeo, department.name AS department, province.name AS province,
            district.name AS district,
            c.spot, c.summary, c.method, c.weapon, c.arms, c.target, c.stories,
            {people_columns("c")}
        FROM news.acts c
        LEFT JOIN news.places department ON department.ubigeo = left(c.ubigeo, 2)
        LEFT JOIN news.places province
            ON length(c.ubigeo) >= 4 AND province.ubigeo = left(c.ubigeo, 4)
        LEFT JOIN news.places district
            ON length(c.ubigeo) = 6 AND district.ubigeo = c.ubigeo
        ORDER BY c.id
    """,
    "case_steps": """
        SELECT id, act_id AS case_id, outcome, date::DATE AS date, dated, summary, stories
        FROM news.act_steps
        ORDER BY id
    """,
    "reports": f"""
        SELECT
            i.id, i.article_id, m.act_id AS case_id, m.step_id, m.how AS joined_by,
            i.crime, i.outcome, i.news, i.date, i.happened, i.evidence,
            i.department, i.province, i.district, i.spot,
            i.summary, i.method, i.weapon, i.target,
            {people_columns("i")}
        FROM news.incidents i
        JOIN stored ON stored.id = i.article_id
        LEFT JOIN news.act_members m ON m.incident_id = i.id
        ORDER BY i.id
    """,
    "case_groups": """
        SELECT DISTINCT
            link.act_id AS case_id, shown.id AS group_id, shown.name AS group_name,
            link.role, link.backing
        FROM news.act_groups link
        JOIN news.groups named ON named.id = link.group_id
        JOIN news.groups shown ON shown.id = coalesce(named.joined_to, named.id)
        WHERE NOT named.hidden AND NOT shown.hidden
        ORDER BY case_id, group_id, link.role
    """,
    "case_details": """
        SELECT
            c.id AS case_id,
            scene.stories IS NOT NULL AS scene_read, attack.stories IS NOT NULL AS attack_read,
            scene.hour, scene.shift, scene.setting, scene.doing,
            attack.amount, attack.currency, attack.period,
            (SELECT list(threat ORDER BY threat) FROM news.threats WHERE act_id = c.id) AS threats,
            attack.attackers, attack.vehicle, attack.relation,
            attack.feminicide = 1 AS feminicide, attack.motive, attack.model AS attack_model
        FROM news.acts c
        LEFT JOIN news.scenes scene ON scene.act_id = c.id
        LEFT JOIN news.attacks attack ON attack.act_id = c.id
        WHERE scene.stories IS NOT NULL OR attack.stories IS NOT NULL
        ORDER BY c.id
    """,
    "victims": """
        SELECT v.act_id AS case_id, v.harm, v.sex, v.age, v.trade
        FROM news.victims v
        JOIN news.acts c ON c.id = v.act_id
        ORDER BY ALL
    """,
    "suspects": """
        SELECT s.act_id AS case_id, s.sex, s.age, s.nationality
        FROM news.suspects s
        JOIN news.acts c ON c.id = s.act_id
        ORDER BY ALL
    """,
}


def write_parquet(db: duckdb.DuckDBPyConnection, query: str, dest: Path) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    options = "FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 10000"
    [written] = db.execute(f"COPY ({query}) TO '{dest}' ({options})").fetchone()
    return written


def write_articles(db: duckdb.DuckDBPyConnection, out: Path) -> int:
    """One file per month, so that a new export only changes the recent files."""
    db.execute(f"CREATE TABLE stored AS {STORED}")
    db.execute(
        "CREATE TABLE first_copies AS "
        "SELECT same_text, min(id) AS id FROM stored GROUP BY same_text HAVING count(*) > 1"
    )
    months = db.execute(
        "SELECT DISTINCT date_trunc('month', published)::DATE FROM stored ORDER BY 1"
    ).fetchall()

    return sum(write_month(db, month, out / "articles") for [month] in months)


def write_month(db: duckdb.DuckDBPyConnection, month: date | None, out: Path) -> int:
    published = (
        f"s.published >= DATE '{month}' AND s.published < DATE '{month}' + INTERVAL 1 MONTH"
        if month
        else "s.published IS NULL"
    )
    stories = f"""
        SELECT s.* EXCLUDE (same_text), nullif(first_copies.id, s.id) AS copy_of
        FROM stored s
        LEFT JOIN first_copies USING (same_text)
        WHERE {published}
        ORDER BY s.id
    """
    name = f"{month:%Y-%m}" if month else UNDATED
    return write_parquet(db, stories, out / f"{name}.parquet")


def export(news: Path, out: Path) -> dict[str, int]:
    """Return how many rows each table got."""
    out.mkdir(parents=True, exist_ok=True)

    with duckdb.connect(out.parent / f"{out.name}.work.duckdb", config=LIMITS) as db:
        db.execute(f"ATTACH '{news}' AS news (TYPE sqlite, READ_ONLY)")
        # The collector and the reader keep writing: one transaction reads one moment.
        db.execute("BEGIN TRANSACTION")
        rows = {"articles": write_articles(db, out)}
        for name, query in TABLES.items():
            rows[name] = write_parquet(db, query, out / f"{name}.parquet")
        # Nobody reads the work file again, so it is not saved.
        db.execute("ROLLBACK")

    return rows
