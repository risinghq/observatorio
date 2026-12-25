import { decodeBody } from "./entities.ts";
import { limaDate, readPage } from "./article.ts";
import {
  clean,
  gobpeStories,
  listedStories,
  pageEntries,
  searchEntries,
  sitemapEntries,
  wordpressStories,
} from "./listing.ts";
import type { PageStore } from "./pages.ts";
import {
  OFF_TOPIC,
  type ArchiveHistory,
  type NumberHistory,
  type SearchHistory,
  type Source,
} from "./sources.ts";
import type { NewsStore, Story } from "./store.ts";
import {
  savedEntries,
  SEARCH_LIMIT,
  SEARCH_TIMEOUT,
  searchUrl,
} from "./wayback.ts";

/** Not a browser's name: Cloudflare blocks a program that claims to be one. */
const USER_AGENT = "news-reader/1.0";
const DELAY = 1000;
/**
 * Pages asked for before the first one answers. The delay between requests
 * still sets the pace, so a slow outlet no longer halves it.
 */
const LANES = 3;
const MAX_BACKOFF = 10 * 60_000;
/** Refusals of one page after which the outlet rests until the next pass. */
const PATIENCE = 6;
/** Stories one pass asks for, so the newest are listed again meanwhile. */
const PASS_STORIES = 1000;
/** Pages one pass asks for again, of crime stories that have only their text. */
const PASS_PAGES = 250;
/** Story numbers that are read, and recorded as read, together. */
const BLOCK = 100;
const PASS_BLOCKS = 10;
/** Server errors in a block that may mean an outage. */
const MAX_BROKEN = 20;
const NUMBER_TRIES = 3;
/** Pages of an outlet's search that one pass reads. */
const PASS_SEARCHES = 50;
/** Failed pages in a row that mean an outage; Trome never serves some pages. */
const MAX_FAILED_PAGES = 3;
const SEARCH_TRIES = 3;
/** Days the archive gets to index the copies of a month that ended. */
const SETTLE_DAYS = 7;

type Answer =
  | {
      kind: "ok";
      /** Where the outlet's redirects ended. */
      url: string;
      body: string;
      bytes: Uint8Array;
      type: string | null;
    }
  | { kind: "missing" }
  | { kind: "broken" };
type Reply = Answer | { kind: "refused"; reason: string };

export type Fetch = (url: string, timeout?: number) => Promise<Response>;

const politeFetch: Fetch = (url, timeout = 45_000) =>
  fetch(url, {
    headers: { "user-agent": USER_AGENT, "accept-language": "es-PE,es" },
    signal: AbortSignal.timeout(timeout),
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

/** Works through the items in order, `LANES` at once, until one throws. */
async function inLanes<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = items.values();
  let failed: { error: unknown } | undefined;
  const lane = async () => {
    for (const item of queue) {
      if (failed) return;
      try {
        await work(item);
      } catch (error) {
        failed ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  if (failed) throw failed.error;
}

/**
 * The stories in order. Numbers grow with time, so a story without a date takes
 * that of the dated one before it, or of the first dated one.
 */
function dateByNeighbour(found: Map<number, Story>): Story[] {
  const stories = [...found].sort(([a], [b]) => a - b).map(([, s]) => s);
  let date = stories.find((s) => s.published)?.published;
  return stories.map((story) => {
    date = story.published ?? date;
    return { ...story, published: date };
  });
}

/** Reads one outlet at its own pace. */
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
   * miss and the stories that are pending. With none pending, it goes further
   * back in the outlet's history. `more` says that the pass left work to do now.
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
      const pass = await this.fetchPending();
      return pass.more ? pass : { ...pass, more: await this.goBack(today) };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      this.log(`${this.source.outlet}: fetching stopped, ${e.message}`);
      return { stored: 0, more: false };
    }
  }

  private async list(today: string) {
    const s = this.source;
    for (const url of s.latest ?? []) await this.latest(url);
    if (s.kind === "recent") return;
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
    if (s.kind === "sitemap") {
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
        const only = s.only ? `&categories=${s.only}` : "";
        const without =
          (s.without ? `&categories_exclude=${s.without}` : "") +
          (s.withoutAuthors ? `&author_exclude=${s.withoutAuthors}` : "");
        await this.page(
          `https://${s.host}/wp-json/wp/v2/posts?per_page=100&_fields=link,date,title,content&after=${day}T00:00:00&before=${day}T23:59:59${only}${without}`,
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

  private latest(url: string) {
    return this.page(url, false, url, undefined, (body) =>
      listedStories(pageEntries(body), url, this.source, this.from, true),
    );
  }

  private async page(
    url: string,
    final: boolean,
    key = url,
    day?: string,
    parse: (body: string) => Story[] = (body) =>
      listedStories(pageEntries(body), url, this.source, this.from, false),
  ) {
    const { outlet } = this.source;
    if (this.store.hasListing(outlet, key)) return;
    const reply = await this.get(url);
    if (reply.kind === "missing" && this.source.kind === "day") {
      // The outlet has no page for a day, or a part of it, without stories.
      this.store.addListing(outlet, key, [], final);
    }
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
    const wanted = this.pages.wanted(this.source.outlet, PASS_PAGES);
    await inLanes(wanted, async (story) => {
      const reply = await this.get(story.url);
      if (reply.kind === "ok") this.pages.keep(story, reply.bytes, reply.type);
      else if (reply.kind === "missing") this.pages.gone(story.id);
      else this.pages.failed(story.id);
    });
  }

  private async fetchPending() {
    const { outlet } = this.source;
    let stored = 0;
    await inLanes(this.store.pending(outlet, PASS_STORIES), async (story) => {
      const { url } = story;
      const reply = await this.get(url);
      if (reply.kind === "missing") return this.store.gone(url);
      const page = reply.kind === "ok" && this.readable(url, reply.body);
      if (reply.kind !== "ok" || !page) return this.store.failed(url);
      if (this.store.save(url, page))
        this.pages.keep(story, reply.bytes, reply.type);
      stored += 1;
    });
    const more =
      this.store.pending(outlet, 1).length > 0 ||
      this.pages.wanted(outlet, 1).length > 0;
    return { stored, more };
  }

  /** Says whether there is more history to read at once. */
  private async goBack(today: string): Promise<boolean> {
    const { history } = this.source;
    if (!history) return false;
    if (history.by === "number") return this.readNumbers(history);
    if (history.by === "search") return this.readSearch(history);
    return this.searchArchive(history, today);
  }

  private async readNumbers(history: NumberHistory): Promise<boolean> {
    const { outlet } = this.source;
    const blocks: number[] = [];
    const newest = history.last - (history.last % BLOCK);
    for (let n = newest; n + BLOCK > history.first; n -= BLOCK) {
      if (!this.store.hasListing(outlet, `numbers:${n}`)) blocks.push(n);
    }

    let outage = false;
    for (const block of blocks.slice(0, PASS_BLOCKS)) {
      const numbers = Array.from({ length: BLOCK }, (_, i) => block + i).filter(
        (n) => n >= history.first && n <= history.last,
      );
      const { found, broken } = await this.readBlock(history, numbers);
      const stories = dateByNeighbour(found);
      const final = broken < MAX_BROKEN || (await this.stillGives(found));
      if (broken) {
        this.log(`${outlet}: ${broken} broken stories from number ${block}`);
      }
      this.store.addListing(outlet, `numbers:${block}`, stories, final);
      outage ||= !final;
    }
    return !outage && blocks.length > PASS_BLOCKS;
  }

  /**
   * The stories behind the numbers. El Peruano answers 502 for most numbers it
   * never used and, now and then, for a story it has, so while the outlet does
   * give stories, only the broken numbers are asked for again.
   */
  private async readBlock(history: NumberHistory, numbers: number[]) {
    const found = new Map<number, Story>();
    let pending = numbers;

    for (let round = 0; round < NUMBER_TRIES && pending.length; round++) {
      const broken: number[] = [];
      await inLanes(pending, async (n) => {
        const reply = await this.first(history.urls(n));
        if (reply.kind === "broken") broken.push(n);
        const story = reply.kind === "ok" && this.numbered(n, reply);
        if (story) found.set(n, story);
      });
      pending = broken;
      if (!found.size) break;
    }
    return { found, broken: pending.length };
  }

  /** Whether a story just found opens again: no outage began meanwhile. */
  private async stillGives(found: Map<number, Story>): Promise<boolean> {
    const [story] = found.values();
    return !!story && (await this.get(story.url)).kind === "ok";
  }

  /** The story, unless the outlet answered with something else. */
  private numbered(
    n: number,
    reply: Answer & { kind: "ok" },
  ): Story | undefined {
    const url = this.fullAddress(reply);
    if (!url.includes(String(n))) return undefined;
    if (OFF_TOPIC.test(new URL(url).pathname)) return undefined;
    const page = this.readable(url, reply.body);
    return page ? { url, ...page } : undefined;
  }

  /** The first address that has a page. */
  private async first(urls: string[]): Promise<Answer> {
    for (const url of urls) {
      const reply = await this.get(url);
      if (reply.kind !== "missing") return reply;
    }
    return { kind: "missing" };
  }

  /**
   * The address the outlet lists the story under. One that does not redirect
   * there names it in the page, sometimes without the www.
   */
  private fullAddress({ url, body }: Answer & { kind: "ok" }): string {
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(body)?.[1];
    const named = canonical && clean(canonical, url);
    if (!named || !named.includes(`${new URL(url).pathname.split("/").pop()}-`))
      return clean(url, url)!;
    const full = new URL(named);
    full.host = new URL(url).host;
    return full.href;
  }

  /** Reads the results of each word until they are older than the corpus. */
  private async readSearch(history: SearchHistory): Promise<boolean> {
    const { outlet } = this.source;
    let read = 0;
    for (const word of history.words) {
      if (this.store.hasListing(outlet, `search:${word}`)) continue;
      let failed = 0;
      for (let page = 1; ; page++) {
        const url = history.url(word, page);
        if (this.store.hasListing(outlet, url)) continue;
        if (read === PASS_SEARCHES) return true;

        const reply = await this.get(url);
        const entries = reply.kind === "ok" ? searchEntries(reply.body) : [];
        read += 1;
        if (reply.kind !== "ok" || (page === 1 && !entries.length)) {
          this.log(`${outlet}: no search results at ${url}`);
          failed += 1;
          if (page === 1 || failed === MAX_FAILED_PAGES) return false;
          continue;
        }
        failed = 0;

        const stories = listedStories(
          entries,
          url,
          this.source,
          this.from,
          true,
        );
        this.store.addListing(outlet, url, stories, true);
        if (entries.every((e) => (limaDate(e.changed) ?? "") < this.from)) {
          this.store.addListing(outlet, `search:${word}`, [], true);
          break;
        }
      }
    }
    return read > 0;
  }

  private async searchArchive(
    history: ArchiveHistory,
    today: string,
  ): Promise<boolean> {
    const { outlet } = this.source;
    const settled = days(this.from, today)[SETTLE_DAYS]?.slice(0, 7) ?? "";
    const months = [
      ...new Set(days(this.from, today).map((d) => d.slice(0, 7))),
    ].filter((month) => month < settled);
    const [next, ...rest] = months
      .map((month) => searchUrl(history.prefix(month), month))
      .filter((url) => !this.store.hasListing(outlet, url));
    if (!next) return false;

    const body = await this.search(next);
    if (body === undefined) {
      this.log(`${outlet}: the archive did not answer ${next}`);
      return false;
    }
    const entries = savedEntries(body, history.host);
    if (entries.length >= SEARCH_LIMIT) {
      this.log(`${outlet}: the archive cut ${next}`);
    }
    const stories = listedStories(
      entries,
      `https://${history.host}/`,
      this.source,
      this.from,
      false,
    );
    this.store.addListing(outlet, next, stories, true);
    return stories.length > 0 || rest.length > 0;
  }

  private async search(url: string): Promise<string | undefined> {
    for (let tries = 1; ; tries++) {
      const reply = await this.read(url, SEARCH_TIMEOUT);
      if (reply.kind === "ok") return reply.body;
      if (tries === SEARCH_TRIES) return undefined;
      await this.wait(tries * 30_000);
    }
  }

  /** A page that breaks the parser must not hold back the rest of the outlet. */
  private readable(url: string, body: string) {
    const { shownDate } = this.source;
    try {
      const page = readPage(body);
      return shownDate
        ? { ...page, published: shownDate({ url, html: body }) }
        : page;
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
      // Every lane waits, not only the one that was refused.
      const pause = Math.min(5000 * 3 ** (refusals - 1), MAX_BACKOFF);
      this.next = Math.max(this.next, Date.now() + pause);
    }
  }

  private async read(url: string, timeout?: number): Promise<Reply> {
    try {
      const res = await this.fetcher(url, timeout);
      if (res.ok) {
        // Some outlets send a removed story to their front page.
        if (res.redirected && new URL(res.url).pathname === "/")
          return { kind: "missing" };
        const type = res.headers.get("content-type");
        const buffer = await res.arrayBuffer();
        return {
          kind: "ok",
          url: res.url || url,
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
