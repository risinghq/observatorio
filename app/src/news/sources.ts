/**
 * How each outlet lists its stories. `day` and `month` pages reach back to
 * 2025 by date, `sitemap` children say when they last changed, and `wordpress`
 * answers with the whole story. `recent` outlets list only the last days, so
 * their history starts the day the collector does.
 */
export type Source = {
  outlet: string;
  /** Milliseconds between two requests to the outlet. */
  delay?: number;
  keep?: RegExp;
} & (
  | { kind: "day"; pages: (day: string) => string[] }
  | { kind: "month"; pages: (month: string) => string[] }
  | { kind: "gobpe"; institution: string }
  | {
      kind: "sitemap";
      index: string;
      child: RegExp;
      /** The last days' stories, when the index is rebuilt less than daily. */
      news?: string;
    }
  | { kind: "wordpress"; host: string }
  | { kind: "recent"; pages: string[] }
);

/** Sections with no crime news in Peru; their stories are never fetched. */
export const OFF_TOPIC =
  /\/(deportes?|deporte-total|futbol[^/]*|espectaculos?|farandula|tvmas|celebridades|locomundo|ojo-show|escolar|mundo|internacional(es)?|eeuu|usa|estados-unidos|latinos-en-usa|tecnologia|ciencias?|mag|respuestas|wikibien|cultura|cultural|opinion|columnistas|gastronomia|provecho|horoscopo|vamos|viu|somos|salud|entretenimiento|television|cine[^/]*|musica|mascotas|virales?|tendencias|datos-lr|mastergrama|loterias?|bienestar|estilo[^/]*|vida[^/]*|redes-sociales|autos|motor|esports|play|esto-es-guerra|mas-espectaculos|al-fondo-hay-sitio|verificador|carlincatura|podcast|videos?)\//;

const arc = (outlet: string, host: string, sections = ["todas"]): Source => ({
  outlet,
  kind: "day",
  pages: (day) => sections.map((s) => `https://${host}/archivo/${s}/${day}/`),
  keep: /-noticia(-\d+)?\/?$|-video\/?$/,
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

export const SOURCES: Source[] = [
  arc("El Comercio", "elcomercio.pe"),
  { ...arc("Correo", "diariocorreo.pe"), delay: LARGE_SITE },
  // Each archive page stops at 15 stories, so the crime sections go apart.
  arc("Trome", "trome.com", [
    "actualidad",
    "actualidad/policiales",
    "actualidad/nacional",
  ]),
  arc("Ojo", "ojo.pe"),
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
    news: "https://peru21.pe/news-sitemap.xml",
  },
  {
    outlet: "El Peruano",
    kind: "recent",
    pages: ["https://elperuano.pe/sitemap-noticias.xml"],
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
    pages: ["sociedad", "politica", "noticias"].map(
      (s) => `https://larepublica.pe/sitemap/${s}.xml`,
    ),
  },
  {
    outlet: "Andina",
    kind: "recent",
    pages: [
      "https://andina.pe/agencia/news-sitemap.xml",
      "https://andina.pe/agencia/sitemap-seccion-locales-3.xml",
      "https://andina.pe/agencia/sitemap-seccion-regionales-4.xml",
    ],
    keep: /\/noticia-/,
  },
  {
    outlet: "América Noticias",
    kind: "recent",
    pages: ["https://www.americatv.com.pe/noticias/sitemap/web"],
  },
  {
    outlet: "Canal N",
    kind: "recent",
    pages: ["https://canaln.pe/sitemap/web"],
  },
  {
    outlet: "Panamericana",
    kind: "recent",
    pages: ["https://www.panamericana.pe/sitemap_locales.xml"],
  },
];

/** State bodies that publish their own news. */
export const OFFICIAL = new Set(
  SOURCES.filter((s) => s.kind === "gobpe").map((s) => s.outlet),
);
