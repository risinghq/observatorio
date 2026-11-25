// Reads the outlets' feeds, keeps the items a domain's keywords name, has a
// tagger extract each new one, and posts the result to the API for review.
// An operator runs it by hand; docs/harvest.md explains it.
//
//   bun scripts/harvest.ts [--tagger sonnet|deepseek] [--model M]
//                          [--limit 40] [--concurrency 3] [--backfill]
//                          [--dry-run]
//
// HARVEST_TOKEN and DEEPSEEK_API_KEY, or the files harvest.token and
// deepseek.key in ~/.config/observatorio, hold the keys. OBSERVATORIO_URL
// defaults to https://observatorio.rising.sh.

import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { parseCatalog, type Catalog } from "../src/catalogs.ts";
import { articleText, decodeBody } from "./harvest/article.ts";
import { buildTask, noteText, toDocument } from "./harvest/extract.ts";
import { parseFeed, type FeedItem, type Source } from "./harvest/feeds.ts";
import { pickDomains } from "./harvest/relevance.ts";
import {
  deepseekTagger,
  sonnetTagger,
  type Tagger,
} from "./harvest/taggers.ts";

// La República answers 403 to a bot User-Agent and 200 to a browser's.
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const FETCH_TIMEOUT = 20_000;
const MIN_TEXT = 300;

const { values: args } = parseArgs({
  options: {
    tagger: { type: "string", default: "sonnet" },
    model: { type: "string" },
    limit: { type: "string", default: "40" },
    concurrency: { type: "string", default: "3" },
    backfill: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
});
const limit = Number(args.limit);
const concurrency = Number(args.concurrency);
const dryRun = args["dry-run"];
const baseUrl = (
  process.env.OBSERVATORIO_URL ?? "https://observatorio.rising.sh"
).replace(/\/$/, "");

async function readSecret(env: string, file: string): Promise<string | null> {
  if (process.env[env]) return process.env[env];
  try {
    const path = join(homedir(), ".config/observatorio", file);
    return (await readFile(path, "utf8")).trim();
  } catch {
    return null;
  }
}

async function loadCatalogs(): Promise<Catalog[]> {
  const dir = new URL("../../catalogs/", import.meta.url).pathname;
  const files = (await readdir(dir)).filter((f) => f.endsWith(".yaml")).sort();
  const out: Catalog[] = [];
  for (const f of files) {
    const c = parseCatalog(await readFile(join(dir, f), "utf8"));
    if (c.harvest) out.push(c);
  }
  return out;
}

async function get(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return decodeBody(await res.arrayBuffer(), res.headers.get("content-type"));
}

function api(token: string | null) {
  return async <T>(path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${baseUrl}/api/v1/harvest${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${text}`);
    return JSON.parse(text) as T;
  };
}

async function readFeeds(sources: Source[]): Promise<FeedItem[]> {
  const results = await Promise.allSettled(
    sources.map(async (s) => parseFeed(await get(s.url), s.outlet)),
  );
  const items: FeedItem[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") items.push(...r.value);
    else console.error(`feed ${sources[i]!.url}: ${r.reason}`);
  });
  if (results.every((r) => r.status === "rejected")) {
    throw new Error("no feed answered");
  }
  return items;
}

async function openTagger(): Promise<Tagger> {
  if (args.tagger === "sonnet") {
    return sonnetTagger(
      process.env.CLAUDE_BIN ?? "claude",
      args.model ?? "sonnet",
    );
  }
  if (args.tagger === "deepseek") {
    const key = await readSecret("DEEPSEEK_API_KEY", "deepseek.key");
    if (!key) throw new Error("no DEEPSEEK_API_KEY");
    return deepseekTagger(key, args.model ?? "deepseek-v4-pro");
  }
  throw new Error(`unknown tagger ${args.tagger}`);
}

async function pool<T>(
  items: T[],
  size: number,
  each: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) await each(items[next++]!);
    }),
  );
}

async function main(): Promise<void> {
  // A dry run also needs the token: the sources live in the database.
  const token = await readSecret("HARVEST_TOKEN", "harvest.token");
  if (!token) throw new Error("no HARVEST_TOKEN");
  const call = api(token);
  const { allowPersons } = await call<{ allowPersons: boolean }>("/setup");

  const catalogs = await loadCatalogs();
  const tasks = new Map(
    catalogs.map((c) => [c.domain, buildTask(c, allowPersons)]),
  );
  const terms = catalogs.map((c) => ({
    domain: c.domain,
    keywords: c.harvest!.keywords,
    exclude: c.harvest!.exclude,
  }));

  const seen = new Set<string>();
  const candidates: { item: FeedItem; domains: string[] }[] = [];
  const { sources } = await call<{ sources: Source[] }>(
    args.backfill ? "/sources?backfill=1" : "/sources",
  );
  for (const item of await readFeeds(sources)) {
    if (seen.has(item.ref)) continue;
    seen.add(item.ref);
    const domains = pickDomains(item.title, item.description, terms);
    if (domains.length) candidates.push({ item, domains });
  }
  const state = await call<{
    outcomes: { ref: string; domain: string }[];
    excluded: string[];
  }>("/known-domains", {
    refs: candidates.map((c) => c.item.ref),
  });
  const known = new Set(state.outcomes.map((o) => `${o.ref}\0${o.domain}`));
  const excluded = new Set(state.excluded);
  const fresh = candidates
    .filter((c) => !excluded.has(c.item.ref))
    .map((c) => ({
      ...c,
      domains: c.domains.filter(
        (domain) => !known.has(`${c.item.ref}\0${domain}`),
      ),
    }))
    .filter((c) => c.domains.length)
    .sort((a, b) =>
      (b.item.published ?? "").localeCompare(a.item.published ?? ""),
    )
    .slice(0, limit);
  console.log(
    `${seen.size} items, ${candidates.length} on a domain, ${fresh.length} new`,
  );

  const tally = { stored: 0, skipped: 0, failed: 0 };
  const tagger = await openTagger();
  try {
    await pool(fresh, concurrency, async ({ item, domains }) => {
      try {
        let text = "";
        try {
          text = await articleText(await get(item.ref));
        } catch (err) {
          console.error(`article ${item.ref}: ${err}`);
        }
        if (text.length < MIN_TEXT && item.description.length > text.length) {
          text = item.description;
        }
        for (const domain of domains) {
          const x = await tagger.tag(tasks.get(domain)!, noteText(item, text));
          const doc = toDocument(item, domain, x);
          if (dryRun) {
            console.log(JSON.stringify({ relevant: x.relevant, ...doc }));
            continue;
          }
          if (!x.relevant) {
            await call("/skip", {
              ref: item.ref,
              domain,
              reason: `off ${domain}`,
            });
            tally.skipped++;
            console.log(`skip ${item.ref}`);
            continue;
          }
          const r = await call<{
            mentions: number;
            claims: number;
            dropped: string[];
          }>("/documents", doc);
          tally.stored++;
          console.log(
            `stored ${item.ref}: ${r.mentions} mentions, ${r.claims} claims` +
              (r.dropped.length ? `, dropped ${r.dropped.join("; ")}` : ""),
          );
        }
      } catch (err) {
        tally.failed++;
        console.error(`failed ${item.ref}: ${err}`);
      }
    });
  } finally {
    await tagger.close();
  }
  console.log(
    `stored ${tally.stored}, skipped ${tally.skipped}, failed ${tally.failed}`,
  );
  if (fresh.length > 0 && tally.failed === fresh.length) process.exit(1);
}

await main();
