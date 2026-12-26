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

/** Whether half of the shorter text stands word for word in the other. */
function copied(a: Set<unknown>, b: Set<unknown>): boolean {
  const [short, long] = a.size < b.size ? [a, b] : [b, a];
  if (short.size < LEAST_RUNS) return false;
  let shared = 0;
  for (const run of short) if (long.has(run)) shared += 1;
  return shared / short.size >= COPIED;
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
  const read: { outlet: string; runs: Set<number | bigint> }[] = [];
  for (const { article, outlet } of stories) {
    const runs = runsOf(story.get(article)!.text);
    if (read.some((r) => r.outlet !== outlet && !copied(r.runs, runs)))
      return true;
    read.push({ outlet, runs });
  }
  return false;
}
