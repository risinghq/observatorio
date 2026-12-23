import { fold } from "./places.ts";

const NUMERALS: Record<string, string> = {
  "2": "ii",
  dos: "ii",
  two: "ii",
  "3": "iii",
  tres: "iii",
  ochenta: "80",
};
const FILLER =
  /^(los?|las?|el|the|de|del|y|e|banda|organizacion|criminal|desconocid[oa]s?)$/;

/** Letters that sound alike become one: "Chuckys" and "Chukis" are one name. */
const sound = (word: string) =>
  word
    .replace(/ck|qu(?=[ei])|c(?![eihk])/g, "k")
    .replace(/z|c(?=[ei])/g, "s")
    .replace(/v/g, "b")
    .replace(/y(?=s?$)/, "i")
    .replace(/(?<=\w{3})s$/, "");

/**
 * One key for every spelling of a group. Case, accents, quotes, articles,
 * plurals and letters that sound alike do not tell groups apart; "II" and
 * "Nueva" do. A name that says nothing gives "", and so does a person the
 * reader took for a group: "hombre de 24 años".
 */
export function groupKey(name: string): string {
  const plain = fold(name.replace(/\(.*?\)/g, " "));
  if (/ de \d+ anos\b/.test(plain)) return "";
  return plain
    .replace(/\b0+(?=[1-9])/g, "")
    .replace(/\bnueva generacion\b/g, "ng")
    .replace(/\bmovimiento revolucionario tupac amaru\b/g, "mrta")
    .split(" ")
    .filter((w) => w && !FILLER.test(w))
    .map((w) => NUMERALS[w] ?? sound(w))
    .join(" ");
}

const OWN_WORD = /^(los|las|la|el|banda|clan|cartel|mafia|comandos?) /;
const QUOTE = /["'“”‘’«»´`]/;
const CALLED =
  /\b(los|las|(bandas?|organizacion(es)?|criminal(es)?|delictiv[oa]s?|terroristas?|megabanda|mafias?|clan|cartel(es)?|faccion|grupos?|(auto)?denominad[oa]s?|llamad[oa]s?|integrantes?|miembros?|movimiento)( (de|del|la|el|los|las|como|transnacional|internacional|venezolana|brasilena))*) $/;

/**
 * Whether a story presents the name as a group's: in quotes, or after a word
 * such as "banda". The reader sometimes takes a victim, a police officer or a
 * company for a group. A name that opens with an article or "clan" needs no more.
 */
export function calledGroup(name: string, story: string): boolean {
  if (OWN_WORD.test(fold(name))) return true;
  const parts = story.toLowerCase().split(name.toLowerCase());
  return parts
    .slice(0, -1)
    .some(
      (before) =>
        QUOTE.test(before.at(-1) ?? "") ||
        CALLED.test(`${fold(before.slice(-80))} `),
    );
}

/** Words that set a splinter or a rival apart from the group it is named for. */
const APART = new Set(["ii", "iii", "ng", "nueba", "nuebo", "anti"]);

function edits(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(
        Math.min(
          row[j]! + 1,
          next[j - 1]! + 1,
          row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    }
    row = next;
  }
  return row.at(-1)!;
}

/**
 * Whether two keys may name one group: a typing slip, or one more word such as
 * a place. Only a person can tell, so this suggests and never joins.
 */
export function alike(a: string, b: string): boolean {
  const [short, long] = [a.split(" "), b.split(" ")].sort(
    (x, y) => x.length - y.length,
  ) as [string[], string[]];
  const extra = long.filter((w) => !short.includes(w));
  const missing = short.filter((w) => !long.includes(w));
  if ([...extra, ...missing].some((w) => APART.has(w))) return false;
  if (!missing.length) {
    return extra.length === 1 && short.some((w) => !APART.has(w));
  }
  const slips = Math.max(1, Math.floor(Math.min(a.length, b.length) / 8));
  return a.length > 4 && b.length > 4 && edits(a, b) <= slips;
}

const SENTENCES = new Intl.Segmenter("es", { granularity: "sentence" });
/** Letters of the longest sentence that shows whole. */
const WHOLE = 400;

/** The sentence of a story that first names the group, as the outlet wrote it. */
export function namingSentence(text: string, name: string): string | null {
  const sought = ` ${groupKey(name)} `;
  if (!sought.trim()) return null;
  const names = (part: string) =>
    ` ${groupKey(part.replace(/[()]/g, " "))} `.includes(sought);
  const sentence = [...SENTENCES.segment(text)]
    .find((s) => names(s.segment))
    ?.segment.trim();
  if (!sentence || sentence.length <= WHOLE) return sentence ?? null;

  const words = sentence.split(/\s+/);
  const last = words.findIndex((_, i) =>
    names(words.slice(0, i + 1).join(" ")),
  );
  const [from, to] = [Math.max(0, last - 35), last + 20];
  return [
    ...(from > 0 ? ["…"] : []),
    ...words.slice(from, to),
    ...(to < words.length ? ["…"] : []),
  ].join(" ");
}
