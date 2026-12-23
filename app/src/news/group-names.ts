import { fold } from "./places.ts";

const NUMERALS: Record<string, string> = {
  "2": "ii",
  dos: "ii",
  two: "ii",
  "3": "iii",
  tres: "iii",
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
 * "Nueva" do. A name that says nothing gives "".
 */
export function groupKey(name: string): string {
  return fold(name.replace(/\(.*?\)/g, " "))
    .replace(/\bnueva generacion\b/g, "ng")
    .replace(/\bmovimiento revolucionario tupac amaru\b/g, "mrta")
    .split(" ")
    .filter((w) => w && !FILLER.test(w))
    .map((w) => NUMERALS[w] ?? sound(w))
    .join(" ");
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
