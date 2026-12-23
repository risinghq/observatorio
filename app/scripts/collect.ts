#!/usr/bin/env bun
// Collects the outlets' full stories into the corpus. docs/news.md.
import { parseArgs } from "node:util";

import { limaDate } from "../src/news/article.ts";
import { OutletCollector } from "../src/news/collector.ts";
import { createIncidentTables, crimeStories } from "../src/news/incidents.ts";
import { PageStore } from "../src/news/pages.ts";
import { SOURCES } from "../src/news/sources.ts";
import { NewsStore } from "../src/news/store.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    /** The outlets' original pages. */
    pages: { type: "string", default: "pages.db" },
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
const pages = new PageStore(opts.pages);
createIncidentTables(store.db);
const sources = SOURCES.filter(
  (s) => !opts.only || opts.only.includes(s.outlet),
);
const log = (line: string) =>
  console.log(`${new Date().toISOString()} ${line}`);

/** Asks for the page of every crime story that has only its text. */
function wantPages() {
  const missing = pages.unknown(crimeStories(store.db));
  pages.want(store.refs(missing));
  if (missing.length) log(`${missing.length} pages to fetch`);
}
wantPages();
const refresh = setInterval(wantPages, 10 * 60_000);

await Promise.all(
  sources.map(async (source) => {
    const collector = new OutletCollector(source, store, pages, opts.from, log);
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
clearInterval(refresh);
