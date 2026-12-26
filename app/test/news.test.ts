import { describe, expect, test } from "bun:test";

import { OutletCollector } from "../src/news/collector.ts";
import { PageStore } from "../src/news/pages.ts";
import { keepPost } from "../src/news/posts.ts";
import type { Source } from "../src/news/sources.ts";
import { NewsStore } from "../src/news/store.ts";
import { searchUrl } from "../src/news/wayback.ts";

const FROM = "2026-03-01";
const TODAY = "2026-03-04";
const BODY = "La Policía detuvo a cuatro integrantes de la banda. ".repeat(8);
const BRIEF =
  "Acribillaron a balazos a un joven mototaxista en el distrito de Laredo cuando estaba con un amigo.";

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

/**
 * Runs passes over a fake outlet. `site` maps an address to its reply, and
 * `moved` to the address it redirects to.
 */
function outlet(
  source: Source,
  site: Record<string, string | number | Uint8Array<ArrayBuffer>>,
  moved: Record<string, string> = {},
) {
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
      const final = moved[url] ?? url;
      const reply = site[final] ?? 404;
      const response =
        typeof reply === "number"
          ? new Response("", { status: reply })
          : new Response(reply);
      return Object.defineProperty(response, "url", { value: final });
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
  const pass = (today = TODAY) => collector.pass(today);
  return { store, pages, asked, log, rows, pass };
}

test("a post becomes a story with its shared text and captions, once", () => {
  const store = new NewsStore(":memory:", FROM);
  const pages = new PageStore(":memory:");
  const post = {
    url: "https://www.facebook.com/radio/posts/1",
    // 04:30 UTC is still the evening before in Lima.
    time: Date.parse("2026-03-02T04:30:00Z") / 1000,
    page: { id: "9", name: "Radio Ejemplo" },
    text: "#Ahora 🚨\n🔴 Balean a un #mototaxista en 𝗟𝗮𝗿𝗲𝗱𝗼",
    sharedText: BRIEF,
  };
  const srt = "1\n00:00:01,000 --> 00:00:03,000\nestamos en el lugar\n";
  const keep = (changes = {}) => {
    const raw = JSON.stringify({ ...post, ...changes });
    return keepPost(store, pages, new TextEncoder().encode(raw), [srt]);
  };
  expect(keep()).toBe("stored");
  expect(keep({ text: "Editado" })).toBe("known");
  expect(keep({ url: null })).toBe("incomplete");

  const rows = store.db
    .query("SELECT outlet, title, published, text FROM articles")
    .all();
  expect(rows).toEqual([
    {
      outlet: "Radio Ejemplo (Facebook)",
      title: "Balean a un mototaxista en Laredo",
      published: "2026-03-01",
      text: `#Ahora 🚨\n🔴 Balean a un #mototaxista en Laredo\n\n${BRIEF}\n\nSubtítulos del video: estamos en el lugar`,
    },
  ]);
  const kept = JSON.parse(new TextDecoder().decode(pages.original(1)!));
  expect(kept).toEqual(post);
});

describe("the news collector", () => {
  test("a sitemap outlet also lists its last days, and a story may end in a number", async () => {
    const entry = (url: string) =>
      `<url><loc>${url}</loc><lastmod>2026-03-02T10:00:00-05:00</lastmod></url>`;
    const old = "https://diario.test/policiales/caen-los-ejemplos-en-trujillo/";
    const fresh = "https://diario.test/policiales/cae-otra-banda-en-viru/9001/";
    const file = "https://diario.test/policiales/roban-un-banco-en-lima/7.html";
    const o = outlet(
      {
        outlet: "Diario",
        kind: "sitemap",
        index: "https://diario.test/sitemap.xml",
        child: /page=\d+$/,
        latest: ["https://diario.test/news.xml"],
      },
      {
        "https://diario.test/sitemap.xml":
          "<sitemapindex><sitemap><loc>https://diario.test/sitemap.xml?page=1</loc></sitemap></sitemapindex>",
        "https://diario.test/sitemap.xml?page=1": Bun.gzipSync(
          `<urlset>${entry(old)}${entry(file)}</urlset>`,
        ),
        "https://diario.test/news.xml": `<urlset>${entry(fresh)}</urlset>`,
        [old]: story("2026-03-02T10:00:00-05:00"),
        [fresh]: story("2026-03-02T10:00:00-05:00"),
        [file]: story("2026-03-02T10:00:00-05:00"),
      },
    );
    await o.pass();
    expect(o.rows().map((r) => [r.url, r.status])).toEqual([
      [fresh, "stored"],
      [old, "stored"],
      [file, "stored"],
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
      ["01", "03", "04"].map((d) => [
        `https://diario.test/archivo/2026-03-${d}/`,
        "<html></html>",
      ]),
    );
    // The outlet published nothing on the 2nd, so that day has no page.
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
    const wp: Source = {
      outlet: "Blog",
      kind: "wordpress",
      host: "blog.test",
      only: [4],
      without: [7, 9],
      withoutAuthors: [31],
    };
    const day = (d: string) =>
      `https://blog.test/wp-json/wp/v2/posts?per_page=100&_fields=link,date,title,content&after=${d}T00:00:00&before=${d}T23:59:59&categories=4&categories_exclude=7,9&author_exclude=31`;
    const o = outlet(wp, {
      [day("2026-03-03")]: JSON.stringify([
        {
          link: "https://blog.test/2026/03/cae-banda/",
          date: "2026-03-03T23:10:00",
          title: { rendered: "Cae banda" },
          content: { rendered: `<p>${BODY}</p><script>x()</script>` },
        },
        {
          link: "https://blog.test/2026/03/matan-a-mototaxista/",
          date: "2026-03-03T20:10:00",
          title: { rendered: "Matan a mototaxista" },
          content: { rendered: `<p>${BRIEF}</p>` },
        },
        {
          link: "https://blog.test/2026/03/portada-del-dia/",
          date: "2026-03-03T06:10:00",
          title: { rendered: "Portada del día" },
          content: { rendered: "<p>Edición impresa 03.03.26</p>" },
        },
        {
          link: "https://blog.test/2026/03/best-online-casino/",
          date: "2026-03-03T05:10:00",
          title: { rendered: "Best online casino" },
          content: {
            rendered: "Play the best casino games and win big. ".repeat(5),
          },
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
      {
        url: "https://blog.test/2026/03/matan-a-mototaxista/",
        status: "stored",
        published: "2026-03-03",
        text: BRIEF,
      },
      {
        url: "https://blog.test/2026/03/portada-del-dia/",
        status: "empty",
        published: "2026-03-03",
        text: "Edición impresa 03.03.26",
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

  test("an outlet that finds stories by number gives the ones it no longer lists", async () => {
    const at = (n: number) => `https://diario.test/x-n${n}`;
    const note = "https://diario.test/policiales/cae-banda-en-viru-n1003";
    const sport = "https://diario.test/deportes/gano-el-equipo-n1004";
    const o = outlet(
      {
        outlet: "Diario",
        kind: "recent",
        latest: [],
        history: {
          by: "number",
          first: 1003,
          last: 1105,
          urls: (n) => [at(n)],
        },
      },
      {
        [note]: story("2026-03-02T10:00:00-05:00"),
        [sport]: story("2026-03-02T10:00:00-05:00"),
        "https://diario.test/portada": story(null),
        [at(1006)]: 500,
      },
      {
        [at(1003)]: note,
        [at(1004)]: sport,
        [at(1005)]: "https://diario.test/portada",
      },
    );
    await o.pass();
    expect(o.rows().map((r) => [r.url, r.status, r.published])).toEqual([
      [note, "stored", "2026-03-02"],
    ]);
    // Every number once, and the broken one twice more.
    expect(o.asked).toHaveLength(105);

    o.asked.length = 0;
    await o.pass();
    expect(o.asked).toEqual([]);
  });

  test("a block of numbers read during an outage is read again", async () => {
    const at = (n: number) => `https://diario.test/x-n${n}`;
    const site: Record<string, number> = {};
    for (let n = 1000; n < 1100; n++) site[at(n)] = 500;
    const o = outlet(
      {
        outlet: "Diario",
        kind: "recent",
        latest: [],
        history: {
          by: "number",
          first: 1000,
          last: 1099,
          urls: (n) => [at(n)],
        },
      },
      site,
    );
    expect((await o.pass()).more).toBe(false);
    o.asked.length = 0;
    await o.pass();
    expect(o.asked).toHaveLength(100);
  });

  test("a block where most numbers always break is read once if its stories open", async () => {
    const at = (n: number) => `https://diario.test/x-n${n}`;
    const site: Record<string, number | string> = {
      [at(1000)]: story("2026-03-02T10:00:00-05:00"),
    };
    for (let n = 1001; n < 1100; n++) site[at(n)] = 502;
    const o = outlet(
      {
        outlet: "Diario",
        kind: "recent",
        latest: [],
        history: {
          by: "number",
          first: 1000,
          last: 1099,
          urls: (n) => [at(n)],
        },
      },
      site,
    );
    await o.pass();
    expect(o.rows().map((r) => r.url)).toEqual([at(1000)]);

    o.asked.length = 0;
    await o.pass();
    expect(o.asked).toEqual([]);
  });

  test("a story opened by section and number keeps its full address and the date its page shows", async () => {
    const page = (address: string, shown = "") =>
      `<link rel="canonical" href="https://diario.test/${address}">
       <article class="nota"><span>Noticiero</span> ${shown}</article>
       ${story("2407-04-20T10:00:00-05:00")}`;
    const o = outlet(
      {
        outlet: "Diario",
        kind: "recent",
        latest: [],
        shownDate: ({ html }) => /<\/span> (20[\d-]+)/.exec(html)?.[1],
        history: {
          by: "number",
          first: 1001,
          last: 1003,
          urls: (n) =>
            ["lima", "peru"].map((s) => `https://www.diario.test/${s}/${n}`),
        },
      },
      {
        "https://www.diario.test/lima/1001": page(
          "tv/lima/1001-a",
          "2026-03-02",
        ),
        "https://www.diario.test/peru/1002": page("peru/1002-b"),
        "https://www.diario.test/lima/1003": page("lima/1003-c", "2026-03-03"),
      },
    );
    await o.pass();
    expect(o.rows().map((r) => [r.url, r.published])).toEqual([
      ["https://www.diario.test/lima/1003-c", "2026-03-03"],
      ["https://www.diario.test/peru/1002-b", "2026-03-02"],
      ["https://www.diario.test/tv/lima/1001-a", "2026-03-02"],
    ]);
  });

  describe("with the outlet's own search", () => {
    const at = (word: string, page: number) =>
      `https://diario.test/buscar/${word}/${page}/`;
    const source: Source = {
      outlet: "Diario",
      kind: "recent",
      latest: [],
      history: { by: "search", words: ["robo", "banda"], url: at },
    };
    const note = (slug: string) => `https://diario.test/lima/${slug}`;
    const html = (slug: string, date: string) =>
      `<a class="story-item__title" href="/lima/${slug}">x</a><p>Actualizado el ${date}</p>`;
    const data = (slug: string, date: string) =>
      `<a href="/lima/otra-nota-de-la-portada">x</a><script>Fusion.globalContent=${JSON.stringify(
        {
          content_elements: [
            {
              display_date: date,
              websites: { diario: { website_url: `/lima/${slug}` } },
            },
          ],
        },
      )};Fusion.x={};</script>`;

    test("reads the results of each word back to the start of the corpus", async () => {
      const o = outlet(source, {
        [at("robo", 1)]: html("cae-banda-en-viru", "03/03/2026"),
        [at("robo", 2)]: html("cae-otra-en-viru", "28/02/2026"),
        [at("banda", 1)]: data("cae-una-en-lima", "2026-03-02T15:00:00Z"),
        [at("banda", 2)]: data("cae-tres-en-lima", "2026-02-02T15:00:00Z"),
      });
      expect((await o.pass()).more).toBe(true);
      expect(o.asked).toHaveLength(4);
      expect(o.rows().map((r) => [r.url, r.published])).toEqual([
        [note("cae-banda-en-viru"), "2026-03-03"],
        [note("cae-una-en-lima"), "2026-03-02"],
      ]);
    });

    test("one page the outlet never serves does not hold back the rest", async () => {
      const o = outlet(
        { ...source, history: { by: "search", words: ["robo"], url: at } },
        {
          [at("robo", 1)]: html("cae-banda-en-viru", "03/03/2026"),
          [at("robo", 2)]: 502,
          [at("robo", 3)]: html("cae-una-en-lima", "02/03/2026"),
          [at("robo", 4)]: html("cae-otra-en-viru", "28/02/2026"),
        },
      );
      await o.pass();
      expect(o.rows().map((r) => r.url)).toEqual([
        note("cae-banda-en-viru"),
        note("cae-una-en-lima"),
      ]);
    });

    test("an outage stops the search until the next pass", async () => {
      const o = outlet(source, {
        [at("robo", 1)]: html("cae-banda-en-viru", "03/03/2026"),
      });
      expect((await o.pass()).more).toBe(false);
      expect(o.asked).toHaveLength(4);
      await o.pass();
      expect(o.asked.slice(5)).toEqual([2, 3, 4].map((p) => at("robo", p)));
    });

    test("a search without results is asked again on the next pass", async () => {
      const o = outlet(source, { [at("robo", 1)]: "<html></html>" });
      expect((await o.pass()).more).toBe(false);
      await o.pass();
      expect(o.asked).toEqual([at("robo", 1), at("robo", 1)]);
    });
  });

  describe("with the archive's index", () => {
    const archived: Source = {
      outlet: "Diario",
      kind: "recent",
      latest: [],
      history: {
        by: "archive",
        host: "www.diario.test",
        prefix: () => "diario.test/lima/",
      },
    };
    const search = (month: string) => searchUrl("diario.test/lima/", month);
    const note = (slug: string) => `https://www.diario.test/lima/${slug}`;

    test("reads the stories of each ended month from the outlet", async () => {
      const site: Record<string, string | number> = {
        [search("2026-03")]: [
          "20260302101112 http://diario.test:80/lima/cae-banda-en-viru",
          "20260303101112 https://www.diario.test/lima/cae-banda-en-viru/amp?x=1",
          "20260303101112 https://www.diario.test/lima/",
          "<html>not a line</html>",
        ].join("\n"),
        [note("cae-banda-en-viru")]: story("2026-03-02T10:00:00-05:00"),
      };
      const o = outlet(archived, site);
      // The archive may still index copies of a month that has just ended.
      await o.pass("2026-04-03");
      expect(o.asked).toEqual([]);

      expect((await o.pass("2026-04-20")).more).toBe(true);
      await o.pass("2026-04-20");
      expect(o.rows().map((r) => [r.url, r.status])).toEqual([
        [note("cae-banda-en-viru"), "stored"],
      ]);
      expect(o.asked).toHaveLength(2);
    });

    test("an archive that does not answer is asked again on the next pass", async () => {
      const o = outlet(archived, { [search("2026-03")]: 503 });
      expect((await o.pass("2026-04-20")).more).toBe(false);
      expect(o.log.join()).toContain("did not answer");
      o.asked.length = 0;
      await o.pass("2026-04-20");
      expect(o.asked.length).toBeGreaterThan(0);
    });
  });

  test("a story that failed three times is tried again a day later", async () => {
    const url = "https://diario.test/policiales/caen-los-ejemplos-en-trujillo/";
    const o = outlet(daily, {
      "https://diario.test/archivo/2026-03-02/": `<a href="${url}">a</a>`,
      [url]: 500,
    });
    for (let n = 0; n < 4; n++) await o.pass();
    expect(o.asked.filter((u) => u === url)).toHaveLength(3);
    const tomorrow = Date.now() + 25 * 3_600_000;
    expect(o.store.pending("Diario", 10)).toEqual([]);
    expect(o.store.pending("Diario", 10, tomorrow)).toHaveLength(1);
  });
});
