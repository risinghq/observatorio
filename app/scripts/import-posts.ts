#!/usr/bin/env bun
// Stores the Facebook posts kept in a folder as stories. docs/news.md.
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { PageStore } from "../src/news/pages.ts";
import { keepPost } from "../src/news/posts.ts";
import { NewsStore } from "../src/news/store.ts";

const { values: opts } = parseArgs({
  options: {
    db: { type: "string", default: "news.db" },
    pages: { type: "string", default: "pages.db" },
    /** Holds PAGE/POST/post.json, with the captions of its videos beside it. */
    posts: { type: "string", default: "posts" },
    from: { type: "string", default: "2025-01-01" },
  },
});

async function captionsIn(folder: string): Promise<string[]> {
  const files = (await readdir(folder)).filter((f) => f.endsWith(".srt"));
  return Promise.all(files.sort().map((f) => Bun.file(join(folder, f)).text()));
}

const store = new NewsStore(opts.db, opts.from);
const pages = new PageStore(opts.pages);
const counts: Record<string, number> = {};
for await (const path of new Bun.Glob("*/*/post.json").scan(opts.posts)) {
  const file = join(opts.posts, path);
  const captions = await captionsIn(dirname(file));
  const result = keepPost(store, pages, await Bun.file(file).bytes(), captions);
  counts[result] = (counts[result] ?? 0) + 1;
}
console.log(JSON.stringify(counts));
