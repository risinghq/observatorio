import { XMLParser } from "fast-xml-parser";

import {
  canonicalRef,
  decodeEntities,
  limaDay,
  type FeedItem,
} from "./feeds.ts";

/**
 * An outlet whose sitemaps reach back by month. Only Infobae and Exitosa
 * answer for 2024; the other outlets' sitemaps list the last days only
 * (docs/harvest.md).
 */
export type Archive = {
  outlet: string;
  /** The sitemap URLs that list the month's stories. */
  urls(month: string): string[];
  /** Whether a listed URL is a story the harvest reads. */
  keep(ref: string): boolean;
};

const pad = (n: number) => String(n).padStart(2, "0");

function daysIn(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}

export const ARCHIVES: Archive[] = [
  {
    // One sitemap per day for all of Infobae, ordered by last change.
    outlet: "Infobae",
    urls: (month) =>
      Array.from(
        { length: daysIn(month) },
        (_, i) =>
          `https://www.infobae.com/arc/outboundfeeds/sitemap/${month}-${pad(i + 1)}/`,
      ),
    keep: (ref) => new URL(ref).pathname.startsWith("/peru/"),
  },
  {
    outlet: "Exitosa",
    urls: (month) => [
      `https://www.exitosanoticias.pe/sitemapNoticias${month.replace("-", "")}.xml`,
    ],
    keep: (ref) => /-n\d+$/.test(new URL(ref).pathname),
  },
];

/** The months from `to` back to `from`, both YYYY-MM, newest first. */
export function months(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = to.split("-").map(Number) as [number, number];
  while (`${y}-${pad(m)}` >= from) {
    out.push(`${y}-${pad(m)}`);
    m -= 1;
    if (m === 0) [y, m] = [y - 1, 12];
  }
  return out;
}

/** The YYYY-MM-DD a URL path carries, as Infobae's /peru/2024/03/12/ does. */
function pathDay(path: string): string | undefined {
  const m = /\/(20\d\d)\/(\d\d)\/(\d\d)\//.exec(path);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

/**
 * A title from the URL's last segment. The keyword filter reads it before the
 * page is fetched; the page's own title replaces it before tagging.
 */
export function slugTitle(path: string): string {
  const slug = path.replace(/\/$/, "").split("/").pop() ?? "";
  return decodeURIComponent(slug)
    .replace(/-n\d+$/, "")
    .replace(/-/g, " ")
    .trim();
}

const parser = new XMLParser({ ignoreAttributes: true });

/**
 * The month's stories in an archive sitemap. Infobae lists a story again on
 * the day it changed, so a story outside the month is left out; the URL date
 * decides. Exitosa's URLs carry no date and its monthly file lists its month.
 */
export function parseArchive(
  xml: string,
  archive: Archive,
  month: string,
): FeedItem[] {
  const urls = parser.parse(xml)?.urlset?.url ?? [];
  const out: FeedItem[] = [];
  for (const u of Array.isArray(urls) ? urls : [urls]) {
    const ref = canonicalRef(String(u?.loc ?? ""));
    if (!ref || !archive.keep(ref)) continue;
    const path = new URL(ref).pathname;
    const day = pathDay(path);
    if (day && !day.startsWith(month)) continue;
    const title = slugTitle(path);
    if (!title) continue;
    out.push({
      ref,
      outlet: archive.outlet,
      title,
      published: day,
      description: "",
    });
  }
  return out;
}

function meta(html: string, key: string): string | undefined {
  const tag = new RegExp(
    `<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`,
    "i",
  ).exec(html)?.[0];
  const m = tag && /content=(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  const content = m ? (m[1] ?? m[2]) : undefined;
  return content ? decodeEntities(content).trim() : undefined;
}

/**
 * The item with the title, description and day its page declares. An
 * archive item has only its URL, and the tagger and reviewers read the title.
 */
export function withPageMeta(item: FeedItem, html: string): FeedItem {
  const published = meta(html, "article:published_time");
  return {
    ...item,
    title: meta(html, "og:title") ?? item.title,
    description: meta(html, "og:description") ?? item.description,
    published: item.published ?? (published ? limaDay(published) : undefined),
  };
}
