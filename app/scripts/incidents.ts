#!/usr/bin/env bun
// Reads the corpus's crime stories into incidents. docs/news.md.
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";

import { buildActs } from "../src/news/acts.ts";
import { claudeReader } from "../src/news/claude.ts";
import { IncidentReader, OutOfQuota } from "../src/news/incidents.ts";
import { loadPlaces } from "../src/news/places.ts";
import { NewsStore } from "../src/news/store.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "observatorio.db" },
    from: { type: "string", default: "2025-01-01" },
    model: { type: "string", default: "claude-sonnet-5-6" },
    claude: { type: "string", default: "claude" },
    parallel: { type: "string", default: "2" },
    /** The map's district layer; without it no acts are built. */
    districts: { type: "string" },
    /** Ends after this many batches; without it the run goes on for good. */
    batches: { type: "string" },
  },
});

const log = (line: string) =>
  console.log(`${new Date().toISOString()} ${line}`);
const IDLE = 10 * 60_000;
const NO_QUOTA = 30 * 60_000;

const spent = { input: 0, output: 0 };
const { db } = new NewsStore(opts.db, opts.from);
const reader = new IncidentReader(
  db,
  claudeReader(opts.claude, opts.model, tmpdir(), (input, output) => {
    spent.input += input;
    spent.output += output;
  }),
);
const held = new Set<number>();
let left = opts.batches ? Number(opts.batches) : Infinity;

async function work() {
  while (left > 0) {
    left -= 1;
    reader.sort();
    const notes = reader.take(held);
    if (!notes.length) {
      if (opts.batches) return;
      await Bun.sleep(IDLE);
      continue;
    }
    try {
      const found = await reader.readNotes(notes);
      log(
        `${notes.length} stories, ${found} incidents; tokens so far ${spent.input} in, ${spent.output} out`,
      );
    } catch (e) {
      log(`batch failed: ${(e as Error).message}`);
      if (opts.batches) process.exitCode = 1;
      else if (e instanceof OutOfQuota) await Bun.sleep(NO_QUOTA);
    } finally {
      for (const n of notes) held.delete(n.id);
    }
  }
}

const places = opts.districts && (await loadPlaces(opts.districts));
const build = () => places && log(`${buildActs(db, places)} acts`);

build();
const rebuild = setInterval(build, IDLE);
await Promise.all(Array.from({ length: Number(opts.parallel) }, work));
clearInterval(rebuild);
build();
