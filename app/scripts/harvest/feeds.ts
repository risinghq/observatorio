import { XMLParser } from "fast-xml-parser";

export type Source = { outlet: string; url: string };

// Peruvian outlets whose feeds answered on 2026-11-24. Perú21 refuses
// scripted reads, and Ojo Público, Exitosa and Canal N publish no feed.
export const SOURCES: Source[] = [
  {
    outlet: "Infobae Perú",
    url: "https://www.infobae.com/arc/outboundfeeds/rss/category/peru/",
  },
  { outlet: "RPP", url: "https://rpp.pe/rss" },
  { outlet: "La República", url: "https://larepublica.pe/rss/sociedad.xml" },
  {
    outlet: "El Comercio",
    url: "https://elcomercio.pe/arcio/rss/category/lima/",
  },
  { outlet: "Correo", url: "https://diariocorreo.pe/arcio/rss/" },
  { outlet: "Trome", url: "https://trome.com/arcio/rss/" },
  { outlet: "Andina", url: "https://andina.pe/agencia/rss/3.xml" },
  { outlet: "Convoca", url: "https://convoca.pe/rss.xml" },
  { outlet: "IDL-Reporteros", url: "https://www.idl-reporteros.pe/feed/" },
  { outlet: "El Tiempo", url: "https://eltiempo.pe/feed/" },
  {
    outlet: "Diario Sin Fronteras",
    url: "https://www.diariosinfronteras.com.pe/feed/",
  },
];

// Google News sitemaps that list each section's stories of the last few days,
// further back than the feeds reach. `--backfill` reads them.
export const BACKFILL: Source[] = [
  ...["lima", "peru", "politica"].map((s) => ({
    outlet: "El Comercio",
    url: `https://elcomercio.pe/sitemap/news/${s}/?outputType=xml`,
  })),
  ...["peru", "edicion"].map((s) => ({
    outlet: "Correo",
    url: `https://diariocorreo.pe/sitemap/news/${s}/?outputType=xml`,
  })),
  {
    outlet: "Trome",
    url: "https://trome.com/sitemap/news/actualidad/?outputType=xml",
  },
  ...["sociedad", "politica"].map((s) => ({
    outlet: "La República",
    url: `https://larepublica.pe/sitemap/${s}.xml`,
  })),
  { outlet: "Andina", url: "https://andina.pe/agencia/news-sitemap.xml" },
];

export type FeedItem = {
  ref: string;
  outlet: string;
  title: string;
  published?: string;
  description: string;
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  htmlEntities: true,
  processEntities: true,
});

function list<T>(v: T | T[] | undefined): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

function str(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (v && typeof v === "object" && "#text" in v) return str(v["#text"]);
  return "";
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Decodes the HTML entities a feed or article leaves in its text. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code =
        e[1] === "x" || e[1] === "X"
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** The calendar day in Lima, which is the day the outlet printed. */
export function limaDay(date: string): string | undefined {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString("en-CA", { timeZone: "America/Lima" });
}

/** The article URL without its fragment and tracking parameters. */
export function canonicalRef(link: string): string | null {
  try {
    const url = new URL(link.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    for (const k of [...url.searchParams.keys()]) {
      if (k.startsWith("utm_") || k === "ref" || k === "outputType") {
        url.searchParams.delete(k);
      }
    }
    return url.toString();
  } catch {
    return null;
  }
}

function atomLink(v: unknown): string {
  const links = list(v as Record<string, string> | Record<string, string>[]);
  const alt = links.find((l) => !l["@rel"] || l["@rel"] === "alternate");
  return alt?.["@href"] ?? "";
}

/** Reads an RSS 2.0 or Atom feed, or a Google News sitemap, into items. */
export function parseFeed(xml: string, outlet: string): FeedItem[] {
  const doc = parser.parse(xml);
  const out: FeedItem[] = [];
  const push = (
    link: string,
    title: unknown,
    date: unknown,
    desc: unknown,
  ): void => {
    const ref = canonicalRef(link);
    const t = stripTags(str(title));
    if (!ref || !t) return;
    out.push({
      ref,
      outlet,
      title: t,
      published: limaDay(str(date)),
      description: stripTags(str(desc)),
    });
  };
  for (const item of list(doc?.rss?.channel?.item)) {
    push(
      str(item.link),
      item.title,
      item.pubDate ?? item["dc:date"],
      item["content:encoded"] ?? item.description,
    );
  }
  for (const entry of list(doc?.feed?.entry)) {
    push(
      atomLink(entry.link),
      entry.title,
      entry.published ?? entry.updated,
      entry.content ?? entry.summary,
    );
  }
  for (const url of list(doc?.urlset?.url)) {
    const news = url["news:news"] ?? {};
    push(
      str(url.loc),
      news["news:title"],
      news["news:publication_date"] ?? url.lastmod,
      "",
    );
  }
  return out;
}
