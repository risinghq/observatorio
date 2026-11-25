import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";

import { BunSqliteD1 } from "../src/db/bun-d1.ts";
import { applyMigrations, migrations } from "../src/db/index.ts";

const DOMAIN_FREE = "0011_domain_free_nodes";
const HELD = migrations.map((m) => m.name).filter((n) => n >= DOMAIN_FREE);

// The schema just before 0011: marking 0011 and later applied stops the runner
// short of them, and unmarking them lets the next run apply them in order.
async function before(sqlite: Database) {
  sqlite.exec(
    `CREATE TABLE _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`,
  );
  for (const name of HELD)
    sqlite.query(`INSERT INTO _migrations (name) VALUES (?)`).run(name);
  await applyMigrations(new BunSqliteD1(sqlite));
}

async function after(sqlite: Database) {
  for (const name of HELD)
    sqlite.query(`DELETE FROM _migrations WHERE name = ?`).run(name);
  await applyMigrations(new BunSqliteD1(sqlite));
}

describe("0011 domain-free nodes", () => {
  test("nodes sharing type and name across domains merge with their edges", async () => {
    const sqlite = new Database(":memory:");
    // As local.ts and D1 open it.
    sqlite.exec("PRAGMA foreign_keys = ON");
    await before(sqlite);
    sqlite.exec(`
      INSERT INTO node_types (domain, code, prefix, colour) VALUES
        ('crimen-organizado', 'organization', 'ORG', '#111111'),
        ('crimen-organizado', 'place', 'UBI', '#222222'),
        ('el-nino', 'organization', 'ORG', '#111111'),
        ('el-nino', 'place', 'UBI', '#222222');
      INSERT INTO edge_types (domain, code, source_types, target_types) VALUES
        ('crimen-organizado', 'OPERATES_IN', '["organization"]', '["place"]'),
        ('el-nino', 'AFFECTS', '["organization"]', '["place"]');
      INSERT INTO confidence_levels (domain, code, rank) VALUES
        ('crimen-organizado', 'prensa', 3), ('el-nino', 'prensa', 3);
      INSERT INTO documents (id, ref, title, domain) VALUES
        (1, 'https://example.org/1', 'Nota', 'crimen-organizado');
      INSERT INTO nodes (id, name, domain, type, departamento) VALUES
        (1, 'Piura', 'crimen-organizado', 'place', NULL),
        (2, ' piura ', 'el-nino', 'place', 'Piura'),
        (3, 'Clan', 'crimen-organizado', 'organization', NULL),
        (4, 'INDECI', 'el-nino', 'organization', NULL),
        (5, 'Piura', 'el-nino', 'organization', NULL);
      INSERT INTO aliases (node_id, alias) VALUES (2, 'Piura ciudad');
      INSERT INTO edges (id, source_id, type_domain, type, target_id) VALUES
        (1, 3, 'crimen-organizado', 'OPERATES_IN', 1),
        (2, 4, 'el-nino', 'AFFECTS', 2),
        (3, 3, 'crimen-organizado', 'OPERATES_IN', 2);
      INSERT INTO edge_evidence (edge_id, document_id, confidence_domain, confidence) VALUES
        (1, 1, 'crimen-organizado', 'prensa'),
        (2, 1, 'el-nino', 'prensa'),
        (3, 1, 'crimen-organizado', 'prensa');
      INSERT INTO mentions (id, document_id, proposed_name, node_id, status) VALUES
        (1, 1, 'Piura', 2, 'linked'),
        (2, 1, 'Clan', 3, 'linked');
      INSERT INTO claims (document_id, subject_mention_id, object_mention_id, type_domain, type, confidence, status, edge_id) VALUES
        (1, 2, 1, 'crimen-organizado', 'OPERATES_IN', 'prensa', 'confirmed', 3);
    `);

    await after(sqlite);

    const all = (q: string) => sqlite.query(q).all();
    // Same type and trimmed, case-folded name merge; a different type does not.
    expect(
      all(`SELECT id, name, type, departamento FROM nodes ORDER BY id`),
    ).toEqual([
      { id: 1, name: "Piura", type: "place", departamento: "Piura" },
      { id: 3, name: "Clan", type: "organization", departamento: null },
      { id: 4, name: "INDECI", type: "organization", departamento: null },
      { id: 5, name: "Piura", type: "organization", departamento: null },
    ]);
    expect(all(`SELECT node_id, alias FROM aliases`)).toEqual([
      { node_id: 1, alias: "Piura ciudad" },
    ]);
    // Edge 3 became a copy of edge 1 and folds into it; edge 2 now reaches the
    // merged place from another domain.
    expect(
      all(
        `SELECT id, source_id, type_domain, target_id FROM edges ORDER BY id`,
      ),
    ).toEqual([
      { id: 1, source_id: 3, type_domain: "crimen-organizado", target_id: 1 },
      { id: 2, source_id: 4, type_domain: "el-nino", target_id: 1 },
    ]);
    expect(all(`SELECT edge_id FROM edge_evidence ORDER BY edge_id`)).toEqual([
      { edge_id: 1 },
      { edge_id: 2 },
    ]);
    expect(all(`SELECT edge_id FROM claims`)).toEqual([{ edge_id: 1 }]);
    expect(all(`SELECT node_id FROM mentions ORDER BY id`)).toEqual([
      { node_id: 1 },
      { node_id: 3 },
    ]);
    expect(all(`SELECT code FROM node_types ORDER BY code`)).toEqual([
      { code: "organization" },
      { code: "place" },
    ]);
    expect(all(`SELECT count(*) AS c FROM domain_node_types`)).toEqual([
      { c: 4 },
    ]);
    expect(all(`PRAGMA foreign_key_check`)).toEqual([]);
  });
});
