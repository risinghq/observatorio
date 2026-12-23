import { describe, expect, test } from "bun:test";

import { OutletCollector } from "../src/news/collector.ts";
import { PageStore } from "../src/news/pages.ts";
import type { Source } from "../src/news/sources.ts";
import { NewsStore } from "../src/news/store.ts";

const FROM = "2026-03-01";
const TODAY = "2026-03-04";
const BODY = "La Policía detuvo a cuatro integrantes de la banda. ".repeat(8);

const story = (date: string | null, body = BODY) => `<html><head>
  <meta property="og:title" content="Caen &quot;Los Ejemplos&quot; en Trujillo">
  <script type="application/ld+json">${JSON.stringify({
    "@type": "NewsArticle",
    ...(date && { datePublished: date }),
    articleBody: body,
  })}</script></head><body><article><p>${body}</p></article></body></html>`;

const daily: Source = {
  outlet: "Diario",
  kind: "day",
  pages: (day) => [`https://diario.test/archivo/${day}/`],
};

/** Runs passes over a fake outlet; `site` maps an address to its reply. */
function outlet(source: Source, site: Record<string, string | number>) {
  const store = new NewsStore(":memory:", FROM);
  const pages = new PageStore(":memory:");
  const asked: string[] = [];
  const log: string[] = [];
  const collector = new OutletCollector(
    source,
    store,
    pages,
    FROM,
    (line) => log.push(line),
    async (url) => {
      asked.push(url);
      const reply = site[url] ?? 404;
      return typeof reply === "number"
        ? new Response("", { status: reply })
        : new Response(reply);
    },
    async () => {},
  );
  const rows = () =>
    store.db
      .query<
        { url: string; status: string; published: string; text: string },
        []
      >("SELECT url, status, published, text FROM articles ORDER BY url")
      .all();
  return { store, pages, asked, log, rows, pass: () => collector.pass(TODAY) };
}

describe("the news collector", () => {
  test("a sitemap outlet also lists its last days, and a story may end in a number", async () => {
    const entry = (url: string) =>
      `<url><loc>${url}</loc><lastmod>2026-03-02T10:00:00-05:00</lastmod></url>`;
    const old = "https://diario.test/policiales/caen-los-ejemplos-en-trujillo/";
    const fresh = "https://diario.test/policiales/cae-otra-banda-en-viru/9001/";
    const o = outlet(
      {
        outlet: "Diario",
        kind: "sitemap",
        index: "https://diario.test/sitemap.xml",
        child: /page=\d+$/,
        news: "https://diario.test/news.xml",
      },
      {
        "https://diario.test/sitemap.xml":
          "<sitemapindex><sitemap><loc>https://diario.test/sitemap.xml?page=1</loc></sitemap></sitemapindex>",
        "https://diario.test/sitemap.xml?page=1": `<urlset>${entry(old)}</urlset>`,
        "https://diario.test/news.xml": `<urlset>${entry(fresh)}</urlset>`,
        [old]: story("2026-03-02T10:00:00-05:00"),
        [fresh]: story("2026-03-02T10:00:00-05:00"),
      },
    );
    await o.pass();
    expect(o.rows().map((r) => [r.url, r.status])).toEqual([
      [fresh, "stored"],
      [old, "stored"],
    ]);
  });

  test("stores the full text of the stories a daily archive lists", async () => {
    const o = outlet(daily, {
      "https://diario.test/archivo/2026-03-02/": `
        <a href="/policiales/caen-los-ejemplos-en-trujillo/?ref=portada">a</a>
        <a href="/policiales/caen-los-ejemplos-en-trujillo/">b</a>
        <a href="/policiales/sin-fecha-en-la-pagina/">c</a>
        <a href="/policiales/nota-vieja-de-otro-tiempo/">d</a>
        <a href="/deportes/gano-el-equipo-de-casa/">e</a>
        <a href="https://otro.test/policiales/una-nota-de-otro-medio/">f</a>
        <a href="/policiales/">g</a>`,
      "https://diario.test/policiales/caen-los-ejemplos-en-trujillo/": story(
        "2026-03-02T04:30:00Z",
      ),
      "https://diario.test/policiales/sin-fecha-en-la-pagina/": story(null),
      "https://diario.test/policiales/nota-vieja-de-otro-tiempo/": story(
        "2024-05-01T10:00:00-05:00",
      ),
    });
    await o.pass();
    expect(
      o.rows().map((r) => [new URL(r.url).pathname, r.status, r.published]),
    ).toEqual([
      // 04:30 UTC is still the evening before in Lima.
      ["/policiales/caen-los-ejemplos-en-trujillo/", "stored", "2026-03-01"],
      ["/policiales/nota-vieja-de-otro-tiempo/", "outside", "2024-05-01"],
      ["/policiales/sin-fecha-en-la-pagina/", "stored", "2026-03-02"],
    ]);
    expect(o.rows()[0]!.text).toBe(BODY.trim());
    // Only a story in the corpus keeps its page, exactly as it was served.
    const originals = [1, 2, 3].flatMap((id) => {
      const page = o.pages.original(id);
      return page ? [new TextDecoder().decode(page)] : [];
    });
    expect(originals.sort()).toEqual(
      [story("2026-03-02T04:30:00Z"), story(null)].sort(),
    );
    expect(
      o.store.db
        .query(
          "SELECT title FROM articles_fts WHERE articles_fts MATCH 'policia trujillo'",
        )
        .all(),
    ).toHaveLength(2);
  });

  test("a story keeps the text that follows a document embedded in it", async () => {
    const url = "https://diario.test/policiales/minuto-a-minuto-del-caso/";
    const part = (n: number) => `Parte ${n}: ${BODY}`;
    const o = outlet(daily, {
      "https://diario.test/archivo/2026-03-02/": `<a href="${url}">a</a>`,
      [url]: `<html><body><article><p>${part(1)}</p>
        <p><!DOCTYPE html><html><body></p><p>Tuit</p></body></html>
        <div><blockquote><p>${part(2)}</p></blockquote></div><p>${part(3)}</p>
        </article></body></html>`,
    });
    await o.pass();
    expect(o.rows()[0]!.text.match(/Parte \d/g)).toEqual([
      "Parte 1",
      "Parte 2",
      "Parte 3",
    ]);
  });

  test("a second pass asks only for the days that can still change", async () => {
    const site = Object.fromEntries(
      ["01", "02", "03", "04"].map((d) => [
        `https://diario.test/archivo/2026-03-${d}/`,
        "<html></html>",
      ]),
    );
    const o = outlet(daily, site);
    await o.pass();
    expect(o.asked).toHaveLength(4);
    o.asked.length = 0;
    await o.pass();
    expect(o.asked).toEqual([
      "https://diario.test/archivo/2026-03-04/",
      "https://diario.test/archivo/2026-03-03/",
    ]);
  });

  test("an outlet that refuses is left alone and nothing is marked read", async () => {
    const o = outlet(daily, {
      "https://diario.test/archivo/2026-03-04/": 403,
    });
    await o.pass();
    expect(new Set(o.asked)).toEqual(
      new Set(["https://diario.test/archivo/2026-03-04/"]),
    );
    expect(o.log.join()).toContain("HTTP 403");
    expect(o.store.hasListing("Diario", o.asked[0]!)).toBe(false);
  });

  test("a long history does not hold back the newest stories", async () => {
    const day = (d: string) => `https://diario.test/archivo/2026-03-${d}/`;
    const note = (d: string, n: number) =>
      `https://diario.test/policiales/una-nota-del-dia-${d}-${n}/`;
    const links = (d: string, count: number) =>
      Array.from(
        { length: count },
        (_, n) => `<a href="${note(d, n)}">nota</a>`,
      ).join("");
    const site: Record<string, string> = {
      [day("04")]: links("04", 1),
      [day("01")]: links("01", 1200),
    };
    const o = outlet(daily, site);
    const stories = () => o.asked.filter((url) => url.includes("una-nota"));

    expect((await o.pass()).more).toBe(true);
    expect(stories()[0]).toBe(note("04", 0));
    expect(stories()).toHaveLength(1000);

    site[day("04")] = links("04", 2);
    o.asked.length = 0;
    expect((await o.pass()).more).toBe(false);
    expect(stories()[0]).toBe(note("04", 1));
    expect(stories()).toHaveLength(202);
  });

  test("a WordPress outlet needs no request per story", async () => {
    const wp: Source = { outlet: "Blog", kind: "wordpress", host: "blog.test" };
    const day = (d: string) =>
      `https://blog.test/wp-json/wp/v2/posts?per_page=100&_fields=link,date,title,content&after=${d}T00:00:00&before=${d}T23:59:59`;
    const o = outlet(wp, {
      [day("2026-03-03")]: JSON.stringify([
        {
          link: "https://blog.test/2026/03/cae-banda/",
          date: "2026-03-03T23:10:00",
          title: { rendered: "Cae banda" },
          content: { rendered: `<p>${BODY}</p><script>x()</script>` },
        },
      ]),
    });
    await o.pass();
    expect(o.rows()).toEqual([
      {
        url: "https://blog.test/2026/03/cae-banda/",
        status: "stored",
        published: "2026-03-03",
        text: BODY.trim(),
      },
    ]);
    expect(o.asked).toHaveLength(4);
  });

  test("a story that has only its text gets its page, unless the outlet removed it", async () => {
    const url = (id: number) => `https://diario.test/policiales/nota-${id}/`;
    const o = outlet(daily, { [url(1)]: story(null) });
    o.pages.want(
      [1, 2].map((id) => ({
        id,
        outlet: "Diario",
        url: url(id),
        published: "2026-03-02",
      })),
    );
    await o.pass();
    await o.pass();
    expect([...o.pages.kept([1, 2]).keys()]).toEqual([1]);
    expect(o.pages.unknown([1, 2, 3])).toEqual([3]);
    expect(o.asked.filter((u) => u.includes("nota-")).sort()).toEqual(
      [1, 2].map(url),
    );
  });
});
