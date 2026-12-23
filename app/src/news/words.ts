import { fold } from "./places.ts";

/** The words of one summary and what they weigh together. */
export type Words = { all: Set<string>; weight: number };

/** The stem is the first six letters: it joins "asaltaron" and "asalto". */
export const stems = (text: string): Set<string> =>
  new Set(
    fold(text)
      .split(" ")
      .filter((w) => w.length > 3 || /^\d+$/.test(w))
      .map((w) => w.slice(0, 6)),
  );

/** How much two summaries say the same. A word few summaries use weighs more. */
export class Likeness {
  private readonly weights = new Map<string, number>();

  constructor(texts: Set<string>[]) {
    const uses = new Map<string, number>();
    for (const words of texts)
      for (const w of words) uses.set(w, (uses.get(w) ?? 0) + 1);
    for (const [w, n] of uses)
      this.weights.set(w, Math.log(1 + texts.length / n));
  }

  weight(word: string): number {
    return this.weights.get(word) ?? 0;
  }

  words(all: Set<string>): Words {
    let weight = 0;
    for (const w of all) weight += this.weight(w);
    return { all, weight };
  }

  /** 1 for the same words, 0 for none in common. */
  between(a: Words, b: Words): number {
    let shared = 0;
    for (const w of a.all) if (b.all.has(w)) shared += this.weight(w);
    return shared ? shared / Math.sqrt(a.weight * b.weight) : 0;
  }
}
