import type { Entry } from "./listing.ts";
import type { ArchiveHistory, Search } from "./sources.ts";

/** Addresses one search returns at most; a month of an outlet has under 3,000. */
export const SEARCH_LIMIT = 20_000;
/** A busy month takes the archive about half a minute. */
export const SEARCH_TIMEOUT = 120_000;

const stamp = (month: string) => month.replace("-", "");

/** The Wayback Machine's index of the addresses it saved under a prefix. */
export function searchUrl({ prefix, from, to }: Search): string {
  const query = new URLSearchParams({
    url: `${prefix}*`,
    ...(from && { from: stamp(from) }),
    ...(to && { to: stamp(to) }),
    filter: "statuscode:200",
    collapse: "urlkey",
    fl: "timestamp,original",
    limit: String(SEARCH_LIMIT),
  });
  return `https://web.archive.org/cdx/search/cdx?${query}`;
}

/** The addresses a search answered with, written as the outlet writes them. */
export function savedEntries(body: string, history: ArchiveHistory): Entry[] {
  const entries = body.split("\n").flatMap((line) => {
    const [time, original] = line.trim().split(" ");
    if (!original || !/^\d{14}$/.test(time!) || !URL.canParse(original)) {
      return [];
    }
    const url = new URL(original);
    url.host = history.host;
    url.port = "";
    url.pathname = url.pathname
      .replace(/\/amp\/?$/, "/")
      .replace(/\/*$/, history.slash ? "/" : "");
    const [, y, m, d, h] = /^(....)(..)(..)(..)/.exec(time!)!;
    return [{ url: url.href, changed: `${y}-${m}-${d}T${h}:00:00Z` }];
  });
  return history.dated ? firstSeen(entries) : entries;
}

const storyNumber = (e: Entry) => Number(/\/(\d+)-/.exec(e.url)?.[1] ?? 0);

/**
 * Dates each story by its first copy. Story numbers grow with time, so a story
 * is no newer than the first copy of any story numbered above it.
 */
function firstSeen(entries: Entry[]): Entry[] {
  let earliest = "9";
  return entries
    .sort((a, b) => storyNumber(b) - storyNumber(a))
    .map((e) => {
      if (e.changed! < earliest) earliest = e.changed!;
      return { url: e.url, changed: earliest };
    });
}

let turn: Promise<unknown> = Promise.resolve();

/** Runs one search at a time, whichever outlet asks. */
export function inTurn<T>(search: () => Promise<T>): Promise<T> {
  const mine = turn.then(search);
  turn = mine.catch(() => {});
  return mine;
}
