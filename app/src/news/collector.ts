import { decodeBody } from "./entities.ts";
import { readPage } from "./article.ts";
import {
  gobpeStories,
  listedStories,
  sitemapEntries,
  wordpressStories,
} from "./listing.ts";
import type { PageStore } from "./pages.ts";
import type { Source } from "./sources.ts";
import type { NewsStore, Story } from "./store.ts";

/** Not a browser's name: Cloudflare blocks a program that claims to be one. */
const USER_AGENT = "news-reader/1.0";
const DELAY = 1000;
const MAX_BACKOFF = 10 * 60_000;
/** Refusals of one page after which the outlet rests until the next pass. */
const PATIENCE = 6;
/** Stories one pass asks for, so the newest are listed again meanwhile. */
const PASS_STORIES = 1000;
/** Pages one pass asks for again, of crime stories that have only their text. */
const PASS_PAGES = 250;

type Answer =
  | { kind: "ok"; body: string; bytes: Uint8Array; type: string | null }
  | { kind: "missing" }
  | { kind: "broken" };
type Reply = Answer | { kind: "refused"; reason: string };

export type Fetch = (url: string) => Promise<Response>;

const politeFetch: Fetch = (url) =>
  fetch(url, {
    headers: { "user-agent": USER_AGENT, "accept-language": "es-PE,es" },
    signal: AbortSignal.timeout(45_000),
  });

class Refused extends Error {}

/** Every day from `from` to `to`, newest first. */
export function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (
    let t = Date.parse(`${to}T12:00:00Z`);
    t >= Date.parse(`${from}T00:00:00Z`);
    t -= 86_400_000
  ) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Reads one outlet, one request at a time. */
export class OutletCollector {
  private next = 0;

  constructor(
    private readonly source: Source,
    private readonly store: NewsStore,
    private readonly pages: PageStore,
    private readonly from: string,
    private readonly log: (line: string) => void,
    private readonly fetcher: Fetch = politeFetch,
    private readonly wait: (ms: number) => Promise<unknown> = Bun.sleep,
  ) {}

  /**
   * Lists what is new or was never listed, then fetches the pages that analysts
   * miss and the stories that are pending. `more`
   * says that the pass ended with stories left to fetch.
   */
  async pass(today: string): Promise<{ stored: number; more: boolean }> {
    try {
      await this.list(today);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      this.log(`${this.source.outlet}: listing stopped, ${e.message}`);
    }
    try {
      await this.fetchPages();
      return await this.fetchPending();
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      this.log(`${this.source.outlet}: fetching stopped, ${e.message}`);
      return { stored: 0, more: false };
    }
  }

  private async list(today: string) {
    const s = this.source;
    // Late edits and time zones still move stories of the last two days.
    const recent = new Set(days(this.from, today).slice(0, 2));
    if (s.kind === "month") {
      const months = new Set(days(this.from, today).map((d) => d.slice(0, 7)));
      for (const month of months) {
        const final = ![...recent].some((d) => d.startsWith(month));
        for (const url of s.pages(month)) await this.page(url, final);
      }
      return;
    }
    if (s.kind === "recent") {
      for (const url of s.pages) await this.page(url, false);
      return;
    }
    if (s.kind === "sitemap") {
      if (s.news) await this.page(s.news, false);
      const reply = await this.get(s.index);
      if (reply.kind !== "ok") {
        this.log(`${s.outlet}: no sitemap at ${s.index}`);
        return;
      }
      const children = sitemapEntries(reply.body)
        .filter((e) => s.child.test(e.url))
        .filter((e) => !e.changed || e.changed.slice(0, 10) >= this.from);
      for (const { url, changed } of children.reverse()) {
        await this.page(url, true, `${url}@${changed ?? ""}`);
      }
      return;
    }
    for (const day of days(this.from, today)) {
      const final = !recent.has(day);
      if (s.kind === "day") {
        for (const url of s.pages(day)) await this.page(url, final, url, day);
      } else if (s.kind === "wordpress") {
        await this.page(
          `https://${s.host}/wp-json/wp/v2/posts?per_page=100&_fields=link,date,title,content&after=${day}T00:00:00&before=${day}T23:59:59`,
          final,
          day,
          day,
          wordpressStories,
        );
      } else {
        const date = day.split("-").reverse().join("-");
        await this.page(
          `https://www.gob.pe/busquedas.json?contenido[]=noticias&institucion[]=${s.institution}&desde=${date}&hasta=${date}`,
          final,
          day,
          day,
          gobpeStories,
        );
      }
    }
  }

  private async page(
    url: string,
    final: boolean,
    key = url,
    day?: string,
    parse: (body: string) => Story[] = (body) =>
      listedStories(body, url, this.source, this.from),
  ) {
    const { outlet } = this.source;
    if (this.store.hasListing(outlet, key)) return;
    const reply = await this.get(url);
    if (reply.kind !== "ok") return;
    let stories: Story[];
    try {
      stories = parse(reply.body);
    } catch (e) {
      this.log(`${outlet}: unreadable listing ${url}: ${(e as Error).message}`);
      return;
    }
    // The page's own date replaces the listing's day when it declares one.
    const dated = stories.map((story) => ({
      ...story,
      published: story.published ?? day,
    }));
    this.store.addListing(outlet, key, dated, final);
  }

  private async fetchPages() {
    for (const story of this.pages.wanted(this.source.outlet, PASS_PAGES)) {
      const reply = await this.get(story.url);
      if (reply.kind === "ok") this.pages.keep(story, reply.bytes, reply.type);
      else if (reply.kind === "missing") this.pages.gone(story.id);
      else this.pages.failed(story.id);
    }
  }

  private async fetchPending() {
    const { outlet } = this.source;
    let stored = 0;
    for (const story of this.store.pending(outlet, PASS_STORIES)) {
      const { url } = story;
      const reply = await this.get(url);
      if (reply.kind === "ok") {
        const page = this.readable(url, reply.body);
        if (!page) {
          this.store.failed(url);
          continue;
        }
        if (this.store.save(url, page))
          this.pages.keep(story, reply.bytes, reply.type);
        stored += 1;
      } else if (reply.kind === "missing") this.store.gone(url);
      else if (reply.kind === "broken") this.store.failed(url);
    }
    const more =
      this.store.pending(outlet, 1).length > 0 ||
      this.pages.wanted(outlet, 1).length > 0;
    return { stored, more };
  }

  /** A page that breaks the parser must not hold back the rest of the outlet. */
  private readable(url: string, body: string) {
    try {
      return readPage(body);
    } catch (e) {
      this.log(
        `${this.source.outlet}: unreadable story ${url}: ${(e as Error).message}`,
      );
      return null;
    }
  }

  /** Asks again after a growing wait while the outlet refuses. */
  private async get(url: string): Promise<Answer> {
    for (let refusals = 1; ; refusals++) {
      const now = Date.now();
      const at = Math.max(now, this.next);
      this.next = at + (this.source.delay ?? DELAY);
      if (at > now) await this.wait(at - now);
      const reply = await this.read(url);
      if (reply.kind !== "refused") return reply;
      if (refusals >= PATIENCE) throw new Refused(`${reply.reason} at ${url}`);
      await this.wait(Math.min(5000 * 3 ** (refusals - 1), MAX_BACKOFF));
    }
  }

  private async read(url: string): Promise<Reply> {
    try {
      const res = await this.fetcher(url);
      if (res.ok) {
        // Some outlets send a removed story to their front page.
        if (res.redirected && new URL(res.url).pathname === "/")
          return { kind: "missing" };
        const type = res.headers.get("content-type");
        const buffer = await res.arrayBuffer();
        return {
          kind: "ok",
          body: decodeBody(buffer, type),
          bytes: new Uint8Array(buffer),
          type,
        };
      }
      if (res.status === 404 || res.status === 410) return { kind: "missing" };
      if (res.status === 429 || res.status === 403) {
        return { kind: "refused", reason: `HTTP ${res.status}` };
      }
      return { kind: "broken" };
    } catch (e) {
      return { kind: "refused", reason: (e as Error).message };
    }
  }
}
