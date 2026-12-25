import type { Database } from "bun:sqlite";

import { type Note, OutOfQuota } from "./incidents.ts";

/** An act and the stories that tell most of it. */
export type Told = { id: number; summary: string; notes: Note[] };
/** An answer about one act and the model that gave it. */
export type Answered<Answer> = Answer & { id: number; model: string };
export type ActAsk<Answer> = (acts: Told[]) => Promise<Answered<Answer>[]>;

/** Asks the first one that has quota left. */
export const firstFree =
  <Answer>(asks: ActAsk<Answer>[]): ActAsk<Answer> =>
  async (acts) => {
    let spent: unknown;
    for (const ask of asks)
      try {
        return await ask(acts);
      } catch (e) {
        if (!(e instanceof OutOfQuota)) throw e;
        spent = e;
      }
    throw spent;
  };

/** What a second read of the acts asks for and where it goes. */
export type ActRead<Answer> = {
  /** Holds `READ_COLUMNS` and the read's own columns. */
  table: string;
  /** The violent acts it reads, as SQL. All of them without it. */
  about?: string;
  /** Letters of each story the model gets. */
  letters: number;
  /** Stores what the stories back, over what an earlier read left. */
  store: (db: Database, act: Told, answer: Answer) => void;
};

/** `stories` is how many the act had when it was read; null is not read. */
export const READ_COLUMNS = `
  act_id INTEGER PRIMARY KEY,
  tries INTEGER NOT NULL DEFAULT 0,
  stories INTEGER,
  model TEXT`;

/** The crimes against people, for an SQL `IN`. */
export const VIOLENT_CRIMES =
  "'homicidio', 'sicariato', 'extorsion', 'ataque_armado', 'secuestro'";

const STORIES = 2;
const PER_CALL = 6;
const TRIES = 3;

/** A text's words alone, to find a quote whatever its accents and marks. */
export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ");

/** The words of an act's stories, with a space at each end. */
export const wordsOf = (notes: Note[]) =>
  ` ${plain(notes.map((n) => `${n.title} ${n.text}`).join(" "))} `;

/** Asks a model about each violent act once, from its longest stories. */
export class ActReader<Answer> {
  constructor(
    private readonly db: Database,
    private readonly read: ActRead<Answer>,
    private readonly ask: ActAsk<Answer>,
    private readonly log: (line: string) => void = () => {},
  ) {}

  /** Reads the next acts that wait. Returns how many it settled. */
  async round(calls = 8): Promise<number> {
    const waiting = this.waiting(calls * PER_CALL).map((act) => this.told(act));
    const batches = Array.from(
      { length: Math.ceil(waiting.length / PER_CALL) },
      (_, i) => waiting.slice(i * PER_CALL, (i + 1) * PER_CALL),
    );

    let done = 0;
    let spent: OutOfQuota | null = null;
    await Promise.all(
      batches.map(async (batch) => {
        try {
          const answers = await this.ask(batch);
          done += this.keep(batch, answers);
        } catch (e) {
          if (e instanceof OutOfQuota) {
            spent = e;
            return;
          }
          this.keep(batch, []);
          this.log(`${this.read.table} failed: ${(e as Error).message}`);
        }
      }),
    );

    if (spent) throw spent;
    return done;
  }

  /**
   * The acts not read yet, the deaths first. An act read from its only story
   * is read again once the press has told more.
   */
  private waiting(limit: number) {
    return this.db
      .query<{ id: number; summary: string }, [number]>(
        `SELECT acts.id, acts.summary
         FROM acts LEFT JOIN ${this.read.table} done ON act_id = acts.id
         WHERE crime IN (${VIOLENT_CRIMES}) AND ${this.read.about ?? "1"}
         AND (act_id IS NULL OR (done.stories IS NULL AND tries < ${TRIES})
           OR (done.stories = 1 AND acts.stories > 2 AND tries < ${2 * TRIES}))
         ORDER BY crime IN ('homicidio', 'sicariato') DESC, acts.date DESC, acts.id
         LIMIT ?`,
      )
      .all(limit);
  }

  /** The act with its longest stories, one of each outlet. */
  private told(act: { id: number; summary: string }): Told {
    const { letters } = this.read;
    const rows = this.db
      .query<Note & { size: number }, [number]>(
        `SELECT a.id, outlet, published, title, substr(text, 1, ${letters}) text,
           max(min(length(text), ${letters})) size
         FROM act_members JOIN incidents i ON i.id = incident_id
         JOIN articles a ON a.id = i.article_id
         WHERE act_id = ? GROUP BY outlet ORDER BY size DESC, a.id LIMIT ${STORIES}`,
      )
      .all(act.id);
    return { ...act, notes: rows.map(({ size: _size, ...note }) => note) };
  }

  /** An act the model gave no answer for counts a try. */
  private keep(batch: Told[], given: Answered<Answer>[]): number {
    const answers = new Map(given.map((answer) => [answer.id, answer]));
    const { table, store } = this.read;

    const tried = this.db.query(
      `INSERT INTO ${table} (act_id, tries) VALUES (?, 1)
       ON CONFLICT DO UPDATE SET tries = tries + 1`,
    );
    const read = this.db.query(
      `UPDATE ${table}
       SET stories = (SELECT stories FROM acts WHERE id = ?1), model = ?2
       WHERE act_id = ?1`,
    );

    let done = 0;
    this.db
      .transaction(() => {
        for (const act of batch) {
          tried.run(act.id);
          const answer = answers.get(act.id);
          if (!answer) continue;

          read.run(act.id, answer.model);
          store(this.db, act, answer);
          done += 1;
        }
      })
      .immediate();
    return done;
  }
}
