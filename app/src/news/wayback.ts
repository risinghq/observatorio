import type { Entry } from "./listing.ts";

/** Addresses one search returns at most; a month of an outlet has under 3,000. */
export const SEARCH_LIMIT = 20_000;
/** A busy month takes the archive about half a minute. */
export const SEARCH_TIMEOUT = 120_000;

/**
 * The Wayback Machine's index of the addresses under a prefix that it saved
 * from a month (YYYY-MM) on.
 */
export function searchUrl(prefix: string, month: string): string {
  const query = new URLSearchParams({
    url: `${prefix}*`,
    from: month.replace("-", ""),
    filter: "statuscode:200",
    collapse: "urlkey",
    fl: "timestamp,original",
    limit: String(SEARCH_LIMIT),
  });
  return `https://web.archive.org/cdx/search/cdx?${query}`;
}

/** The addresses a search answered with, written as the outlet writes them. */
export function savedEntries(body: string, host: string): Entry[] {
  return body.split("\n").flatMap((line) => {
    const [time, original] = line.trim().split(" ");
    if (!original || !/^\d{14}$/.test(time!) || !URL.canParse(original)) {
      return [];
    }
    const url = new URL(original);
    url.host = host;
    url.port = "";
    url.pathname = url.pathname.replace(/\/amp\/?$/, "").replace(/\/+$/, "");
    return [{ url: url.href }];
  });
}
