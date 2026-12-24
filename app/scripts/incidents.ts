#!/usr/bin/env bun
// Reads the corpus's crime stories into incidents. docs/news.md.
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { buildActs, describeAgain } from "../src/news/acts.ts";
import { Budget } from "../src/news/budget.ts";
import { claude, claudeReader } from "../src/news/claude.ts";
import { IncidentReader, OutOfQuota } from "../src/news/incidents.ts";
import { loadPlaces } from "../src/news/places.ts";
import { cleanReasons } from "../src/news/reasons.ts";
import { claudeJudge, CrimeMatcher } from "../src/news/same-crime.ts";
import {
  claudePairJudge,
  NEAR,
  PairMatcher,
  SPLIT,
} from "../src/news/split-crime.ts";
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
    /** An account, named by --account too, that keeps no weekly reserve. */
    "whole-week": { type: "string", multiple: true, default: [] },
    parallel: { type: "string", default: "2" },
    /** The map's district layer; without it no acts are built. */
    districts: { type: "string" },
    /** Leaves the stories published before this day waiting. */
    since: { type: "string", default: "" },
    /** Reads again what an older version of the prompt read. */
    reread: { type: "boolean", default: false },
    /** Ends after this many batches; without it the run goes on for good. */
    batches: { type: "string" },
  },
});

const log = (line: string) =>
  console.log(`${new Date().toISOString()} ${line}`);
const IDLE = 10 * 60_000;

const budget = new Budget(opts.account, opts["whole-week"]);
const { db } = new NewsStore(opts.db, opts.from);
const ask = claude(opts.claude, tmpdir(), budget);
const reader = new IncidentReader(db, claudeReader(ask), { since: opts.since });
if (opts.reread) log(`${reader.requeue()} stories to read again`);
log(`${reader.dropNames()} stored incidents lost a person's name`);
log(`${cleanReasons(db)} stored reasons lost a name`);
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
const matcher = new CrimeMatcher(db, claudeJudge(ask), log);
const splits = new PairMatcher(db, SPLIT, claudePairJudge(ask, SPLIT), log);
const neighbours = new PairMatcher(db, NEAR, claudePairJudge(ask, NEAR), log);

if (places)
  // One transaction, so the site never shows a half-built file.
  db.transaction(() => {
    describeAgain(db);
    buildActs(db, places);
  }).immediate();

/** Puts the new incidents in their acts. Returns how many a model settled. */
async function follow(): Promise<number> {
  if (!places) return 0;
  const arrived = buildActs(db, places);
  if (arrived) log(`${arrived} new incidents`);
  try {
    const settled = await matcher.round();
    if (settled) log(`${settled} incidents compared; ${budget}`);
    const pairs = await splits.round();
    if (pairs) log(`${pairs} pairs of split cases compared; ${budget}`);
    const near = await neighbours.round();
    if (near) log(`${near} pairs of near cases compared; ${budget}`);
    if (settled + pairs + near) return settled + pairs + near;
    const again = await matcher.secondRound();
    if (again) log(`${again} cases looked at again; ${budget}`);
    return again;
  } catch (e) {
    // Without quota they wait in acts of their own, and the next round asks.
    log(`comparison stopped: ${(e as Error).message}`);
    return 0;
  }
}

const reading = Promise.all(
  Array.from({ length: Number(opts.parallel) }, work),
);
if (opts.batches) {
  await reading;
  while (await follow());
} else {
  for (;;) if (!(await follow())) await Bun.sleep(IDLE);
}
