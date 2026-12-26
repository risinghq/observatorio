import { limaDate } from "./article.ts";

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
  /**
   * Finds the day of a story, as YYYY-MM-DD, for an outlet whose pages declare
   * a wrong date or none.
   */
  shownDate?: (page: { url: string; html: string }) => string | undefined;
  history?: History;
} & (
  | { kind: "day"; pages: (day: string) => string[] }
  | { kind: "month"; pages: (month: string) => string[] }
  | { kind: "gobpe"; institution: string }
  | { kind: "sitemap"; index: string; child: RegExp }
  | {
      kind: "wordpress";
      host: string;
      /** Ids of the sections never asked for, as sports or legal notices. */
      without?: number[];
      /**
       * Ids of the only sections asked for, on a site where intruders publish
       * advertising. They open new sections every week.
       */
      only?: number[];
      /** Ids of the accounts intruders publish with, in the outlet's sections. */
      withoutAuthors?: number[];
    }
  | { kind: "recent"; latest: string[] }
);

/** How to find the stories an outlet still serves but does not list. */
export type History = NumberHistory | SearchHistory | ArchiveHistory;

/** The outlet finds a story by its number, without the rest of the address. */
export type NumberHistory = {
  by: "number";
  /** The first story of 2025. */
  first: number;
  last: number;
  /** The addresses the story can have; at most one of them exists. */
  urls: (number: number) => string[];
};

/** The outlet's own search lists the stories with a word, newest first. */
export type SearchHistory = {
  by: "search";
  words: string[];
  url: (word: string, page: number) => string;
};

/** The Wayback Machine knows the addresses; the outlet still gives the story. */
export type ArchiveHistory = {
  by: "archive";
  host: string;
  /** The start of the addresses of a month's stories, as YYYY-MM. */
  prefix: (month: string) => string;
};

/** Sections with no crime news in Peru; their stories are never fetched. */
export const OFF_TOPIC =
  /\/(deportes?|deporte-total|futbol[^/]*|espectaculos?|farandula|tvmas|celebridades|locomundo|ojo-show|escolar|mundo|internacional(es)?|eeuu|usa|estados-unidos|latinos-en-usa|tecnologia|ciencias?|mag|respuestas|wikibien|cultura|cultural|opinion|columnistas|gastronomia|provecho|horoscopo|vamos|viu|somos|salud|entretenimiento|television|cine[^/]*|musica|mascotas|virales?|tendencias|datos-lr|mastergrama|loterias?|bienestar|estilo[^/]*|vida[^/]*|redes-sociales|autos|motor|esports|play|esto-es-guerra|mas-espectaculos|al-fondo-hay-sitio|verificador|carlincatura|podcast|videos?)\//;

/** The day archive stops at 100 stories, or at 15 in the smaller outlets. */
const arc = (
  outlet: string,
  host: string,
  latest = "arc/outboundfeeds/sitemap",
): Source => ({
  outlet,
  kind: "day",
  pages: (day) => [`https://${host}/archivo/todas/${day}/`],
  keep: /-noticia(-\d+)?\/?$|-video\/?$/,
  latest: [`https://${host}/${latest}/?outputType=xml`],
});

/** Most crime stories have at least one of these. */
const SEARCH_WORDS = [
  "policia",
  "asesinato",
  "extorsion",
  "detenido",
  "balazos",
  "sicario",
  "banda",
  "droga",
  "robo",
  "fiscalia",
];

/** El Comercio and Correo have the same search and ask programs not to use it. */
const search = (host: string, section: string): SearchHistory => ({
  by: "search",
  words: SEARCH_WORDS,
  url: (word, page) =>
    `https://${host}/buscar/${word}/${section}/descendiente/${page > 1 ? `${page}/` : ""}`,
});

const wp = (
  outlet: string,
  host: string,
  options: {
    delay?: number;
    without?: number[];
    only?: number[];
    withoutAuthors?: number[];
  } = {},
): Source => ({ outlet, kind: "wordpress", host, ...options });

const gob = (outlet: string, institution: string): Source => ({
  outlet,
  kind: "gobpe",
  institution,
  // Nine institutions share the host.
  delay: 7000,
});

/** For the two outlets with the longest history. */
const LARGE_SITE = 500;

const PANAMERICANA_SECTIONS = ["locales", "nacionales", "politica"];

export const SOURCES: Source[] = [
  arc("El Comercio", "elcomercio.pe"),
  { ...arc("Correo", "diariocorreo.pe"), delay: LARGE_SITE },
  {
    ...arc("Trome", "trome.com", "sitemap/actualidad"),
    history: search("trome.com", "actualidad"),
  },
  { ...arc("Ojo", "ojo.pe"), history: search("ojo.pe", "policial") },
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
      urls: (n) => [`https://elperuano.pe/noticia/${n}-x`],
    },
  },
  wp("ATV", "www.atv.pe"),
  wp("Caretas", "caretas.pe"),
  wp("IDL-Reporteros", "www.idl-reporteros.pe"),
  wp("Wayka", "wayka.pe"),
  wp("El Búho", "elbuho.pe"),
  wp("El Tiempo", "eltiempo.pe"),
  wp("Diario Sin Fronteras", "diariosinfronteras.com.pe"),
  wp("Diario de Chimbote", "diariodechimbote.com", { delay: 10_000 }),
  wp("Ahora", "diarioahora.pe", {
    only: [
      25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 40, 42, 44, 45, 46,
      47, 48, 52, 57, 60, 61, 69, 91, 115, 567, 647,
    ],
  }),
  wp("Inforegión", "inforegion.pe"),
  wp("Los Andes", "losandes.com.pe"),
  wp("El Pueblo", "diarioelpueblo.com.pe", { without: [59] }),
  wp("Sol TV", "soltvperu.com"),
  wp("Ozono Televisión", "ozonotv.com", { without: [47, 48, 366] }),
  wp("Macronorte", "macronorte.pe"),
  wp("Altavoz", "altavoz.pe"),
  wp("Cutivalú", "www.cutivalu.pe", { withoutAuthors: [31] }),
  wp("Walac", "walac.pe"),
  wp("La Hora", "lahora.pe"),
  wp("Willax", "willax.pe"),
  wp("Radio Uno", "radiouno.pe"),
  wp("Diario Uno", "diariouno.pe"),
  wp("Reina de la Selva", "reinadelaselva.pe"),
  wp("Zona Pucallpa", "zonapucallpa.pe"),
  // The next three also republish a network of regional papers in a section
  // left out here, since its stories belong to other outlets.
  wp("HyTimes", "hytimes.pe", {
    only: [1, 6, 7, 15, 31, 91, 107, 114, 122, 185, 623, 640, 14907],
  }),
  wp("Pachamama Radio", "pachamamaradio.org", {
    only: [
      1, 2, 6, 9, 10, 11, 12, 16, 21, 25, 26, 27, 28, 32, 38, 40, 41, 44, 47,
      96, 374, 427, 428, 431, 432, 667, 3590,
    ],
  }),
  wp("El Objetivo", "www.elobjetivo.pe", {
    only: [
      1, 17, 21, 22, 32, 541, 2947, 2996, 10067, 10089, 10792, 12377, 12859,
      14132, 14258, 14409, 18219, 22630,
    ],
  }),
  wp("Radio Agricultura", "radioagriculturacajamarca.com", {
    without: [20, 28, 33],
  }),
  wp("Huaraz Noticias", "huaraznoticias.com"),
  wp("Radio Marañón", "radiomaranon.org.pe"),
  wp("La Última", "laultima.pe", { without: [234] }),
  wp("Diario del Cusco", "diariodelcusco.pe", { without: [150, 171] }),
  wp("El Tiempo de Cusco", "eltiempocusco.pe", { without: [35] }),
  wp("Tu Diario", "tudiariohuanuco.pe", { without: [5, 7693] }),
  wp("La Opinión", "diariolaopinion.pe", { without: [29, 36] }),
  wp("Primicia", "diarioprimicia.com", {
    without: [11, 12, 13, 14, 16, 17, 25, 28, 30],
  }),
  wp("La Región", "diariolaregion.com", { without: [3, 4, 5, 6] }),
  wp("Prensa Regional", "prensaregional.pe", { without: [107, 8808, 12143] }),
  wp("Pasco 4380", "pasco4380.pe", { without: [22, 40] }),
  wp("Voces", "diariovoces.com.pe", { without: [8, 13, 15, 498, 499] }),
  wp("Televisión Tarapoto", "www.televisiontarapoto.pe", {
    without: [11, 1659],
  }),
  wp("VIA Televisión", "viatelevision.pe", { without: [847, 1807] }),
  wp("Hechicera", "cms.hechicera.pe"),
  // Its site until the end of 2025.
  wp("Diario Hechicera", "diariohechicera.com", {
    only: [
      25, 32, 33, 37, 119, 124, 126, 128, 129, 130, 132, 134, 136, 140, 142,
      144, 146, 148, 149, 212, 461, 462, 463,
    ],
  }),
  wp("Expresión", "www.expresiondiario.pe", {
    without: [8, 9, 38, 115, 121, 123],
  }),
  {
    outlet: "Radio Titanka",
    kind: "recent",
    latest: ["https://radiotitanka.pe/noticias"],
    keep: /\/noticias\/\d+\//,
    shownDate: ({ html }) =>
      /"og:updated_time" content="(20\d\d-\d\d-\d\d)/.exec(html)?.[1],
    history: {
      by: "number",
      // It no longer serves the ones before October 2026.
      first: 22_444,
      last: 22_713,
      urls: (n) => [`https://radiotitanka.pe/noticias/${n}/x`],
    },
  },
  {
    outlet: "Chiclayo en Línea",
    kind: "recent",
    // Four pages of its crime section reach back to the start of 2025.
    latest: [
      ...[1, 2, 3, 4].map((page) => `policiales?page=${page}`),
      "locales",
      "regionales",
    ].map((page) => `https://chiclayoenlinea.com/noticias/${page}`),
    keep: /\/noticias\/[a-z]+\/\d\d\/\d\d\/202[5-9]\//,
  },
  {
    outlet: "La Industria de Chiclayo",
    kind: "recent",
    latest: ["https://laindustriadechiclayo.pe/"],
    keep: /\/noticia\/\d{10}-/,
    // The number of a story is the second it was published.
    shownDate: ({ url }) => {
      const second = /\/noticia\/(\d{10})-/.exec(url)?.[1];
      return second && limaDate(new Date(Number(second) * 1000).toISOString());
    },
  },
  {
    outlet: "Radio Madre de Dios",
    kind: "sitemap",
    index: "https://noticias.madrededios.com/sitemap.xml",
    child: /\/sitemap\.contents\.202[5-9]\.\d\d\.\d+\.xml\.gz$/,
    latest: ["https://noticias.madrededios.com/sitemap.contents.latest.xml.gz"],
    keep: /\/articulo\//,
  },
  {
    outlet: "Amanecer",
    kind: "sitemap",
    index: "https://amanecer.pe/sitemap-index.xml",
    // The first is the newest, and the ninth reaches the start of 2025.
    child: /\/post-sitemap-\d\.xml$/,
    // The index gives no dates, so its pages are read once.
    latest: ["local", "policial", "regional"].map(
      (section) => `https://amanecer.pe/${section}`,
    ),
  },
  {
    outlet: "Sqala",
    kind: "sitemap",
    index: "https://sqala.tv/sitemap.xml",
    child: /\/noticias\.xml$/,
    keep: /\/actualidad\//,
  },
  {
    outlet: "Gaceta Ucayalina",
    kind: "sitemap",
    index: "https://www.gacetaucayalina.com/sitemap.xml",
    child: /\/posts-\d+\.xml$/,
  },
  {
    outlet: "La Voz Ucayalina",
    kind: "sitemap",
    index: "https://www.lavozyucayalina.com/sitemap.xml",
    child: /\/blog-posts-sitemap\.xml$/,
    keep: /\/post\//,
  },
  {
    outlet: "Jornada",
    kind: "day",
    delay: 10_000,
    // A busy day fills four pages.
    pages: (day) =>
      ["", "page/2/", "page/3/", "page/4/"].map(
        (page) => `https://jornada.com.pe/${day.replaceAll("-", "/")}/${page}`,
      ),
    keep: /^(?!.*-(opinion|editorial)\/?$)/,
  },
  gob("Ministerio Público", "mpfn"),
  gob("Policía Nacional", "pnp"),
  gob("Ministerio del Interior", "mininter"),
  gob("Poder Judicial", "pj"),
  gob("INPE", "inpe"),
  gob("Corte de Cajamarca", "csjcajamarca"),
  gob("Corte de Huánuco", "csjhuanuco"),
  gob("Corte de La Libertad", "csjlalibertad"),
  gob("Corte de Piura", "csjpiura"),
  {
    outlet: "La República",
    kind: "recent",
    latest: ["sociedad", "politica", "noticias"].map(
      (s) => `https://larepublica.pe/sitemap/${s}.xml`,
    ),
    history: {
      by: "archive",
      host: "larepublica.pe",
      prefix: (month) => `larepublica.pe/sociedad/${month.replace("-", "/")}/`,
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
      urls: (n) => [`https://andina.pe/agencia/noticia-x-${n}.aspx`],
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
      urls: (n) => [`https://www.americatv.com.pe/noticias/actualidad/x-n${n}`],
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
      urls: (n) => [`https://canaln.pe/actualidad/x-n${n}`],
    },
  },
  {
    outlet: "Panamericana",
    kind: "recent",
    latest: PANAMERICANA_SECTIONS.map(
      (s) => `https://www.panamericana.pe/sitemap_${s}.xml`,
    ),
    // Some pages name the programme first. A few show only "Hace 6 meses".
    shownDate: ({ html }) => {
      const [, day, month, year] =
        /<article class="nota">\s*<span>(?:[^<]*<\/span>\s*)?(\d\d)\/(\d\d)\/(20\d\d)/.exec(
          html,
        ) ?? [];
      return day && `${year}-${month}-${day}`;
    },
    history: {
      by: "number",
      first: 431_400,
      last: 479_180,
      // A number opens only under the section of its story.
      urls: (n) =>
        PANAMERICANA_SECTIONS.map(
          (s) => `https://www.panamericana.pe/${s}/${n}`,
        ),
    },
  },
];

/** State bodies that publish their own news. */
export const OFFICIAL = new Set(
  SOURCES.filter((s) => s.kind === "gobpe").map((s) => s.outlet),
);
