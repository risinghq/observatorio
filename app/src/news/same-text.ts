import type { Database } from "bun:sqlite";

import { fold } from "./places.ts";

const RUN = 8;
/** With fewer runs of words, two short stories can match by chance. */
const LEAST_RUNS = 20;
const COPIED = 0.5;

function runsOf(text: string): Set<number | bigint> {
  const words = fold(text).split(" ");
  const runs = new Set<number | bigint>();
  for (let i = 0; i + RUN <= words.length; i++)
    runs.add(Bun.hash(words.slice(i, i + RUN).join(" ")));
  return runs;
}

/**
 * Tells copies of one text from texts of their own. Two are one text when half
 * of the shorter stands word for word in the other. A new text is compared only
 * with those that share a run of words with it, since a case can have hundreds.
 */
export class Texts {
  private readonly sizes: number[] = [];
  private readonly holders = new Map<number | bigint, number[]>();

  /** The number of the text: a new one, or that of the text it copies. */
  place(text: string): number {
    const runs = runsOf(text);
    const shared = new Map<number, number>();
    for (const run of runs)
      for (const known of this.holders.get(run) ?? [])
        shared.set(known, (shared.get(known) ?? 0) + 1);

    for (const [known, count] of shared) {
      const shorter = Math.min(this.sizes[known]!, runs.size);
      if (shorter >= LEAST_RUNS && count / shorter >= COPIED) return known;
    }
    return this.add(runs);
  }

  private add(runs: Set<number | bigint>): number {
    const number = this.sizes.push(runs.size) - 1;
    for (const run of runs) {
      const holders = this.holders.get(run);
      if (holders) holders.push(number);
      else this.holders.set(run, [number]);
    }
    return number;
  }
}

/**
 * Whether two outlets tell it, each in its own words. Outlets that print one
 * agency's text count as one.
 */
export function toldApart(
  db: Database,
  stories: { article: number; outlet: string }[],
): boolean {
  if (new Set(stories.map((s) => s.outlet)).size < 2) return false;
  const story = db.query<{ text: string }, [number]>(
    "SELECT text FROM articles WHERE id = ?",
  );
  // Compared as they are read: most often the first two already differ.
  const texts = new Texts();
  const read: { outlet: string; text: number }[] = [];
  for (const { article, outlet } of stories) {
    const text = texts.place(story.get(article)!.text);
    if (read.some((r) => r.outlet !== outlet && r.text !== text)) return true;
    read.push({ outlet, text });
  }
  return false;
}
