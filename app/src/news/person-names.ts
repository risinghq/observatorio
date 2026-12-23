const WORD = "[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+";
const NAME = `${WORD}(?: (?:(?:de|del|de la|de los) )?${WORD}){1,5}`;
const ROLE =
  "(?:señor(?:a|ita)?|don|doña|ciudadan[oa]|empresari[oa]|comerciante|abogad[oa]|periodista|alcalde(?:sa)?|exalcalde(?:sa)?|(?:ex)?gobernador(?:a)?|(?:ex)?congresista|(?:ex)?ministr[oa]|(?:ex)?president[ea]|regidor(?:a)?|consejer[oa]|candidat[oa]|fiscal|juez(?:a)?|coronel|general|mayor|capitán|comandante|teniente|suboficial|técnico|brigadier|agente|víctima|sujeto|sospechos[oa]|detenid[oa]|cabecilla|herman[oa]|hij[oa]|padre|madre|espos[oa]|pareja|cantante|dirigente|chofer|conductor(?:a)?|árbitro|futbolista|sacerdote|pastor|productor)";

/** How a story brings a person in: by role, by "identificado como" or by age. */
const PEOPLE_IN_STORY = [
  `(?:identificad[oa]s?|reconocid[oa]s?|llamad[oa]s?) (?:como|por|a)? ?(?:los? |las? )?(${NAME})`,
  `(?<![A-Za-zÁ-ú])${ROLE}(?: (?:PNP|EP|regional|provincial|distrital|general|de ${WORD}|de la ${WORD}))*,? (${NAME})`,
  `(${NAME})(?: \\(\\d{1,2}\\)|,? (?:de )?\\d{1,2} años|,? (?:alias|\\(a\\)|conocid[oa] como))`,
].map((p) => new RegExp(p, "g"));

/** A street, a school or a hospital that carries a person's name stays. */
const PLACE_BEFORE =
  /(?:avenida|av\.|calle|jirón|jr\.|colegio|escuela|institución educativa(?: N\.° ?\d+)?|empresa|universidad|urbanización|parque|plaza|hospital|penal|distrito|provincia|barrio|sector|asentamiento humano|centro poblado|mercado|estadio|puente|cementerio)(?: (?:de|del|de la|penitenciario|nacional|regional|provincial))* $/i;
const ALIAS =
  /(\balias )(?:["“«'‘][^"”»'’]+["”»'’]|[A-ZÁÉÍÓÚÑ][\wáéíóúñ]*(?: [A-ZÁÉÍÓÚÑ][\wáéíóúñ]*)*)/g;
/** Words of institutions, and the articles that open a gang's or a place's name. */
const NOT_PERSON =
  /\b(?:El|La|Los|Las|Base|Caso|Gobierno|Policía|Ministerio|Fiscalía|Poder|Centro|Cooperativa|Empresa|Régimen|Hospital|Municipalidad|Dirección|División|Grupo|Comando|Fuerzas?|Escuadrón|Región|Regional|Nacional|Instituto|Institución|Universidad|Colegio|Compañía|Minera|Corte|Juzgado|Congreso|Comisión|Santa|Santo|San|Nuev[oa]|Perú|Partido|Unidad|Brigada|Penal|Establecimiento|Lima|Callao)\b/;
const OMITTED = "[nombre omitido]";

const words = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(" ")
    .filter((w) => !/^(de|del|la|los)$/.test(w));

/**
 * Takes the names of people out of what the reader wrote of a story. The prompt
 * forbids them and the reader still writes some. `kept` are names of groups and
 * places, which can hold the same words.
 */
export function nameless(story: string, kept: string[]) {
  const peopleIn = (text: string) =>
    PEOPLE_IN_STORY.flatMap((p) =>
      [...text.matchAll(p)].map((m) => new Set(words(m[1]!))),
    );
  const inStory = peopleIn(story);
  const safe = new Set(kept.map((k) => words(k).join(" ")));
  const isPerson = (name: string, people: Set<string>[]) => {
    const parts = words(name);
    return (
      parts.length > 1 &&
      !NOT_PERSON.test(name) &&
      !safe.has(parts.join(" ")) &&
      people.some((p) => parts.every((w) => p.has(w)))
    );
  };
  return (written: string): string => {
    const people = [...inStory, ...peopleIn(written)];
    return written
      .replace(ALIAS, `$1${OMITTED}`)
      .replace(new RegExp(NAME, "g"), (name, at: number) =>
        isPerson(name, people) && !PLACE_BEFORE.test(written.slice(0, at))
          ? OMITTED
          : name,
      );
  };
}
