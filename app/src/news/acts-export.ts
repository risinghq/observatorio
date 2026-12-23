import { Database, type SQLQueryBindings } from "bun:sqlite";

import {
  actFilter,
  withGroups,
  type ActQuery,
  type ActRow,
} from "./acts-query.ts";
import { actsWorkbook, type SheetStory } from "./acts-sheet.ts";
import { PageStore } from "./pages.ts";

/** Original pages one download holds, about 200 MB. */
const ZIP_PAGES = 5000;

export type ExportRequest = {
  newsPath: string;
  /** Set to list the stories too, with the pages the download will hold. */
  pagesPath: string | null;
  query: ActQuery;
};
export type ActsExport = {
  book: Uint8Array<ArrayBuffer>;
  /** The stories whose page goes in the download, newest act first. */
  pages: number[];
};

export const pageFile = (id: number) => `noticias/${id}.html`;

/**
 * Builds the workbook in a thread of its own. SQLite answers in the thread that
 * asks, so in the web's own thread a cold disk stops every page meanwhile.
 */
export function exportActs(request: ExportRequest): Promise<ActsExport> {
  const worker = new Worker(new URL("./acts-export.ts", import.meta.url).href);
  return new Promise<ActsExport>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<ActsExport>) => resolve(e.data);
    worker.onerror = (e) => reject(new Error(`acts export: ${e.message}`));
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

if (!Bun.isMainThread)
  self.onmessage = (e: MessageEvent<ExportRequest>) =>
    postMessage(build(e.data));

function build({ newsPath, pagesPath, query }: ExportRequest): ActsExport {
  const db = new Database(newsPath, { readonly: true });
  db.exec("PRAGMA busy_timeout = 10000");
  const all = <T>(sql: string, ...args: SQLQueryBindings[]) =>
    db.query<T, SQLQueryBindings[]>(sql).all(...args);

  const { where, args } = actFilter(query);
  const acts = withGroups(
    db,
    all<ActRow & { urls: string }>(
      `SELECT acts.*, (SELECT group_concat(url, char(10)) FROM (
         SELECT DISTINCT url FROM act_incidents JOIN incidents i ON i.id = incident_id
         JOIN articles a ON a.id = i.article_id WHERE act_id = acts.id LIMIT 10)) urls
       FROM acts WHERE ${where} ORDER BY date DESC, id`,
      ...args,
    ),
  );
  const places = new Map(
    all<{ ubigeo: string; name: string }>("SELECT * FROM places").map((p) => [
      p.ubigeo,
      p.name,
    ]),
  );
  if (!pagesPath) return { book: actsWorkbook(acts, places), pages: [] };

  const stories = all<Omit<SheetStory, "file"> & { id: number }>(
    `SELECT DISTINCT act_id act, a.id, outlet, a.published, title, url
     FROM act_incidents JOIN acts ON acts.id = act_id
     JOIN incidents i ON i.id = incident_id JOIN articles a ON a.id = i.article_id
     WHERE act_id IN (SELECT value FROM json_each(?)) ORDER BY acts.date DESC, act_id, a.published`,
    JSON.stringify(acts.map((a) => a.id)),
  );
  const kept = new PageStore(pagesPath).kept(stories.map((s) => s.id));
  const inside = new Set(
    [...new Set(stories.map((s) => s.id))]
      .filter((id) => kept.has(id))
      .slice(0, ZIP_PAGES),
  );
  const book = actsWorkbook(
    acts,
    places,
    stories.map((s) => ({
      ...s,
      file: inside.has(s.id) ? pageFile(s.id) : null,
      fetched_at: kept.get(s.id)?.fetched_at ?? null,
      sha256: kept.get(s.id)?.sha256 ?? null,
    })),
  );
  return { book, pages: [...inside] };
}
