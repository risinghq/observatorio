#!/usr/bin/env bun
// Reads the corpus's crime stories into incidents. docs/news.md.
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { ActReader, firstFree } from "../src/news/act-reader.ts";
import { buildActs, describeAgain } from "../src/news/acts.ts";
import { attackAsk, ATTACKS } from "../src/news/attacks.ts";
import type { Budget } from "../src/news/budget.ts";
import { COMPANIES, companyAsk } from "../src/news/companies.ts";
import { IncidentReader, OutOfQuota } from "../src/news/incidents.ts";
import { loadPlaces } from "../src/news/places.ts";
import {
  attackConnections,
  checkerFor,
  connect,
  MODEL_OPTIONS,
  readerFor,
} from "../src/news/provider.ts";
import { cleanReasons } from "../src/news/reasons.ts";
import { CrimeMatcher, modelJudge } from "../src/news/same-crime.ts";
import { sceneAsk, SCENES } from "../src/news/scenes.ts";
import {
  ATTACKS_NEAR,
  LONE,
  MASSACRES,
  modelPairJudge,
  NEAR,
  PairMatcher,
  RECALLED,
  SPLIT,
} from "../src/news/split-crime.ts";
import { spotAsk, SPOTS } from "../src/news/spots.ts";
import { NewsStore } from "../src/news/store.ts";
import { countVoices } from "../src/news/voices.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    from: { type: "string", default: "2025-01-01" },
    ...MODEL_OPTIONS,
    account: {
      ...MODEL_OPTIONS.account,
      default: [join(homedir(), ".claude")],
    },
    /** An account, named by --account too, that keeps no weekly reserve. */
    "whole-week": { type: "string", multiple: true, default: [] },
    parallel: { type: "string", default: "2" },
    /** The map's district layer; without it no acts are built. */
    districts: { type: "string" },
    /** Leaves the stories published before this day waiting. */
    since: { type: "string", default: "" },
    /** Reads again what an older prompt read, or an older filter left out. */
    reread: { type: "boolean", default: false },
    /** Ends after this many batches; without it the run goes on for good. */
    batches: { type: "string" },
  },
});

const log = (line: string) =>
  console.log(`${new Date().toISOString()} ${line}`);
const IDLE = 10 * 60_000;

const main = connect(opts, opts["whole-week"]);
const { ask, models, budget } = main;
const { db } = new NewsStore(opts.db, opts.from);
const reader = new IncidentReader(db, readerFor(ask, opts, log), {
  since: opts.since,
  models,
});
if (opts.reread) {
  log(`${reader.requeue()} stories to read again`);
  log(`${reader.requeueByTitle()} skipped stories with a crime in the title`);
}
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
const matcher = new CrimeMatcher(db, modelJudge(ask, models.match), log);
const splits = new PairMatcher(
  db,
  SPLIT,
  modelPairJudge(ask, models.match, SPLIT),
  log,
);
const lone = new PairMatcher(
  db,
  LONE,
  modelPairJudge(ask, models.match, LONE),
  log,
);
const neighbours = new PairMatcher(
  db,
  NEAR,
  modelPairJudge(ask, models.match, NEAR),
  log,
);
const closeAttacks = new PairMatcher(
  db,
  ATTACKS_NEAR,
  modelPairJudge(ask, models.attacks, ATTACKS_NEAR),
  log,
);
const checker = checkerFor(opts) ?? { ask, models, budget };
const [recalls, massacres] = [RECALLED, MASSACRES].map(
  (kind) =>
    new PairMatcher(
      db,
      kind,
      modelPairJudge(checker.ask, checker.models.match, kind),
      log,
    ),
) as [PairMatcher, PairMatcher];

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
    const halves = await lone.round();
    if (halves) log(`${halves} pairs of one story compared; ${budget}`);
    const near = await neighbours.round();
    if (near) log(`${near} pairs of near cases compared; ${budget}`);
    const close = await closeAttacks.round();
    if (close) log(`${close} pairs of close attacks compared; ${budget}`);
    const compared = settled + pairs + halves + near + close;
    if (compared) return compared;
    const again = await matcher.secondRound();
    if (again) log(`${again} cases looked at again; ${budget}`);
    return again;
  } catch (e) {
    // Without quota they wait in acts of their own, and the next round asks.
    log(`comparison stopped: ${(e as Error).message}`);
    return 0;
  }
}

/**
 * Joins the killings told again without their day, and the massacres told
 * again with another. It stands apart from
 * `follow` because the checker has a quota of its own.
 */
async function recall(): Promise<number> {
  if (!places) return 0;
  try {
    const pairs = await recalls.round();
    if (pairs)
      log(`${pairs} pairs of recalled killings compared; ${checker.budget}`);
    const many = await massacres.round();
    if (many) log(`${many} pairs of massacres compared; ${checker.budget}`);
    return pairs + many;
  } catch (e) {
    log(`recalled killings wait: ${(e as Error).message.slice(-200)}`);
    return 0;
  }
}

const scenes = new ActReader(db, SCENES, sceneAsk(ask, models.plain), log);
const attackers = attackConnections(opts, main);
const attacks = new ActReader(
  db,
  ATTACKS,
  firstFree(attackers.map((to) => attackAsk(to.ask, to.models.plain))),
  log,
);

const companies = new ActReader(
  db,
  COMPANIES,
  companyAsk(ask, models.plain),
  log,
);

const spots = new ActReader(db, SPOTS, spotAsk(ask, models.plain), log);

/** Reads the violent acts closer, for good, on whichever budget has room. */
async function describe<Answer>(
  what: string,
  acts: ActReader<Answer>,
  budgets: Budget[],
) {
  for (;;) {
    let wait = IDLE;
    try {
      const read = await acts.round();
      if (read) {
        log(`${read} ${what} read; ${budget}`);
        continue;
      }
    } catch (e) {
      log(`${what} stopped: ${(e as Error).message.slice(-200)}`);
      const free = Math.min(...budgets.map((b) => b.nextFree()));
      wait = Math.max(free - Date.now(), 60_000);
    }
    await Bun.sleep(wait);
  }
}

/** One turn of the work on whole cases. Returns how much of it there was. */
async function settle(): Promise<number> {
  const compared = (await follow()) + (await recall());
  const counted = places ? countVoices(db) : 0;
  if (counted) log(`${counted} cases with their outlets counted`);
  return compared + counted;
}

const reading = Promise.all(
  Array.from({ length: Number(opts.parallel) }, work),
);
if (opts.batches) {
  await reading;
  while (await settle());
} else {
  if (places) {
    const budgets = attackers.map((to) => to.budget);
    void describe("scenes", scenes, [budget]);
    void describe("attacks", attacks, budgets);
    void describe("companies", companies, [budget]);
    void describe("spots", spots, [budget]);
  }
  for (;;) if (!(await settle())) await Bun.sleep(IDLE);
}
