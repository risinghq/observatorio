#!/usr/bin/env bun
// Collects the outlets' full stories into the corpus. docs/news.md.
import { parseArgs } from "node:util";

import { limaDate } from "../src/news/article.ts";
import { OutletCollector } from "../src/news/collector.ts";
import { SOURCES } from "../src/news/sources.ts";
import { NewsStore } from "../src/news/store.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    from: { type: "string", default: "2025-01-01" },
    only: { type: "string", multiple: true },
    once: { type: "boolean", default: false },
    every: { type: "string", default: "30" },
    coverage: { type: "boolean", default: false },
  },
});

const store = new NewsStore(opts.db, opts.from);
if (opts.coverage) {
  console.table(store.coverage());
  process.exit(0);
}
const sources = SOURCES.filter(
  (s) => !opts.only || opts.only.includes(s.outlet),
);
const log = (line: string) =>
  console.log(`${new Date().toISOString()} ${line}`);

await Promise.all(
  sources.map(async (source) => {
    const collector = new OutletCollector(source, store, opts.from, log);
    for (;;) {
      let more = false;
      try {
        const pass = await collector.pass(limaDate(new Date().toISOString())!);
        more = pass.more;
        log(`${source.outlet}: ${pass.stored} stories read`);
      } catch (e) {
        log(`${source.outlet}: pass failed: ${(e as Error).stack}`);
      }
      if (more) continue;
      if (opts.once) return;
      await Bun.sleep(Number(opts.every) * 60_000);
    }
  }),
);
