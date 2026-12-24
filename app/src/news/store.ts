import { Database } from "bun:sqlite";

import type { StoryRef } from "./pages.ts";

/**
 * The news corpus: every listed story and its full text. The collector writes
 * it, and the extraction and the search read it.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  outlet TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  published TEXT,
  text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'listed'
    CHECK (status IN ('listed','stored','empty','gone','outside')),
  tries INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT
);
CREATE INDEX IF NOT EXISTS articles_pending ON articles (outlet, id) WHERE status = 'listed';
CREATE INDEX IF NOT EXISTS articles_published ON articles (published);
-- Every page asks how many stories are stored, and a scan reads the whole file.
CREATE INDEX IF NOT EXISTS articles_stored ON articles (published) WHERE status = 'stored';
CREATE TABLE IF NOT EXISTS listings (
  outlet TEXT NOT NULL,
  page TEXT NOT NULL,
  stories INTEGER NOT NULL,
  read_at TEXT NOT NULL,
  PRIMARY KEY (outlet, page)
) WITHOUT ROWID;
CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
  title, text, content='articles', content_rowid='id',
  tokenize="unicode61 remove_diacritics 2"
);
CREATE TRIGGER IF NOT EXISTS articles_fts_store AFTER UPDATE OF text ON articles
  WHEN new.status = 'stored' AND old.status <> 'stored' BEGIN
  INSERT INTO articles_fts (rowid, title, text) VALUES (new.id, new.title, new.text);
END;
`;

export type Story = {
  url: string;
  title?: string;
  published?: string;
  /** Set when the listing already carries the whole story, as WordPress does. */
  text?: string;
};

export type Page = { title: string; published?: string; text: string };

/** Sol TV tells a crime in one or two sentences. */
const MIN_TEXT = 80;
const DAY = 86_400_000;

export class NewsStore {
  readonly db: Database;

  constructor(
    path: string,
    readonly from: string,
  ) {
    this.db = new Database(path);
    // The wait comes first: the next pragma already needs the lock, and three
    // services open the file at once. A new index holds it for minutes.
    this.db.exec(
      "PRAGMA busy_timeout = 300000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;",
    );
    this.db.exec(SCHEMA);
  }

  hasListing(outlet: string, page: string): boolean {
    return !!this.db
      .query("SELECT 1 FROM listings WHERE outlet = ? AND page = ?")
      .get(outlet, page);
  }

  /** Records a listing's stories, and the listing itself once it is final. */
  addListing(outlet: string, page: string, stories: Story[], final: boolean) {
    const insert = this.db.query(
      "INSERT INTO articles (url, outlet, title, published) VALUES (?, ?, ?, ?) ON CONFLICT (url) DO NOTHING",
    );
    this.db.transaction(() => {
      for (const s of stories) {
        insert.run(s.url, outlet, s.title ?? "", s.published ?? null);
        if (s.text !== undefined) {
          this.save(s.url, {
            title: s.title ?? "",
            published: s.published,
            text: s.text,
          });
        }
      }
      if (final) {
        this.db
          .query("INSERT OR REPLACE INTO listings VALUES (?, ?, ?, ?)")
          .run(outlet, page, stories.length, new Date().toISOString());
      }
    })();
  }

  /**
   * The stories to read. An outage can use up three tries within minutes, so
   * three more follow, a day apart.
   */
  pending(outlet: string, limit: number, now = Date.now()): StoryRef[] {
    return this.db
      .query<StoryRef, [string, string, number]>(
        `SELECT id, outlet, url, published FROM articles
         WHERE outlet = ? AND status = 'listed'
           AND (tries < 3 OR (tries < 6 AND coalesce(fetched_at, '') < ?))
         ORDER BY tries, published DESC, id DESC LIMIT ?`,
      )
      .all(outlet, new Date(now - DAY).toISOString(), limit);
  }

  refs(ids: number[]): StoryRef[] {
    return this.db
      .query<StoryRef, [string]>(
        "SELECT id, outlet, url, published FROM articles WHERE id IN (SELECT value FROM json_each(?))",
      )
      .all(JSON.stringify(ids));
  }

  /**
   * Says whether the story was stored. One that the page dates before the corpus
   * starts keeps no text.
   */
  save(url: string, page: Page): boolean {
    const row = this.db
      .query<{ published: string | null }, [string]>(
        "SELECT published FROM articles WHERE url = ? AND status = 'listed'",
      )
      .get(url);
    if (!row) return false;
    const published = page.published ?? row.published;
    const outside = !!published && published < this.from;
    const status = outside
      ? "outside"
      : page.text.length < MIN_TEXT
        ? "empty"
        : "stored";
    this.db
      .query(
        "UPDATE articles SET title = CASE WHEN ? <> '' THEN ? ELSE title END, published = ?, text = ?, status = ?, fetched_at = ? WHERE url = ?",
      )
      .run(
        page.title,
        page.title,
        published,
        outside ? "" : page.text,
        status,
        new Date().toISOString(),
        url,
      );
    return status === "stored";
  }

  gone(url: string) {
    this.db.query("UPDATE articles SET status = 'gone' WHERE url = ?").run(url);
  }

  failed(url: string) {
    this.db
      .query(
        "UPDATE articles SET tries = tries + 1, fetched_at = ? WHERE url = ?",
      )
      .run(new Date().toISOString(), url);
  }

  coverage() {
    return this.db
      .query<
        {
          outlet: string;
          stored: number;
          listed: number;
          empty: number;
          gone: number;
          first: string;
          last: string;
          chars: number;
        },
        []
      >(
        `SELECT outlet, sum(status='stored') stored, sum(status='listed') listed, sum(status='empty') empty,
         sum(status='gone') gone, min(CASE WHEN status='stored' THEN published END) first,
         max(CASE WHEN status='stored' THEN published END) last,
         cast(avg(CASE WHEN status='stored' THEN length(text) END) AS INTEGER) chars
         FROM articles GROUP BY outlet ORDER BY stored DESC`,
      )
      .all();
  }
}
