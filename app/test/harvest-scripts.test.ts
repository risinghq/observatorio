import { describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCatalogSet, readCatalogFiles } from "../src/catalogs.ts";
import { harvestDocument } from "../src/harvest.ts";
import {
  ARCHIVES,
  months,
  parseArchive,
  withPageMeta,
  type Archive,
} from "../scripts/harvest/archives.ts";
import { articleText, decodeBody } from "../scripts/harvest/article.ts";
import {
  buildTask,
  parseExtraction,
  toDocument,
} from "../scripts/harvest/extract.ts";
import { canonicalRef, parseFeed } from "../scripts/harvest/feeds.ts";
import { pickDomain, pickDomains } from "../scripts/harvest/relevance.ts";
import { devinTagger } from "../scripts/harvest/taggers.ts";
import type { Task } from "../scripts/harvest/extract.ts";
import {
  candidateGroups,
  type DedupeNode,
  type ParentOf,
} from "../scripts/harvest/dedupe.ts";
import { runDedupe, sweJudge, type DedupeApiNode } from "../scripts/dedupe.ts";

const catalog = async (domain: string) => {
  const set = parseCatalogSet(await readCatalogFiles("../catalogs"));
  return set.catalogs.find((c) => c.domain === domain)!;
};

describe("feeds", () => {
  test("RSS items keep the Lima day, clean text and a canonical ref", () => {
    const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Diario</title>
<item>
  <title><![CDATA[Balacera en <b>Trujillo</b>]]></title>
  <link>https://diario.pe/nota?utm_source=rss&amp;id=7#top</link>
  <pubDate>Tue, 24 Nov 2026 03:30:00 GMT</pubDate>
  <description>corto</description>
  <content:encoded><![CDATA[<p>Sicarios atacaron &amp; huyeron.</p>]]></content:encoded>
</item>
<item><title>Sin enlace</title></item>
</channel></rss>`;
    expect(parseFeed(xml, "Diario")).toEqual([
      {
        ref: "https://diario.pe/nota?id=7",
        outlet: "Diario",
        title: "Balacera en Trujillo",
        published: "2026-11-23",
        description: "Sicarios atacaron & huyeron.",
      },
    ]);
  });

  test("Atom entries use the alternate link", () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom">
<entry>
  <title>Huaico en Chosica</title>
  <link rel="edit" href="https://x.pe/edit/1"/>
  <link rel="alternate" href="https://x.pe/huaico"/>
  <updated>2026-11-24T15:00:00Z</updated>
  <summary>Lluvias intensas</summary>
</entry></feed>`;
    const [item] = parseFeed(xml, "X");
    expect(item?.ref).toBe("https://x.pe/huaico");
    expect(item?.published).toBe("2026-11-24");
  });

  test("news sitemap entries take the news title and date", () => {
    const xml = `<?xml version="1.0"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
  xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
<url>
  <loc>https://x.pe/huaico?outputType=xml</loc>
  <lastmod>2026-11-25T09:00:00-05:00</lastmod>
  <news:news>
    <news:publication_date>2026-11-23T22:10:00-05:00</news:publication_date>
    <news:title><![CDATA[Huaico en Chosica]]></news:title>
  </news:news>
</url>
<url><loc>https://x.pe/sin-titulo</loc></url>
</urlset>`;
    expect(parseFeed(xml, "X")).toEqual([
      {
        ref: "https://x.pe/huaico",
        outlet: "X",
        title: "Huaico en Chosica",
        published: "2026-11-23",
        description: "",
      },
    ]);
  });

  test("a non-web link has no ref", () => {
    expect(canonicalRef("javascript:alert(1)")).toBeNull();
  });
});

describe("archives", () => {
  const [infobae, exitosa] = ARCHIVES as [Archive, Archive];

  test("months run newest first across a year", () => {
    expect(months("2025-11", "2026-02")).toEqual([
      "2026-02",
      "2026-01",
      "2025-12",
      "2025-11",
    ]);
  });

  test("Infobae lists one sitemap per day of the month", () => {
    const urls = infobae.urls("2024-02");
    expect(urls).toHaveLength(29);
    expect(urls[28]).toBe(
      "https://www.infobae.com/arc/outboundfeeds/sitemap/2024-02-29/",
    );
  });

  test("an Infobae day keeps Peru stories of its month only", () => {
    const xml = `<urlset>
<url><loc>https://www.infobae.com/peru/2024/03/12/extorsionadores-atacan-una-combi/</loc><lastmod>2024-03-12T10:00:00Z</lastmod></url>
<url><loc>https://www.infobae.com/peru/2023/11/02/nota-actualizada/</loc></url>
<url><loc>https://www.infobae.com/america/2024/03/12/otra/</loc></url>
</urlset>`;
    expect(parseArchive(xml, infobae, "2024-03")).toEqual([
      {
        ref: "https://www.infobae.com/peru/2024/03/12/extorsionadores-atacan-una-combi/",
        outlet: "Infobae",
        title: "extorsionadores atacan una combi",
        published: "2024-03-12",
        description: "",
      },
    ]);
  });

  test("an Exitosa month keeps stories, whose slug lacks a date", () => {
    const xml = `<urlset>
<url><loc>https://www.exitosanoticias.pe/policiales/sicarios-asesinan-a-chofer-n123873</loc></url>
<url><loc>https://www.exitosanoticias.pe/policiales/</loc></url>
</urlset>`;
    const [item, ...rest] = parseArchive(xml, exitosa, "2024-03");
    expect(rest).toEqual([]);
    expect(item?.title).toBe("sicarios asesinan a chofer");
    expect(item?.published).toBeUndefined();
  });

  test("the page's title, description and Lima day replace the slug's", () => {
    const html = `<head>
<meta property="og:title" content="Fuerza Popular: &quot;voces oportunistas&quot;" />
<meta property="og:description" content='Dice que es "grave"' />
<meta property="article:published_time" content="2024-03-13T03:45:02.250Z"/>
</head>`;
    const item = {
      ref: "https://x.pe/a-n1",
      outlet: "Exitosa",
      title: "fuerza popular",
      description: "",
    };
    expect(withPageMeta(item, html)).toEqual({
      ...item,
      title: 'Fuerza Popular: "voces oportunistas"',
      description: 'Dice que es "grave"',
      published: "2024-03-12",
    });
  });
});

describe("pickDomain", () => {
  const terms = async () =>
    (await Promise.all([catalog("crimen-organizado"), catalog("el-nino")])).map(
      (c) => ({
        domain: c.domain,
        keywords: c.harvest!.keywords,
        exclude: c.harvest!.exclude,
      }),
    );

  test("matches word starts without accents", async () => {
    const t = await terms();
    expect(pickDomain("Extorsión en Trujillo", "", t)).toBe(
      "crimen-organizado",
    );
    expect(pickDomain("SENAMHI advierte lluvias intensas", "", t)).toBe(
      "el-nino",
    );
    expect(pickDomain("Receta de ceviche", "", t)).toBeNull();
  });

  test("keeps each matching domain", () => {
    const t = [
      { domain: "social", keywords: ["paro"], exclude: [] },
      { domain: "economico", keywords: ["mineri"], exclude: [] },
    ];
    expect(pickDomains("Paro de minería", "", t)).toEqual([
      "social",
      "economico",
    ]);
  });

  test("two exclude terms rule a story out", async () => {
    const t = await terms();
    expect(
      pickDomain("Balacera tras partido de fútbol de la Liga 1", "", t),
    ).toBeNull();
    expect(pickDomain("Balacera tras partido de fútbol", "", t)).toBe(
      "crimen-organizado",
    );
  });
});

describe("decodeBody", () => {
  test("reads a Latin-1 page in the charset its header names", () => {
    const latin1 = new Uint8Array([
      0x45, 0x78, 0x74, 0x6f, 0x72, 0x73, 0x69, 0xf3, 0x6e,
    ]);
    expect(decodeBody(latin1.buffer, "text/html; charset=ISO-8859-1")).toBe(
      "Extorsión",
    );
    expect(decodeBody(latin1.buffer, "text/html")).not.toBe("Extorsión");
  });
});

describe("articleText", () => {
  test("keeps long paragraphs with their nested text", async () => {
    const html = `<html><body><nav><p>Inicio</p></nav>
<p>La policía <a href="/x">capturó</a> a <strong>cuatro</strong> presuntos extorsionadores en El Porvenir.</p>
<p>Foto: archivo</p>
<p>Según la fiscalía, la banda &quot;Los Pulpos&quot; cobraba cupos a transportistas.</p>
</body></html>`;
    expect(await articleText(html)).toBe(
      "La policía capturó a cuatro presuntos extorsionadores en El Porvenir.\n\n" +
        'Según la fiscalía, la banda "Los Pulpos" cobraba cupos a transportistas.',
    );
  });
});

test("reads Andina article content in divs without embedded posts", async () => {
  const html = `<div class="paddingnota"><div>Decreto Legislativo 1748 regula la organización y rectoría del Sistema Penitenciario Nacional.</div><blockquote><p>Un mensaje ajeno que es suficientemente largo para ser incluido como párrafo.</p></blockquote></div>`;
  const text = await articleText(html);
  expect(text).toContain("Decreto Legislativo 1748");
  expect(text).not.toContain("mensaje ajeno");
});

describe("extraction", () => {
  test("the schema offers no person type when persons are off", async () => {
    const c = await catalog("crimen-organizado");
    const off = buildTask(c, false) as any;
    const types = off.schema.properties.mentions.items.properties.type.enum;
    expect(types).not.toContain("person");
    expect(types).toContain("extorsion");
    expect(off.system).toContain("No extraigas personas");
    const edges = off.schema.properties.claims.items.properties.type.enum;
    expect(edges).not.toContain("LEADS");
    expect(edges).toContain("OPERATES_IN");

    const on = buildTask(c, true) as any;
    expect(on.schema.properties.mentions.items.properties.type.enum).toContain(
      "person",
    );
    expect(on.system).toContain(JSON.stringify(on.schema));
  });

  test("a reply that misses the shape is rejected", () => {
    const ok = { relevant: false, summary: "", mentions: [], claims: [] };
    expect(parseExtraction(JSON.stringify(ok))).toEqual(ok);
    expect(() => parseExtraction('{"relevant": true}')).toThrow();
    expect(() => parseExtraction("no es json")).toThrow();
  });

  test("claims become mention indices, and the API accepts the document", () => {
    const { document: doc } = toDocument(
      {
        ref: "https://diario.pe/n",
        outlet: "Diario",
        title: "T",
        published: "2026-11-24",
        description: "",
      },
      "crimen-organizado",
      {
        relevant: true,
        summary: "Resumen.",
        mentions: [
          { name: "Los Pulpos", type: "organization", excerpt: "" },
          { name: "Trujillo", type: "place", excerpt: "" },
        ],
        claims: [
          {
            subject: "los pulpos",
            type: "OPERATES_IN",
            object: "Trujillo ",
            confidence: "prensa",
            excerpt: "",
          },
        ],
      },
    );
    expect(doc.claims).toEqual([
      {
        subject: 0,
        object: 1,
        type: "OPERATES_IN",
        confidence: "prensa",
        excerpt: "",
      },
    ]);
    expect(harvestDocument.safeParse(doc).success).toBe(true);
  });

  test("a claim that names no mention is dropped, and the rest lands", () => {
    const { document, dropped } = toDocument(
      {
        ref: "https://diario.pe/n",
        outlet: "Diario",
        title: "T",
        description: "",
      },
      "crimen-organizado",
      {
        relevant: true,
        summary: "Resumen",
        mentions: [
          { name: "Fiscalía", type: "organization", excerpt: "" },
          { name: "Lima", type: "place", excerpt: "" },
        ],
        claims: [
          {
            subject: "La Fiscalía",
            object: "Lima",
            type: "OPERATES_IN",
            confidence: "prensa",
            excerpt: "",
          },
          {
            subject: "Fiscalía",
            object: "Lima",
            type: "OPERATES_IN",
            confidence: "prensa",
            excerpt: "",
          },
        ],
      },
    );
    expect(document.claims.map((c) => [c.subject, c.object])).toEqual([[0, 1]]);
    expect(dropped).toEqual(["unknown mention: La Fiscalía -> Lima"]);
  });
});

describe("devinTagger", () => {
  const makeBin = async (body: string) => {
    const dir = await mkdtemp(join(tmpdir(), "fake-devin-"));
    const bin = join(dir, "devin");
    await writeFile(
      bin,
      `#!/bin/sh
out="$FAKE_DEVIN_OUT"
{
  echo "ARGV:$@"
  echo "HOME:$XDG_DATA_HOME"
} >> "$out"
cfg=""
while [ $# -gt 0 ]; do
  [ "$1" = "--config" ] && { cfg="$2"; shift 2; continue; }
  [ "$1" = "--model" ] && { echo "MODEL:$2" >> "$out"; shift 2; continue; }
  shift
done
[ -n "$cfg" ] && cat "$cfg" >> "$out"
${body}
`,
    );
    await chmod(bin, 0o755);
    return { dir, bin, out: join(dir, "calls.txt") };
  };

  const task = {
    system: "Extrae.",
    schema: { type: "object" },
  } as Task;
  const reply =
    '{"relevant":true,"summary":"S","mentions":[{"name":"Los Pulpos","type":"organization","excerpt":"x"}],"claims":[]}';

  test("parses the JSON after the banner, with every tool denied", async () => {
    const { bin, out } = await makeBin(
      `echo " ✓ Logged in"\necho '${reply}'\nexit 0`,
    );
    process.env.FAKE_DEVIN_OUT = out;
    const tagger = await devinTagger(
      bin,
      "swe-2-1-medium",
      "/home/dubu/.devin-b",
    );
    const x = await tagger.tag(task, "nota de prueba");
    await tagger.close();
    expect(x.relevant).toBe(true);
    expect(x.mentions[0]!.name).toBe("Los Pulpos");
    const calls = await readFile(out, "utf8");
    expect(calls).toContain("MODEL:swe-2-1-medium");
    expect(calls).toContain("HOME:/home/dubu/.devin-b");
    expect(calls).toContain('"Read(**)"');
    expect(calls).toContain('"Write(**)"');
    expect(calls).toContain('"Exec(**)"');
    expect(calls).toContain('"Fetch(**)"');
    expect(tagger.usage.calls).toBe(1);
  });

  test("a rate-limit failure throws", async () => {
    const { bin, out } = await makeBin(
      `echo "Reached free model rate limit" >&2\nexit 1`,
    );
    process.env.FAKE_DEVIN_OUT = out;
    const tagger = await devinTagger(bin, "swe-2-1-medium", undefined);
    await expect(tagger.tag(task, "nota")).rejects.toThrow(/rate limit/);
    await tagger.close();
  });

  test("a rate limit that resets within seconds is waited out", async () => {
    const { bin, out } = await makeBin(
      `if [ ! -f "$(dirname "$0")/limited" ]; then
  touch "$(dirname "$0")/limited"
  echo "Error: Agent error: Reached free model rate limit. Upgrade to Max for higher limits, or switch to a different model. Your limit will reset in 0 seconds (at 14:10 UTC)." >&2
  exit 1
fi
echo '${reply}'
exit 0`,
    );
    process.env.FAKE_DEVIN_OUT = out;
    const tagger = await devinTagger(bin, "swe-2-1-medium", undefined);
    const x = await tagger.tag(task, "nota");
    await tagger.close();
    expect(x.relevant).toBe(true);
    expect((await readFile(out, "utf8")).match(/ARGV:/g)).toHaveLength(2);
    expect(tagger.usage.calls).toBe(1);
  });

  test("a rate limit that resets in hours fails the call", async () => {
    const { bin, out } = await makeBin(
      `echo "Error: Agent error: Reached free model rate limit. Your limit will reset in 2 hours (at 16:10 UTC)." >&2\nexit 1`,
    );
    process.env.FAKE_DEVIN_OUT = out;
    const tagger = await devinTagger(bin, "swe-2-1-medium", undefined);
    await expect(tagger.tag(task, "nota")).rejects.toThrow(/2 hours/);
    await tagger.close();
    expect((await readFile(out, "utf8")).match(/ARGV:/g)).toHaveLength(1);
  });

  test("the dedupe judge reads its groups after the banner", async () => {
    const { bin, out } = await makeBin(
      `echo " ✓ Logged in"\necho '{"groups":[[1,2],["x"]]}'\nexit 0`,
    );
    process.env.FAKE_DEVIN_OUT = out;
    const { judge, usage, close } = await sweJudge(
      bin,
      "swe-2-1-medium",
      undefined,
    );
    const node = (id: number): DedupeApiNode => ({
      id,
      name: "Senamhi",
      type: "organization",
      aliases: [],
      edges: 0,
    });
    expect(await judge([node(1), node(2)])).toEqual([[1, 2]]);
    await close();
    expect(await readFile(out, "utf8")).toContain('"Exec(**)"');
    expect(usage.calls).toBe(1);
  });
});

describe("candidateGroups", () => {
  const parentOf: ParentOf = (type) =>
    ({ homicidio: "event", extorsion: "event" })[type];
  const sorted = (groups: number[][]) =>
    groups.map((g) => [...g].sort((a, b) => a - b));
  const node = (
    id: number,
    name: string,
    type: string,
    aliases: string[] = [],
  ): DedupeNode => ({ id, name, type, aliases });

  const senamhi = [
    node(
      1,
      "Servicio Nacional de Meteorología e Hidrología del Perú (Senamhi)",
      "organization",
    ),
    node(
      2,
      "Servicio Nacional de Meteorología e Hidrología (Senamhi)",
      "organization",
    ),
    node(3, "Senamhi", "organization"),
    node(
      4,
      "Servicio Nacional de Meteorología e Hidrología del Perú",
      "organization",
    ),
    node(5, "Servicio Nacional de Meteorología e Hidrología", "organization"),
  ];

  test("the five Senamhi names block into one group", () => {
    const groups = candidateGroups(senamhi, new Set(), parentOf);
    expect(sorted(groups)).toEqual([[1, 2, 3, 4, 5]]);
  });

  test("the Jenss Lara kidnapping blocks across event types, not across months", () => {
    const nodes = [
      node(10, "Secuestro de Jenss Lara en Trujillo, 2026-08-30", "event"),
      node(
        11,
        "Cuádruple homicidio de acompañantes de Jenss Lara en Trujillo, 2026-08-30",
        "homicidio",
      ),
      node(12, "Secuestro de empresario minero en Trujillo, 2026-09", "event"),
      node(
        13,
        "Secuestro de empresario y matanza de acompañantes en Trujillo, 2026-10-18",
        "event",
      ),
    ];
    const groups = candidateGroups(nodes, new Set(), parentOf);
    expect(sorted(groups)).toEqual([[10, 11, 12]]);
  });

  test("two places that share nothing are not paired", () => {
    const nodes = [
      node(6, "Trujillo", "place"),
      node(7, "Pataz", "place"),
      ...senamhi,
    ];
    const groups = candidateGroups(nodes, new Set(), parentOf);
    expect(sorted(groups)).toEqual([[1, 2, 3, 4, 5]]);
  });

  test("a judged-distinct pair is not proposed again", () => {
    const nodes = [
      node(20, "Ministerio de Salud", "organization"),
      node(21, "Ministerio de Salud (Minsa)", "organization"),
      node(22, "Minsa", "organization"),
    ];
    expect(sorted(candidateGroups(nodes, new Set(), parentOf))).toEqual([
      [20, 21, 22],
    ]);
    expect(
      candidateGroups(nodes, new Set(["20:21", "20:22", "21:22"]), parentOf),
    ).toEqual([]);
  });

  test("an event without a day or month pairs on its name with another one", () => {
    const nodes = [
      node(
        30,
        "Secuestro del empresario Jenss Lara en Trujillo, 2026",
        "event",
      ),
      node(31, "Secuestro de Jenss Lara en Trujillo", "event"),
      node(32, "Secuestro del empresario minero Jenss Lara", "event"),
      node(33, "Secuestro de Jenss Lara en Trujillo, 2026-08-30", "event"),
      node(34, "Ola de calor en el Perú, 2026", "event"),
    ];
    expect(sorted(candidateGroups(nodes, new Set(), parentOf))).toEqual([
      [30, 31, 32],
    ]);
  });

  test("events of different years never pair", () => {
    const nodes = [
      node(35, "Segunda vuelta presidencial 2021", "event"),
      node(36, "Segunda vuelta presidencial 2026", "event"),
    ];
    expect(candidateGroups(nodes, new Set(), parentOf)).toEqual([]);
  });
});

describe("runDedupe", () => {
  const parentOf: ParentOf = (type) =>
    ({ homicidio: "event", extorsion: "event" })[type];
  const node = (
    id: number,
    name: string,
    type: string,
    edges = 0,
    aliases: string[] = [],
  ): DedupeApiNode => ({ id, name, type, aliases, edges });

  function fakeApi(nodes: DedupeApiNode[]) {
    const calls = {
      merges: [] as { survivor: number; merged: number[] }[],
      distincts: [] as [number, number][][],
    };
    const api = async <T>(path: string, body?: unknown): Promise<T> => {
      if (path.startsWith("/nodes")) return { nodes, next: null } as T;
      if (path === "/distinct" && body === undefined) return { pairs: [] } as T;
      if (path === "/distinct") {
        calls.distincts.push((body as any).pairs);
        return { ok: true } as T;
      }
      if (path === "/merge") {
        calls.merges.push(body as any);
        return { merged: (body as any).merged.length } as T;
      }
      throw new Error(`unexpected ${path}`);
    };
    return { api, calls };
  }

  const events = [
    node(10, "Secuestro de Jenss Lara en Trujillo, 2026-08-30", "event", 9),
    node(
      11,
      "Cuádruple homicidio de acompañantes de Jenss Lara en Trujillo, 2026-08-30",
      "homicidio",
      2,
    ),
    node(12, "Secuestro de empresario minero en Trujillo, 2026-09", "event", 5),
  ];

  test("merges each verdict into its survivor and posts the rest distinct", async () => {
    const { api, calls } = fakeApi([
      ...events,
      node(20, "Ministerio de Salud", "organization"),
      node(21, "Ministerio de Salud (Minsa)", "organization"),
      node(22, "Minsa", "organization"),
    ]);
    const judge = async (nodes: DedupeApiNode[]) =>
      nodes.some((n) => n.id === 10) ? [[10, 11, 12]] : [[20, 21]];
    const summary = await runDedupe(api as any, judge, {
      parentOf,
      dryRun: false,
      concurrency: 2,
      log: () => {},
    });
    // homicidio is more specific than event, so it keeps its id
    expect(calls.merges).toContainEqual({ survivor: 11, merged: [10, 12] });
    expect(calls.merges.length).toBe(2);
    // 21 merged into 20 and is gone, so only its survivor is kept apart from 22
    expect(calls.distincts.flat()).toEqual([[20, 22]]);
    expect(summary.merged).toBe(3);
    expect(summary.failed).toBe(0);
  });

  test("drops a cluster that mixes incompatible types", async () => {
    const nodes = [
      node(40, "Operativo Alfa en Lima, 2026-05-10", "event"),
      node(41, "Operativo Alfa en Lima, 2026-05-10", "homicidio"),
      node(42, "Operativo Alfa en Lima, 2026-05-10", "extorsion"),
    ];
    const { api, calls } = fakeApi(nodes);
    const judge = async () => [[40, 41, 42]];
    const summary = await runDedupe(api as any, judge, {
      parentOf,
      dryRun: false,
      concurrency: 1,
      log: () => {},
    });
    expect(calls.merges).toEqual([]);
    expect(calls.distincts.flat()).toEqual([
      [40, 41],
      [40, 42],
      [41, 42],
    ]);
    expect(summary.merged).toBe(0);
  });

  test("a dry run posts nothing", async () => {
    const { api, calls } = fakeApi(events);
    const judge = async () => [[10, 11, 12]];
    const summary = await runDedupe(api as any, judge, {
      parentOf,
      dryRun: true,
      concurrency: 1,
      log: () => {},
    });
    expect(calls.merges).toEqual([]);
    expect(calls.distincts).toEqual([]);
    expect(summary.groups).toBe(1);
  });
});
