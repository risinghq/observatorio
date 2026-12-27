#!/usr/bin/env bun
// Stores the stories of a newspaper's printed issues. docs/news.md.
import { join } from "node:path";
import { parseArgs } from "node:util";

import { type GivenStory, keepGiven } from "../src/news/given.ts";
import { PageStore } from "../src/news/pages.ts";
import { NewsStore } from "../src/news/store.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    pages: { type: "string", default: "pages.db" },
    /** Holds one JSON file per issue, a list of its stories. */
    stories: { type: "string", default: "stories" },
    from: { type: "string", default: "2025-01-01" },
  },
});

const store = new NewsStore(opts.db, opts.from);
const pages = new PageStore(opts.pages);
const counts = { stored: 0, known: 0, "not stored": 0 };
for await (const path of new Bun.Glob("*.json").scan(opts.stories)) {
  // An issue's file is named after its day.
  if (path < opts.from) continue;
  const stories: GivenStory[] = await Bun.file(join(opts.stories, path)).json();
  for (const story of stories) {
    const raw = new TextEncoder().encode(JSON.stringify(story));
    counts[keepGiven(store, pages, "editions", story, raw)] += 1;
  }
}
console.log(JSON.stringify(counts));
