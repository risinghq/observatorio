#!/usr/bin/env bun
// Reads the corpus's crime stories into incidents. docs/news.md.
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { buildActs } from "../src/news/acts.ts";
import { Budget } from "../src/news/budget.ts";
import { claudeReader } from "../src/news/claude.ts";
import { IncidentReader, OutOfQuota } from "../src/news/incidents.ts";
import { loadPlaces } from "../src/news/places.ts";
import { NewsStore } from "../src/news/store.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    from: { type: "string", default: "2025-01-01" },
    claude: { type: "string", default: "claude" },
    /** A Claude Code config folder. Repeat it to share the work. */
    account: {
      type: "string",
      multiple: true,
      default: [join(homedir(), ".claude")],
    },
    parallel: { type: "string", default: "2" },
    /** The map's district layer; without it no acts are built. */
    districts: { type: "string" },
    /** Reads again what an older version of the prompt read. */
    reread: { type: "boolean", default: false },
    /** Ends after this many batches; without it the run goes on for good. */
    batches: { type: "string" },
  },
});

const log = (line: string) =>
  console.log(`${new Date().toISOString()} ${line}`);
const IDLE = 10 * 60_000;

const budget = new Budget(opts.account);
const { db } = new NewsStore(opts.db, opts.from);
const reader = new IncidentReader(
  db,
  claudeReader(opts.claude, tmpdir(), budget),
);
if (opts.reread) log(`${reader.requeue()} stories to read again`);
const held = new Set<number>();
let left = opts.batches ? Number(opts.batches) : Infinity;

async function work() {
  while (left > 0) {
    left -= 1;
    reader.sort();
    const batch = reader.take(held);
    if (!batch.notes.length) {
      if (opts.batches) return;
      await Bun.sleep(IDLE);
      continue;
    }
    let wait = 0;
    try {
      const found = await reader.readNotes(batch);
      log(
        `${batch.model}: ${batch.notes.length} stories, ${found} incidents; ${budget}`,
      );
    } catch (e) {
      log(`batch failed: ${(e as Error).message}`);
      if (opts.batches) process.exitCode = 1;
      else if (e instanceof OutOfQuota) wait = budget.nextFree() - Date.now();
    } finally {
      for (const n of batch.notes) held.delete(n.id);
    }
    if (wait > 0) {
      log(`waiting ${Math.ceil(wait / 60_000)} min for quota; ${budget}`);
      await Bun.sleep(wait);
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
