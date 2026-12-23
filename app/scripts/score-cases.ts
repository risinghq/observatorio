#!/usr/bin/env bun
// Scores how stories are matched to cases against the answer key. docs/news.md.
import { Database } from "bun:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { buildActs, createActTables } from "../src/news/acts.ts";
import { Budget } from "../src/news/budget.ts";
import { claude, claudeReader } from "../src/news/claude.ts";
import {
  createIncidentTables,
  IncidentReader,
  type Reading,
} from "../src/news/incidents.ts";
import { loadPlaces } from "../src/news/places.ts";
import { claudeJudge, CrimeMatcher } from "../src/news/same-crime.ts";
import { NewsStore } from "../src/news/store.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    key: {
      type: "string",
      default: join(import.meta.dir, "../test/case-key.json"),
    },
    districts: { type: "string", default: "districts.geojson" },
    claude: { type: "string", default: "claude" },
    account: { type: "string", multiple: true, default: [] },
    /** Keeps the readings here, or uses them if the file is there. */
    readings: { type: "string" },
    parallel: { type: "string", default: "8" },
    misses: { type: "boolean", default: false },
  },
});

/** Two stories, and whether both tell of one crime. */
type Pair = { a: number; b: number; same: boolean; kind: string };
const key = (await Bun.file(opts.key).json()) as Pair[];
const ids = [...new Set(key.flatMap(({ a, b }) => [a, b]))];

const ask = claude(
  opts.claude,
  tmpdir(),
  new Budget(opts.account, opts.account),
);
const file = opts.readings ? Bun.file(opts.readings) : null;
const readings: Reading[] =
  file && (await file.exists()) ? ((await file.json()) as Reading[]) : [];
const kept = new Map(readings.map((r) => [r.id, r]));
const read = claudeReader(ask);

// A file of its own, so the scoring changes nothing the site shows.
const { db } = new NewsStore(":memory:", "");
createIncidentTables(db);
createActTables(db);
const live = new Database(opts.db, { readonly: true });
const story = live.query<Record<string, string | number | null>, [number]>(
  "SELECT id, url, outlet, title, published, text FROM articles WHERE id = ?",
);
for (const id of ids) {
  const found = story.get(id);
  if (!found) continue;
  db.query(
    "INSERT INTO articles (id, url, outlet, title, published, text, status) VALUES (?, ?, ?, ?, ?, ?, 'stored')",
  ).run(...Object.values(found));
  db.query(
    "INSERT INTO readings (article_id, status, read_at) VALUES (?, 'waiting', '')",
  ).run(id);
}

const reader = new IncidentReader(db, async (notes, model) => {
  if (kept.size) return notes.flatMap((n) => kept.get(n.id) ?? []);
  const answers = await read(notes, model);
  readings.push(...answers);
  return answers;
});
const held = new Set<number>();
await Promise.all(
  Array.from({ length: Number(opts.parallel) }, async () => {
    for (;;) {
      const batch = reader.take(held);
      if (!batch.notes.length) return;
      await reader.readNotes(batch);
    }
  }),
);
if (file && !kept.size) await Bun.write(file, JSON.stringify(readings));

buildActs(db, await loadPlaces(opts.districts));
const matcher = new CrimeMatcher(db, claudeJudge(ask), console.log);
while (await matcher.round(20, Number(opts.parallel)));

const shared = db.query(
  `SELECT 1 FROM act_members m JOIN incidents i ON i.id = m.incident_id
   JOIN act_members o ON o.act_id = m.act_id JOIN incidents j ON j.id = o.incident_id
   WHERE i.article_id = ? AND j.article_id = ?`,
);
const score = { joined: 0, wrong: 0, missed: 0, apart: 0 };
for (const { a, b, same, kind } of key) {
  const together = !!shared.get(a, b);
  const said = together
    ? same
      ? "joined"
      : "wrong"
    : same
      ? "missed"
      : "apart";
  score[said] += 1;
  if (opts.misses && together !== same) console.log(said, a, b, kind);
}
const done = new Set(readings.map((r) => r.id));
console.log(`${ids.filter((id) => done.has(id)).length} of ${ids.length} read`);
console.log(JSON.stringify(score));
