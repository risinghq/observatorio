// Reads the outlets' feeds, keeps the items a domain's keywords name, has
// DeepSeek extract each new one, and posts the result to the API for review.
// An operator runs it by hand; docs/harvest.md explains it.
//
//   bun scripts/harvest.ts [--limit 40] [--concurrency 3] [--model M] [--dry-run]
//
// HARVEST_TOKEN and DEEPSEEK_API_KEY, or the files harvest.token and
// deepseek.key in ~/.config/observatorio, hold the keys. OBSERVATORIO_URL
// defaults to https://observatorio.rising.sh.

import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { parseCatalog, type Catalog } from "../src/catalogs.ts";
import { articleText } from "./harvest/article.ts";
import {
  buildTask,
  noteText,
  parseExtraction,
  toDocument,
  type Extraction,
  type Task,
} from "./harvest/extract.ts";
import { parseFeed, SOURCES, type FeedItem } from "./harvest/feeds.ts";
import { pickDomain } from "./harvest/relevance.ts";

const USER_AGENT = "Mozilla/5.0 (compatible; observatorio-harvest/1.0)";
const FETCH_TIMEOUT = 20_000;
const MODEL_TIMEOUT = 300_000;
const MIN_TEXT = 300;
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

const { values: args } = parseArgs({
  options: {
    limit: { type: "string", default: "40" },
    concurrency: { type: "string", default: "3" },
    model: { type: "string", default: "deepseek-v4-pro" },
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
  return res.text();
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

async function readFeeds(): Promise<FeedItem[]> {
  const results = await Promise.allSettled(
    SOURCES.map(async (s) => parseFeed(await get(s.url), s.outlet)),
  );
  const items: FeedItem[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") items.push(...r.value);
    else console.error(`feed ${SOURCES[i]!.outlet}: ${r.reason}`);
  });
  if (results.every((r) => r.status === "rejected")) {
    throw new Error("no feed answered");
  }
  return items;
}

function model(key: string) {
  return async (task: Task, note: string): Promise<Extraction> => {
    const res = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: args.model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: task.system },
          { role: "user", content: note },
        ],
      }),
      signal: AbortSignal.timeout(MODEL_TIMEOUT),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`deepseek: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
    const reply = (
      JSON.parse(text) as { choices: { message: { content: string } }[] }
    ).choices[0]?.message.content;
    if (!reply) throw new Error("deepseek gave an empty reply");
    return parseExtraction(reply);
  };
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
  const token = await readSecret("HARVEST_TOKEN", "harvest.token");
  if (!token && !dryRun) throw new Error("no HARVEST_TOKEN");
  const key = await readSecret("DEEPSEEK_API_KEY", "deepseek.key");
  if (!key) throw new Error("no DEEPSEEK_API_KEY");
  const extract = model(key);
  const call = api(token);
  const { allowPersons } = token
    ? await call<{ allowPersons: boolean }>("/setup")
    : { allowPersons: false };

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
  const candidates: { item: FeedItem; domain: string }[] = [];
  for (const item of await readFeeds()) {
    if (seen.has(item.ref)) continue;
    seen.add(item.ref);
    const domain = pickDomain(item.title, item.description, terms);
    if (domain) candidates.push({ item, domain });
  }
  const known = token
    ? new Set(
        (
          await call<{ known: string[] }>("/known", {
            refs: candidates.map((c) => c.item.ref),
          })
        ).known,
      )
    : new Set<string>();
  const fresh = candidates
    .filter((c) => !known.has(c.item.ref))
    .sort((a, b) =>
      (b.item.published ?? "").localeCompare(a.item.published ?? ""),
    )
    .slice(0, limit);
  console.log(
    `${seen.size} items, ${candidates.length} on a domain, ${fresh.length} new`,
  );

  const tally = { stored: 0, skipped: 0, failed: 0 };
  await pool(fresh, concurrency, async ({ item, domain }) => {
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
      const x = await extract(tasks.get(domain)!, noteText(item, text));
      const doc = toDocument(item, domain, x);
      if (dryRun) {
        console.log(JSON.stringify({ relevant: x.relevant, ...doc }));
        return;
      }
      if (!x.relevant) {
        await call("/skip", { ref: item.ref, reason: `off ${domain}` });
        tally.skipped++;
        console.log(`skip ${item.ref}`);
        return;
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
    } catch (err) {
      tally.failed++;
      console.error(`failed ${item.ref}: ${err}`);
    }
  });
  console.log(
    `stored ${tally.stored}, skipped ${tally.skipped}, failed ${tally.failed}`,
  );
  if (fresh.length > 0 && tally.failed === fresh.length) process.exit(1);
}

await main();
