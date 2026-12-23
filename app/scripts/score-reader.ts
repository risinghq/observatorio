#!/usr/bin/env bun
// Scores the reader's prompt against the answer key. docs/news.md.
import { Database } from "bun:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { Budget } from "../src/news/budget.ts";
import { claude, claudeReader } from "../src/news/claude.ts";
import {
  MAX_TEXT,
  modelFor,
  type Note,
  type Reading,
} from "../src/news/incidents.ts";
import { loadPlaces } from "../src/news/places.ts";
import { scoreReadings, type KeyStory } from "../src/news/reader-score.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    key: {
      type: "string",
      default: join(import.meta.dir, "../test/reader-key.json"),
    },
    districts: { type: "string", default: "districts.geojson" },
    claude: { type: "string", default: "claude" },
    account: { type: "string", multiple: true, default: [] },
    /** Keeps the readings here, or scores them if the file is there. */
    readings: { type: "string" },
    parallel: { type: "string", default: "8" },
    misses: { type: "boolean", default: false },
  },
});
const BATCH = 10;

const key = (await Bun.file(opts.key).json()) as KeyStory[];

async function readAll(): Promise<Reading[]> {
  const db = new Database(opts.db, { readonly: true });
  const story = db.query<Note, [number]>(
    `SELECT id, outlet, published, title, substr(text, 1, ${MAX_TEXT}) text FROM articles WHERE id = ?`,
  );
  const notes = key.flatMap(({ id }) => story.get(id) ?? []);
  const batches = [...Map.groupBy(notes, modelFor)].flatMap(([model, all]) =>
    Array.from({ length: Math.ceil(all.length / BATCH) }, (_, i) => ({
      model,
      notes: all.slice(i * BATCH, (i + 1) * BATCH),
    })),
  );
  const read = claudeReader(
    claude(opts.claude, tmpdir(), new Budget(opts.account, opts.account)),
  );
  const readings: Reading[] = [];
  const work = async () => {
    for (let b = batches.shift(); b; b = batches.shift())
      readings.push(...(await read(b.notes, b.model)));
  };
  await Promise.all(Array.from({ length: Number(opts.parallel) }, work));
  return readings;
}

const kept = opts.readings ? Bun.file(opts.readings) : null;
const readings =
  kept && (await kept.exists())
    ? ((await kept.json()) as Reading[])
    : await readAll();
if (opts.readings) await Bun.write(opts.readings, JSON.stringify(readings));

const { misses, ...score } = scoreReadings(
  key,
  readings,
  await loadPlaces(opts.districts),
);
if (opts.misses) for (const miss of misses.sort()) console.log(miss);
console.log(`${readings.length} of ${key.length} stories read`);
console.log(JSON.stringify(score, null, 1));
