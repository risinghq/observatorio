/**
 * How each outlet lists its stories. `day` and `month` pages reach back to
 * 2025 by date, `sitemap` children say when they last changed, and `wordpress`
 * answers with the whole story. `recent` outlets list only the last days.
 */
export type Source = {
  outlet: string;
  /** Milliseconds between two requests to the outlet. */
  delay?: number;
  keep?: RegExp;
  /** Pages with the last stories, read on every pass. */
  latest?: string[];
  history?: History;
} & (
  | { kind: "day"; pages: (day: string) => string[] }
  | { kind: "month"; pages: (month: string) => string[] }
  | { kind: "gobpe"; institution: string }
  | { kind: "sitemap"; index: string; child: RegExp }
  | { kind: "wordpress"; host: string }
  | { kind: "recent"; latest: string[] }
);

/** How to find the stories an outlet still serves but does not list. */
export type History = NumberHistory | ArchiveHistory;

/** The outlet finds a story by its number, whatever the rest of the address. */
export type NumberHistory = {
  by: "number";
  /** The first story of 2025. */
  first: number;
  last: number;
  url: (number: number) => string;
};

/** The Wayback Machine knows the addresses; the outlet still gives the story. */
export type ArchiveHistory = {
  by: "archive";
  /** The host and the ending the outlet gives its addresses today. */
  host: string;
  slash: boolean;
  /** The pages declare wrong dates, so a story takes that of its first copy. */
  dated?: boolean;
  searches: (months: string[]) => Search[];
};

/** Months are YYYY-MM and say when the copy was made. */
export type Search = { prefix: string; from?: string; to?: string };

/** Sections with no crime news in Peru; their stories are never fetched. */
export const OFF_TOPIC =
  /\/(deportes?|deporte-total|futbol[^/]*|espectaculos?|farandula|tvmas|celebridades|locomundo|ojo-show|escolar|mundo|internacional(es)?|eeuu|usa|estados-unidos|latinos-en-usa|tecnologia|ciencias?|mag|respuestas|wikibien|cultura|cultural|opinion|columnistas|gastronomia|provecho|horoscopo|vamos|viu|somos|salud|entretenimiento|television|cine[^/]*|musica|mascotas|virales?|tendencias|datos-lr|mastergrama|loterias?|bienestar|estilo[^/]*|vida[^/]*|redes-sociales|autos|motor|esports|play|esto-es-guerra|mas-espectaculos|al-fondo-hay-sitio|verificador|carlincatura|podcast|videos?)\//;

/**
 * The day archive stops at 100 stories, or at 15 in the smaller outlets, so the
 * Wayback Machine completes the sections with crime news.
 */
const arc = (
  outlet: string,
  host: string,
  sections: string[],
  latest = "arc/outboundfeeds/sitemap",
): Source => ({
  outlet,
  kind: "day",
  pages: (day) => [`https://${host}/archivo/todas/${day}/`],
  keep: /-noticia(-\d+)?\/?$|-video\/?$/,
  latest: [`https://${host}/${latest}/?outputType=xml`],
  history: {
    by: "archive",
    host,
    slash: true,
    searches: (months) =>
      months.flatMap((month) =>
        sections.map((s) => ({
          prefix: `${host}/${s}/`,
          from: month,
          to: month,
        })),
      ),
  },
});

const wp = (outlet: string, host: string, delay?: number): Source => ({
  outlet,
  kind: "wordpress",
  host,
  delay,
});

const gob = (outlet: string, institution: string): Source => ({
  outlet,
  kind: "gobpe",
  institution,
  // Five institutions share the host.
  delay: 4000,
});

/** For the two outlets with the longest history. */
const LARGE_SITE = 500;

const CORREO_EDITIONS = [
  "arequipa",
  "ayacucho",
  "chimbote",
  "cusco",
  "huancavelica",
  "huancayo",
  "huanuco",
  "ica",
  "la-libertad",
  "lambayeque",
  "lima",
  "piura",
  "puno",
  "tacna",
  "tumbes",
];

export const SOURCES: Source[] = [
  arc("El Comercio", "elcomercio.pe", ["lima", "peru"]),
  {
    ...arc(
      "Correo",
      "diariocorreo.pe",
      // A search over every edition at once is too slow for the archive.
      CORREO_EDITIONS.map((e) => `edicion/${e}`),
    ),
    delay: LARGE_SITE,
  },
  arc(
    "Trome",
    "trome.com",
    ["actualidad/policiales", "actualidad/nacional"],
    "sitemap/actualidad",
  ),
  arc("Ojo", "ojo.pe", ["policial"]),
  {
    outlet: "RPP",
    kind: "day",
    pages: (day) =>
      ["peru", "lima", "policiales", "politica"].map(
        (s) => `https://rpp.pe/archivo/${s}/${day}`,
      ),
    keep: /-noticia-\d+$/,
  },
  {
    outlet: "Infobae Perú",
    delay: LARGE_SITE,
    kind: "day",
    pages: (day) => [
      `https://www.infobae.com/arc/outboundfeeds/sitemap/${day}/`,
    ],
    keep: /infobae\.com\/peru\/20\d\d\//,
  },
  {
    outlet: "Exitosa",
    kind: "month",
    pages: (month) => [
      `https://www.exitosanoticias.pe/sitemapNoticias${month.replace("-", "")}.xml`,
    ],
    keep: /-n\d+$/,
  },
  {
    outlet: "La Razón",
    kind: "sitemap",
    index: "https://larazon.pe/sitemap_index.xml",
    child: /post-sitemap\d*\.xml/,
  },
  {
    outlet: "N60",
    kind: "sitemap",
    index: "https://n60.pe/sitemap_index.xml",
    child: /post-sitemap\d*\.xml/,
  },
  {
    outlet: "Expreso",
    kind: "sitemap",
    index: "https://www.expreso.com.pe/sitemap_index.xml",
    child: /post-sitemap\d*\.xml/,
    // A bulk edit in August 2025 changed the date of every older story. The
    // numbers grow with time, and 2025 starts at 1,165,000.
    keep: /\/(116[5-9]\d{3}|11[7-9]\d{4}|1[2-9]\d{5}|[2-9]\d{6})\/?$/,
  },
  {
    outlet: "Perú21",
    kind: "sitemap",
    index: "https://peru21.pe/sitemap.xml",
    // Every page claims the same change date; the ones below 300 end in 2024.
    child: /page=([3-9]\d\d|\d{4,})$/,
    // The sitemaps can stay unchanged for days, so the sections are read too.
    latest: [
      "https://peru21.pe/news-sitemap.xml",
      ...["lima", "peru", "politica", "investigacion"].map(
        (s) => `https://peru21.pe/${s}/`,
      ),
    ],
  },
  {
    outlet: "El Peruano",
    kind: "recent",
    latest: ["https://elperuano.pe/sitemap-noticias.xml"],
    history: {
      by: "number",
      first: 261_000,
      // The sitemap starts after this one.
      last: 298_712,
      url: (n) => `https://elperuano.pe/noticia/${n}-x`,
    },
  },
  wp("ATV", "www.atv.pe"),
  wp("Caretas", "caretas.pe"),
  wp("IDL-Reporteros", "www.idl-reporteros.pe"),
  wp("Wayka", "wayka.pe"),
  wp("El Búho", "elbuho.pe"),
  wp("El Tiempo", "eltiempo.pe"),
  wp("Diario Sin Fronteras", "diariosinfronteras.com.pe"),
  wp("Diario de Chimbote", "diariodechimbote.com", 10_000),
  wp("Ahora", "diarioahora.pe"),
  wp("Inforegión", "inforegion.pe"),
  wp("Los Andes", "losandes.com.pe"),
  wp("El Pueblo", "elpueblo.com.pe"),
  wp("Sol TV", "soltvperu.com"),
  wp("Macronorte", "macronorte.pe"),
  wp("Altavoz", "altavoz.pe"),
  wp("Cutivalú", "www.cutivalu.pe"),
  wp("Walac", "walac.pe"),
  wp("La Hora", "lahora.pe"),
  wp("Willax", "willax.pe"),
  wp("Radio Uno", "radiouno.pe"),
  wp("Diario Uno", "diariouno.pe"),
  gob("Ministerio Público", "mpfn"),
  gob("Policía Nacional", "pnp"),
  gob("Ministerio del Interior", "mininter"),
  gob("Poder Judicial", "pj"),
  gob("INPE", "inpe"),
  {
    outlet: "La República",
    kind: "recent",
    latest: ["sociedad", "politica", "noticias"].map(
      (s) => `https://larepublica.pe/sitemap/${s}.xml`,
    ),
    history: {
      by: "archive",
      host: "larepublica.pe",
      slash: false,
      // The address has the story's date, so later copies count too.
      searches: (months) =>
        months.map((month) => ({
          prefix: `larepublica.pe/sociedad/${month.replace("-", "/")}/`,
          from: month,
        })),
    },
  },
  {
    outlet: "Andina",
    kind: "recent",
    latest: [
      "https://andina.pe/agencia/news-sitemap.xml",
      "https://andina.pe/agencia/sitemap-seccion-locales-3.xml",
      "https://andina.pe/agencia/sitemap-seccion-regionales-4.xml",
    ],
    keep: /\/noticia-/,
    history: {
      by: "number",
      first: 1_013_400,
      last: 1_104_800,
      url: (n) => `https://andina.pe/agencia/noticia-x-${n}.aspx`,
    },
  },
  {
    outlet: "América Noticias",
    kind: "recent",
    latest: ["https://www.americatv.com.pe/noticias/sitemap/web"],
    history: {
      by: "number",
      first: 500_900,
      last: 525_660,
      url: (n) => `https://www.americatv.com.pe/noticias/actualidad/x-n${n}`,
    },
  },
  {
    outlet: "Canal N",
    kind: "recent",
    latest: ["https://canaln.pe/sitemap/web"],
    history: {
      by: "number",
      first: 479_500,
      last: 497_060,
      url: (n) => `https://canaln.pe/actualidad/x-n${n}`,
    },
  },
  {
    outlet: "Panamericana",
    kind: "recent",
    latest: ["https://www.panamericana.pe/sitemap_locales.xml"],
    history: {
      by: "archive",
      host: "www.panamericana.pe",
      slash: false,
      dated: true,
      // The first digits of the story numbers from 2025 on.
      searches: () =>
        [43, 44, 45, 46, 47].map((n) => ({
          prefix: `panamericana.pe/24horas/locales/${n}`,
        })),
    },
  },
];

/** State bodies that publish their own news. */
export const OFFICIAL = new Set(
  SOURCES.filter((s) => s.kind === "gobpe").map((s) => s.outlet),
);
