import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

import { decodeEntities } from "./entities.ts";
import type { Page } from "./store.ts";

const lima = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima" });

/** The YYYY-MM-DD in Lima of a date a page or feed declares. */
export function limaDate(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const v = value.trim();
  // Without an offset the outlet means Lima time, so the day is as written.
  if (/^20\d\d-\d\d-\d\d(?:[T ][\d:.]+)?$/.test(v)) return v.slice(0, 10);
  const t = new Date(v);
  return Number.isNaN(t.getTime()) || t.getUTCFullYear() < 2000
    ? undefined
    : lima.format(t);
}

const BLOCK = "p, h2, h3, h4, li, blockquote, div, br";

/** An HTML fragment as plain text with a blank line between blocks. */
export function htmlToText(html: string): string {
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  for (const el of document.querySelectorAll(
    "script, style, figure, iframe, noscript, form, .twitter-tweet, .instagram-media",
  )) {
    el.remove();
  }
  for (const el of document.querySelectorAll(BLOCK)) el.append("\n");
  return tidy(document.body.textContent ?? "");
}

function tidy(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

type Ld = Record<string, unknown>;

function ldArticles(document: Document): Ld[] {
  const out: Ld[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== "object") return;
    const o = v as Ld;
    if (/Article|Report/.test(String(o["@type"]))) out.push(o);
    if (o["@graph"]) walk(o["@graph"]);
  };
  for (const s of document.querySelectorAll(
    'script[type="application/ld+json"]',
  )) {
    try {
      // Some outlets leave raw line breaks inside the JSON strings.
      walk(JSON.parse((s.textContent ?? "").replace(/[\n\r\t]+/g, " ")));
    } catch {
      // A page with broken metadata still has its HTML body.
    }
  }
  return out;
}

/**
 * Some stories embed whole documents. A browser ignores their html and body
 * tags; linkedom ends the page at the first closing one.
 */
function oneBody(html: string): string {
  let opened = false;
  return html.replace(/<(\/?)(?:html|body)\b[^>]*>/gi, (tag, closing) => {
    if (closing || opened) return "";
    opened = /^<body/i.test(tag);
    return tag;
  });
}

/**
 * The story of a page. Most outlets publish the whole body in their own
 * JSON-LD, which carries no related links or captions; the rest is read from
 * the HTML. JSON-LD that holds only a summary loses to the HTML body.
 */
export function readPage(html: string): Page {
  const { document } = parseHTML(oneBody(html));
  const meta = (key: string) =>
    document
      .querySelector(`meta[property="${key}"], meta[name="${key}"]`)
      ?.getAttribute("content") ?? undefined;
  const ld = ldArticles(document as unknown as Document);
  const declared = ld
    .map((a) => String(a.articleBody ?? ""))
    .sort((a, b) => b.length - a.length)[0];
  const ldText = declared ? htmlToText(decodeEntities(declared)) : "";
  const title =
    meta("og:title") ?? document.querySelector("h1")?.textContent ?? "";
  const published =
    limaDate(ld.map((a) => a.datePublished).find(Boolean) as string) ??
    limaDate(meta("article:published_time")) ??
    limaDate(
      document.querySelector("time[datetime]")?.getAttribute("datetime"),
    );
  const parsed = new Readability(document as unknown as Document).parse();
  const body = parsed?.content ? htmlToText(parsed.content) : "";
  return {
    title: decodeEntities(title).replace(/\s+/g, " ").trim(),
    published,
    text: ldText.length >= body.length * 0.6 ? ldText : body,
  };
}
