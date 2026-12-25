import { decodeEntities } from "./entities.ts";
import { htmlToText, limaDate } from "./article.ts";
import { OFF_TOPIC, type Source } from "./sources.ts";
import type { Story } from "./store.ts";

/** An entry of a sitemap or a sitemap index. */
export type Entry = { url: string; changed?: string };

const cdata = (s: string) =>
  decodeEntities(s.replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "").trim());

export function sitemapEntries(xml: string): Entry[] {
  return [...xml.matchAll(/<(url|sitemap)>([\s\S]*?)<\/\1>/g)].flatMap((m) => {
    const loc = /<loc>([\s\S]*?)<\/loc>/.exec(m[2]!)?.[1];
    const date = /<(?:lastmod|news:publication_date)>([\s\S]*?)<\//.exec(
      m[2]!,
    )?.[1];
    return loc ? [{ url: cdata(loc), changed: date && cdata(date) }] : [];
  });
}

/** The story address without tracking, so two listings of it are one. */
export function clean(url: string, base: string): string | undefined {
  try {
    const u = new URL(url, base);
    if (!/^https?:$/.test(u.protocol)) return undefined;
    u.protocol = "https:";
    u.search = "";
    u.hash = "";
    return u.href;
  } catch {
    return undefined;
  }
}

/** The links of an HTML page or the entries of a sitemap. */
export function pageEntries(body: string): Entry[] {
  return /<(urlset|sitemapindex)/.test(body.slice(0, 2000))
    ? sitemapEntries(body)
    : [...body.matchAll(/href=["']([^"'#]+)["']/g)].map((m) => ({
        url: decodeEntities(m[1]!),
      }));
}

type FoundStory = {
  display_date: string;
  websites: Record<string, { website_url?: string }>;
};

/**
 * The results of a search page of the El Comercio group, without the links
 * around them. Trome writes them only as HTML, the others also as data.
 */
export function searchEntries(body: string): Entry[] {
  const data = /Fusion\.globalContent=(\{.*?\});Fusion\./s.exec(body)?.[1];
  if (data) {
    const { content_elements: found = [] } = JSON.parse(data) as {
      content_elements?: FoundStory[];
    };
    return found.flatMap((story) => {
      const url = Object.values(story.websites)[0]?.website_url;
      return url ? [{ url, changed: story.display_date }] : [];
    });
  }
  const results =
    /story-item__title[^>]*href="([^"]+)"(?:(?!story-item__title).)*?(\d\d)\/(\d\d)\/(20\d\d)/gs;
  return [...body.matchAll(results)].map(([, url, day, month, year]) => ({
    url: decodeEntities(url!),
    changed: `${year}-${month}-${day}`,
  }));
}

/**
 * The entries that are stories of the source. `dated` says that an entry
 * changed the day its story was published.
 */
export function listedStories(
  entries: Entry[],
  base: string,
  source: Source,
  from: string,
  dated: boolean,
): Story[] {
  const host = new URL(base).host;
  const seen = new Set<string>();
  const out: Story[] = [];
  for (const e of entries) {
    const url = clean(e.url, base);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const u = new URL(url);
    if (u.host.replace(/^www\./, "") !== host.replace(/^www\./, "")) continue;
    if (OFF_TOPIC.test(u.pathname)) continue;
    // A story's slug is a sentence; section and tag pages have short ones.
    const slug = u.pathname
      .replace(/(\/\d+(\.html)?)?\/?$/, "")
      .split("/")
      .pop()!;
    if (slug.split("-").length < 4) continue;
    if (source.keep && !source.keep.test(url)) continue;
    // A story changes after it is published, never before.
    const changed = limaDate(e.changed);
    if (changed && changed < from) continue;
    out.push({ url, published: dated ? changed : undefined });
  }
  return out;
}

type WpPost = {
  link: string;
  date: string;
  title: { rendered: string };
  content: { rendered: string };
};

const SPANISH = new Set(
  "de la el los las en del por para con que un una al y se su es lo como más fue".split(
    " ",
  ),
);

/**
 * Whether a text is long enough to tell its language and is not Spanish. These
 * words are a quarter or more of a Spanish story and under a tenth of others.
 */
function foreign(text: string): boolean {
  const words =
    text
      .slice(0, 1500)
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  const spanish = words.filter((word) => SPANISH.has(word)).length;
  return words.length >= 30 && spanish / words.length < 0.1;
}

/** Intruders publish advertising in other languages on local outlets. */
export function wordpressStories(json: string): Story[] {
  return (JSON.parse(json) as WpPost[])
    .filter((p) => !OFF_TOPIC.test(new URL(p.link).pathname))
    .map((p) => ({
      url: clean(p.link, p.link)!,
      title: htmlToText(p.title.rendered),
      published: limaDate(p.date),
      text: htmlToText(p.content.rendered),
    }))
    .filter((story) => !foreign(story.text));
}

/** The day's news in gob.pe's search, which answers with links in HTML. */
export function gobpeStories(json: string): Story[] {
  const { results } = JSON.parse(json).data.attributes as {
    results: { url: string }[];
  };
  return results.flatMap((r) => {
    const href = /href="([^"]+)"/.exec(r.url)?.[1];
    const url = href && clean(href, "https://www.gob.pe");
    return url && url.includes("/noticias/") ? [{ url }] : [];
  });
}
