import type { Database } from "bun:sqlite";

import { Texts } from "./same-text.ts";

// How many outlets tell an act in words of their own. `stories` counts every
// copy of an agency's or a press office's text, so it says how widely an act
// was printed, not how well it is known.

const SCHEMA = `
CREATE TABLE IF NOT EXISTS act_voices (
  act_id INTEGER PRIMARY KEY,
  -- acts.stories when it was counted: another number there means count again.
  stories INTEGER NOT NULL,
  outlets INTEGER NOT NULL,
  voices INTEGER NOT NULL
);
`;

type Told = { outlet: string; text: string };

/** The most outlets that can each be given a text no other one is given. */
export function voicesOf(told: Iterable<Told>): {
  outlets: number;
  voices: number;
} {
  const texts = new Texts();
  const printed = new Map<string, Set<number>>();
  for (const { outlet, text } of told) {
    const own = printed.get(outlet) ?? new Set();
    printed.set(outlet, own.add(texts.place(text)));
  }

  const givenTo = new Map<number, string>();
  /** Takes a free text, or one whose outlet can take another. */
  const give = (outlet: string, tried: Set<number>): boolean => {
    for (const text of printed.get(outlet)!) {
      if (tried.has(text)) continue;
      tried.add(text);
      const holder = givenTo.get(text);
      if (holder !== undefined && !give(holder, tried)) continue;
      givenTo.set(text, outlet);
      return true;
    }
    return false;
  };
  const heard = [...printed.keys()].filter((o) => give(o, new Set()));
  return { outlets: printed.size, voices: heard.length };
}

/** Counts the acts whose stories changed. Returns how many it counted. */
export function countVoices(db: Database, limit = 300): number {
  db.exec(SCHEMA);
  db.exec("DELETE FROM act_voices WHERE act_id NOT IN (SELECT id FROM acts)");
  const waiting = db
    .query<{ id: number; stories: number }, [number]>(
      `SELECT id, a.stories FROM acts a LEFT JOIN act_voices v ON v.act_id = a.id
       WHERE v.stories IS NOT a.stories ORDER BY id DESC LIMIT ?`,
    )
    .all(limit);
  const told = db.query<Told, [number]>(
    `SELECT outlet, coalesce(text, '') text FROM articles WHERE id IN (
       SELECT i.article_id FROM act_members m
       JOIN incidents i ON i.id = m.incident_id WHERE m.act_id = ?)
     ORDER BY id`,
  );
  const save = db.query(
    "INSERT OR REPLACE INTO act_voices VALUES (?, ?, ?, ?)",
  );

  for (const { id, stories } of waiting) {
    const { outlets, voices } = voicesOf(told.iterate(id));
    save.run(id, stories, outlets, voices);
  }
  return waiting.length;
}
