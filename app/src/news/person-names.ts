import { FIRST_NAMES } from "./first-names.ts";

const WORD = "[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+";
const NAME = `(?<![A-Za-zÁ-ú])${WORD}(?: (?:(?:de|del|de la|de los) )?${WORD}){1,5}`;
const ROLE =
  "(?:señor(?:a|ita)?|don|doña|ciudadan[oa]|empresari[oa]|comerciante|abogad[oa]|periodista|alcalde(?:sa)?|exalcalde(?:sa)?|(?:ex)?gobernador(?:a)?|(?:ex)?congresista|(?:ex)?ministr[oa]|(?:ex)?president[ea]|regidor(?:a)?|consejer[oa]|candidat[oa]|fiscal|juez(?:a)?|coronel|general|mayor|capitán|comandante|teniente|suboficial|técnico|brigadier|agente|víctima|sujeto|sospechos[oa]|detenid[oa]|cabecilla|herman[oa]|hij[oa]|padre|madre|espos[oa]|pareja|cantante|dirigente|chofer|conductor(?:a)?|árbitro|futbolista|sacerdote|pastor|productor|apu(?: [a-záéíóúñ]{5,})?)";

/** How a story brings a person in: by role, by "identificado como" or by age. */
const PEOPLE_IN_STORY = [
  `(?:identificad[oa]s?|reconocid[oa]s?|llamad[oa]s?) (?:como|por|a)? ?(?:los? |las? )?(${NAME})`,
  `(?<![A-Za-zÁ-ú])${ROLE}(?: (?:PNP|EP|regional|provincial|distrital|general|de ${WORD}|de la ${WORD}))*,? (${NAME})`,
  `(${NAME})(?: \\(\\d{1,2}\\)|,? (?:de )?\\d{1,2} años|,? (?:alias|\\(a\\)|conocid[oa] como))`,
].map((p) => new RegExp(p, "g"));

/** A street, a school or a hospital that carries a person's name stays. */
const PLACE_BEFORE =
  /(?:avenidas?|av\.|calles?|jir(?:ón|ones)|jr\.|carretera|pasaje|cuadra|paradero|estación|aeropuerto|colegio|cebe|escuela|instituto|institución educativa|i\. ?e\.|empresa|empresa de transportes?|botica|centro comercial|universidad|urbanización|parque|plaza|parroquia|hospital(?: ii?i?)?|penal|comisaría|cuartel|distrito|provincia|pueblo|barrio|sector|asentamiento(?: humano)?|(?:a\. ?)?a\. ?h\.(?: ?h\.)?|aa\. ?hh\.|upis|agrupación|centro poblado|mercado|estadio|puente|cementerio)(?: (?:N\.° ?)?\d+)?(?: (?:de|del|de la|penitenciario|nacional|regional|provincial))* $/i;
/** The second street of a corner: "las avenidas Tomás Valle y Pedro Moreno". */
const CORNER_BEFORE = /(?:avenidas|calles|jirones) [^.;]{3,60}(?: y|,) $/i;
/** Districts, a prison and an airport that a story names with no word before. */
const NAMESAKE =
  /^(?:Víctor Larco|Jesús María|José Leonardo Ortiz|José Luis Bustamante|Gregorio Albarracín|Mariano Melgar|Mariano Necochea|Mariano Nicolás Valcárcel|Leoncio Prado|José Crespo|Samuel Pastor|Daniel Hernández|Andrés Avelino Cáceres|Miguel Castro Castro|Jorge Chávez|Jorge Basadre)/;
const ALIAS =
  /(\balias )(?:["“«'‘][^"”»'’]+["”»'’]|[A-ZÁÉÍÓÚÑ][\wáéíóúñ]*(?: [A-ZÁÉÍÓÚÑ][\wáéíóúñ]*)*)/g;
/** Words of institutions, and the articles that open a gang's or a place's name. */
export const NOT_PERSON =
  /\b(?:El|La|Los|Las|Base|Caso|Gobierno|Policía|Ministerio|Fiscalía|Poder|Centro|Cooperativa|Empresa|Régimen|Hospital|Municipalidad|Dirección|División|Grupo|Comando|Fuerzas?|Escuadrón|Región|Regional|Nacional|Instituto|Institución|Universidad|Colegio|Compañía|Minera|Corte|Juzgado|Congreso|Comisión|Santa|Santo|San|Nuev[oa]|Perú|Partido|Unidad|Brigada|Penal|Establecimiento|Lima|Callao)\b/;
/** What a story puts right before a name: "el exministro del Interior Juan". */
const OPENINGS =
  "Interior|Defensa|Justicia|Salud|Senado|Congreso|Amazonas|Áncash|Apurímac|Arequipa|Ayacucho|Cajamarca|Callao|Cusco|Huancavelica|Huánuco|Ica|Junín|La Libertad|Lambayeque|Lima|Loreto|Madre de Dios|Moquegua|Pasco|Piura|Puno|San Martín|Tacna|Tumbes|Ucayali".split(
    "|",
  );
export const OMITTED = "[nombre omitido]";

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
  const soundsLikePerson = (name: string) =>
    FIRST_NAMES.has(name.split(" ", 1)[0]!) &&
    !NOT_PERSON.test(name) &&
    !NAMESAKE.test(name) &&
    !safe.has(words(name).join(" "));
  /** Splits "Tacna Juan Prueba", from "el candidato de Tacna Juan Prueba". */
  const withoutOpening = (match: string): [string, string] => {
    if (safe.has(words(match).join(" "))) return ["", match];
    const opening = [...kept, ...OPENINGS].find((o) =>
      match.startsWith(`${o} `),
    );
    const cut = opening ? opening.length + 1 : 0;
    return [match.slice(0, cut), match.slice(cut)];
  };
  /** In a text that is itself a place, a first name alone proves nothing. */
  return (written: string, isPlace = false): string => {
    const people = [...inStory, ...peopleIn(written)];
    return written
      .replace(ALIAS, `$1${OMITTED}`)
      .replace(new RegExp(NAME, "g"), (match, at: number) => {
        const [opening, name] = withoutOpening(match);
        const before = written.slice(0, at);
        const found =
          isPerson(name, people) || (!isPlace && soundsLikePerson(name));
        return found &&
          !PLACE_BEFORE.test(before) &&
          !CORNER_BEFORE.test(before)
          ? `${opening}${OMITTED}`
          : match;
      });
  };
}
