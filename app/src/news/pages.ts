import { Database } from "bun:sqlite";
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

/**
 * The page of each story, byte for byte as the outlet served it, so an analyst
 * can check a story offline or after the outlet removes it. It has its own
 * file: the corpus is searched all day and must stay small.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS pages (
  article_id INTEGER PRIMARY KEY,
  outlet TEXT NOT NULL,
  url TEXT NOT NULL,
  published TEXT,
  status TEXT NOT NULL CHECK (status IN ('wanted','kept','gone')),
  tries INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT,
  type TEXT,
  size INTEGER,
  crc INTEGER,
  sha256 TEXT,
  -- Raw deflate, the format of a ZIP entry: a download copies it as it is.
  body BLOB
);
CREATE INDEX IF NOT EXISTS pages_wanted ON pages (outlet, tries, published) WHERE status = 'wanted';
`;

export type StoryRef = {
  id: number;
  outlet: string;
  url: string;
  published: string | null;
};
export type PageInfo = { id: number; fetched_at: string; sha256: string };
export type PackedPage = {
  size: number;
  crc: number;
  body: Uint8Array<ArrayBuffer>;
};

const MAX_TRIES = 3;

export class PageStore {
  private readonly db: Database;

  constructor(readonly path: string) {
    this.db = new Database(path);
    this.db.exec(
      "PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;",
    );
    this.db.exec(SCHEMA);
  }

  /** Of these stories, the ones with no page and no request for one. */
  unknown(ids: number[]): number[] {
    return this.db
      .query<{ id: number }, [string]>(
        "SELECT value id FROM json_each(?) WHERE value NOT IN (SELECT article_id FROM pages)",
      )
      .all(JSON.stringify(ids))
      .map((r) => r.id);
  }

  want(stories: StoryRef[]) {
    const add = this.db.query(
      "INSERT OR IGNORE INTO pages (article_id, outlet, url, published, status) VALUES (?, ?, ?, ?, 'wanted')",
    );
    this.db.transaction(() => {
      for (const s of stories) add.run(s.id, s.outlet, s.url, s.published);
    })();
  }

  wanted(outlet: string, limit: number): StoryRef[] {
    return this.db
      .query<StoryRef, [string, number]>(
        `SELECT article_id id, outlet, url, published FROM pages
         WHERE outlet = ? AND status = 'wanted' AND tries < ${MAX_TRIES}
         ORDER BY tries, published DESC LIMIT ?`,
      )
      .all(outlet, limit);
  }

  keep(story: StoryRef, bytes: Uint8Array, type: string | null) {
    this.db
      .query(
        `INSERT OR REPLACE INTO pages
         (article_id, outlet, url, published, status, fetched_at, type, size, crc, sha256, body)
         VALUES (?, ?, ?, ?, 'kept', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        story.id,
        story.outlet,
        story.url,
        story.published,
        new Date().toISOString(),
        type,
        bytes.length,
        crc32(bytes),
        new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
        deflateRawSync(bytes),
      );
  }

  gone(id: number) {
    this.db
      .query("UPDATE pages SET status = 'gone' WHERE article_id = ?")
      .run(id);
  }

  failed(id: number) {
    this.db
      .query("UPDATE pages SET tries = tries + 1 WHERE article_id = ?")
      .run(id);
  }

  kept(ids: number[]): Map<number, PageInfo> {
    const rows = this.db
      .query<PageInfo, [string]>(
        `SELECT article_id id, fetched_at, sha256 FROM pages
         WHERE status = 'kept' AND article_id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(ids));
    return new Map(rows.map((r) => [r.id, r]));
  }

  packed(id: number): PackedPage | null {
    return this.db
      .query<PackedPage, [number]>(
        "SELECT size, crc, body FROM pages WHERE article_id = ? AND status = 'kept'",
      )
      .get(id);
  }

  /** The page as the outlet served it. */
  original(id: number): Uint8Array | null {
    const page = this.packed(id);
    return page && inflateRawSync(page.body);
  }
}
