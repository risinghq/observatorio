import type { Database, SQLQueryBindings } from "bun:sqlite";
import { Hono } from "hono";
import { z } from "zod";

import { requireRole, type AppEnv } from "../auth.ts";
import { packed, zipStream, type ZipEntry } from "../zip.ts";
import { actsWorkbook, type SheetStory } from "./acts-sheet.ts";
import type { People } from "./incidents.ts";
import type { PageStore } from "./pages.ts";

const PAGE = 50;
/** Original pages one download holds, about 200 MB. */
const ZIP_PAGES = 5000;

export type Act = {
  id: number;
  crime: string;
  outcome: string;
  date: string;
  dated: number;
  ubigeo: string | null;
  summary: string;
  method: string | null;
  weapon: string | null;
  target: string | null;
  spot: string | null;
  people: People;
  stories: number;
};
/** SQLite keeps the counts as JSON. */
type ActRow = Omit<Act, "people"> & { people: string | null };
export type GroupRef = { id: number; name: string; role: string };

/** Every word must appear, and the last one may be half typed. */
export function matchQuery(q: string): string | null {
  const words = q.match(/[\p{L}\p{N}]+/gu);
  if (!words) return null;
  return words
    .map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`))
    .join(" ");
}

type Filter = { where: string; args: SQLQueryBindings[] };

function actFilter(q: Record<string, string | undefined>): Filter {
  const conds: string[] = ["1"];
  const args: SQLQueryBindings[] = [];
  const add = (cond: string, ...values: SQLQueryBindings[]) => {
    conds.push(cond);
    args.push(...values);
  };
  if (q.crime) add("acts.crime = ?", q.crime);
  if (q.target) add("acts.target = ?", q.target);
  if (q.place && /^\d+$/.test(q.place))
    add("acts.ubigeo GLOB ?", `${q.place}*`);
  if (q.from) add("acts.date >= ?", q.from);
  if (q.to) add("acts.date <= ?", q.to);
  if (q.group === "any") {
    add(
      `EXISTS (SELECT 1 FROM act_groups g JOIN groups ON groups.id = g.group_id
       WHERE g.act_id = acts.id AND NOT hidden)`,
    );
  } else if (q.group) {
    add(
      "EXISTS (SELECT 1 FROM act_groups g WHERE g.act_id = acts.id AND g.group_id = ?)",
      Number(q.group),
    );
  }
  const match = q.q && matchQuery(q.q);
  if (match) {
    add(
      `acts.id IN (SELECT act_id FROM act_incidents JOIN incidents i ON i.id = incident_id
       WHERE i.article_id IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?))`,
      match,
    );
  }
  return { where: conds.join(" AND "), args };
}

const count = <T extends string>(values: T[]): [T, number][] => {
  const seen = new Map<T, number>();
  for (const v of values) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen].sort((a, b) => b[1] - a[1]);
};

/** The groups, acts and stories the three pages read. */
export function actRoutes(db: Database, pages: PageStore): Hono<AppEnv> {
  const api = new Hono<AppEnv>();
  const all = <T>(sql: string, ...args: SQLQueryBindings[]) =>
    db.query<T, SQLQueryBindings[]>(sql).all(...args);

  const groupsOf = (acts: number[]) =>
    Map.groupBy(
      all<GroupRef & { act: number }>(
        `SELECT act_id act, groups.id, name, role FROM act_groups JOIN groups ON groups.id = group_id
         WHERE NOT hidden AND act_id IN (SELECT value FROM json_each(?)) ORDER BY name`,
        JSON.stringify(acts),
      ),
      (g) => g.act,
    );
  const withGroups = <T extends ActRow>(acts: T[]) => {
    const groups = groupsOf(acts.map((a) => a.id));
    return acts.map((a) => ({
      ...a,
      people: JSON.parse(a.people ?? "{}") as People,
      groups: (groups.get(a.id) ?? []).map(({ id, name, role }) => ({
        id,
        name,
        role,
      })),
    }));
  };

  api.get("/status", (c) =>
    c.json(
      all(
        `SELECT (SELECT count(*) FROM articles WHERE status = 'stored') stories,
         (SELECT count(*) FROM readings WHERE status = 'waiting') waiting,
         (SELECT count(*) FROM acts) acts,
         (SELECT max(published) FROM articles WHERE status = 'stored') latest`,
      )[0] as object,
    ),
  );

  api.get("/places", (c) =>
    c.json({ places: all("SELECT ubigeo, name FROM places ORDER BY ubigeo") }),
  );

  api.get("/acts", (c) => {
    const q = c.req.query();
    const { where, args } = actFilter(q);
    const offset = Math.max(0, Number(q.page ?? 0) || 0) * PAGE;
    const acts = all<ActRow>(
      `SELECT * FROM acts WHERE ${where} ORDER BY date DESC, stories DESC, id LIMIT ${PAGE} OFFSET ${offset}`,
      ...args,
    );
    return c.json({ acts: withGroups(acts), page: PAGE });
  });

  const sheetActs = ({ where, args }: Filter) =>
    withGroups(
      all<ActRow & { urls: string }>(
        `SELECT acts.*, (SELECT group_concat(url, char(10)) FROM (
         SELECT DISTINCT url FROM act_incidents JOIN incidents i ON i.id = incident_id
         JOIN articles a ON a.id = i.article_id WHERE act_id = acts.id LIMIT 10)) urls
       FROM acts WHERE ${where} ORDER BY date DESC, id`,
        ...args,
      ),
    );
  const placeNames = () =>
    new Map(
      all<{ ubigeo: string; name: string }>("SELECT * FROM places").map((p) => [
        p.ubigeo,
        p.name,
      ]),
    );

  api.get("/acts.xlsx", (c) => {
    const book = actsWorkbook(
      sheetActs(actFilter(c.req.query())),
      placeNames(),
    );
    return c.body(book as Uint8Array<ArrayBuffer>, 200, {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="hechos.xlsx"`,
    });
  });

  // The workbook and the original page of each story, to work without internet.
  api.get("/acts.zip", (c) => {
    const acts = sheetActs(actFilter(c.req.query()));
    const stories = all<Omit<SheetStory, "file"> & { id: number }>(
      `SELECT DISTINCT act_id act, a.id, outlet, a.published, title, url
       FROM act_incidents JOIN acts ON acts.id = act_id
       JOIN incidents i ON i.id = incident_id JOIN articles a ON a.id = i.article_id
       WHERE act_id IN (SELECT value FROM json_each(?)) ORDER BY acts.date DESC, act_id, a.published`,
      JSON.stringify(acts.map((a) => a.id)),
    );
    const kept = pages.kept(stories.map((s) => s.id));
    const inside = new Set(
      [...new Set(stories.map((s) => s.id))]
        .filter((id) => kept.has(id))
        .slice(0, ZIP_PAGES),
    );
    const file = (id: number) => `noticias/${id}.html`;
    const book = actsWorkbook(
      acts,
      placeNames(),
      stories.map((s) => ({
        ...s,
        file: inside.has(s.id) ? file(s.id) : null,
        fetched_at: kept.get(s.id)?.fetched_at ?? null,
        sha256: kept.get(s.id)?.sha256 ?? null,
      })),
    );
    function* entries(): Generator<ZipEntry> {
      yield packed("hechos.xlsx", book);
      for (const id of inside) {
        const page = pages.packed(id);
        if (page) yield { name: file(id), ...page };
      }
    }
    return c.body(zipStream(entries()), 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="hechos.zip"`,
    });
  });

  // The map, the bars and the total of the same filter as the list.
  api.get("/acts/summary", (c) => {
    const { where, args } = actFilter(c.req.query());
    const rows = all<{ ubigeo: string | null; month: string; crime: string }>(
      `SELECT ubigeo, substr(date, 1, 7) month, crime FROM acts WHERE ${where}`,
      ...args,
    );
    return c.json({
      total: rows.length,
      places: count(rows.flatMap((r) => r.ubigeo ?? [])),
      months: count(rows.map((r) => r.month)).sort(),
      crimes: count(rows.map((r) => r.crime)),
    });
  });

  api.get("/acts/:id{[0-9]+}", (c) => {
    // A rebuild can fold an act into an older one; its first incident leads there.
    const act = all<ActRow>(
      `SELECT * FROM acts WHERE id = coalesce(
         (SELECT act_id FROM act_incidents WHERE incident_id = ?1), ?1)`,
      Number(c.req.param("id")),
    )[0];
    if (!act) return c.json({ error: "not_found" }, 404);
    const sources = all(
      `SELECT a.id, a.url, a.outlet, a.title, a.published, i.summary, i.method
       FROM act_incidents JOIN incidents i ON i.id = incident_id JOIN articles a ON a.id = i.article_id
       WHERE act_id = ? ORDER BY a.published, a.id`,
      act.id,
    );
    return c.json({ act: withGroups([act])[0], sources });
  });

  api.get("/groups", (c) => {
    const q = c.req.query();
    const { where, args } = actFilter({ ...q, group: "", q: "" });
    const rows = all<{
      id: number;
      name: string;
      role: string;
      date: string;
      crime: string;
      ubigeo: string | null;
    }>(
      `SELECT groups.id, name, role, date, crime, ubigeo
       FROM act_groups JOIN groups ON groups.id = group_id JOIN acts ON acts.id = act_id
       WHERE NOT hidden AND ${where}`,
      ...args,
    );
    const groups = [...Map.groupBy(rows, (r) => r.id).values()].map((uses) => {
      const acted = uses.filter((u) => /autor$/.test(u.role));
      const shown = acted.length ? acted : uses;
      return {
        id: uses[0]!.id,
        name: uses[0]!.name,
        acts: acted.length,
        mentions: uses.length - acted.length,
        first: shown.map((u) => u.date).sort()[0],
        last: shown
          .map((u) => u.date)
          .sort()
          .at(-1),
        crimes: count(shown.map((u) => u.crime)).slice(0, 3),
        places: count(shown.flatMap((u) => u.ubigeo ?? [])).slice(0, 3),
      };
    });
    groups.sort(
      (a, b) =>
        b.acts - a.acts ||
        b.mentions - a.mentions ||
        a.name.localeCompare(b.name, "es"),
    );
    return c.json({ groups });
  });

  api.get("/groups/:id{[0-9]+}", (c) => {
    const id = Number(c.req.param("id"));
    const group = all<{ id: number; name: string; hidden: number }>(
      "SELECT id, name, hidden FROM groups WHERE id = coalesce((SELECT joined_to FROM groups WHERE id = ?1), ?1)",
      id,
    )[0];
    if (!group) return c.json({ error: "not_found" }, 404);
    const acts = all<ActRow & { role: string }>(
      `SELECT acts.*, role FROM act_groups JOIN acts ON acts.id = act_id
       WHERE group_id = ? ORDER BY date DESC, id`,
      group.id,
    );
    const acted = acts.filter((a) => /autor$/.test(a.role));
    const related = all(
      `SELECT groups.id, name, count(*) acts, sum(o.role = 'rival' OR mine.role = 'rival') rival
       FROM act_groups mine JOIN act_groups o ON o.act_id = mine.act_id AND o.group_id <> mine.group_id
       JOIN groups ON groups.id = o.group_id
       WHERE mine.group_id = ? AND NOT hidden GROUP BY groups.id ORDER BY acts DESC, name LIMIT 20`,
      group.id,
    );
    return c.json({
      group,
      spellings: all<{ id: number; name: string }>(
        "SELECT id, name FROM groups WHERE joined_to = ? ORDER BY name",
        group.id,
      ),
      places: count(acted.flatMap((a) => a.ubigeo ?? [])),
      crimes: count(acted.map((a) => a.crime)),
      targets: count(acted.flatMap((a) => a.target ?? [])),
      months: count(acted.map((a) => a.date.slice(0, 7))).sort(),
      weapons: count(acted.flatMap((a) => a.weapon?.toLowerCase() ?? [])).slice(
        0,
        6,
      ),
      related,
      acts: withGroups(acts),
    });
  });

  const change = z.union([
    z.object({ joined_to: z.number().int().nullable() }),
    z.object({ hidden: z.boolean() }),
  ]);
  api.patch("/groups/:id{[0-9]+}", requireRole("analyst"), async (c) => {
    const id = Number(c.req.param("id"));
    const body = change.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    if ("hidden" in body.data) {
      db.query("UPDATE groups SET hidden = ? WHERE id = ?").run(
        body.data.hidden ? 1 : 0,
        id,
      );
      return c.json({ ok: true });
    }
    if (body.data.joined_to === null) {
      // The next rebuild gives the group its own acts back.
      db.query("UPDATE groups SET joined_to = NULL WHERE id = ?").run(id);
      return c.json({ ok: true, id });
    }
    const to = all<{ id: number }>(
      "SELECT coalesce(joined_to, id) id FROM groups WHERE id = ?",
      body.data.joined_to,
    )[0]?.id;
    if (!to || to === id) return c.json({ error: "same_group" }, 422);
    db.transaction(() => {
      db.query(
        "UPDATE groups SET joined_to = ?1 WHERE id = ?2 OR joined_to = ?2",
      ).run(to, id);
      db.query(
        "UPDATE OR IGNORE act_groups SET group_id = ? WHERE group_id = ?",
      ).run(to, id);
      db.query("DELETE FROM act_groups WHERE group_id = ?").run(id);
    })();
    return c.json({ ok: true, id: to });
  });

  api.get("/stories", (c) => {
    const q = c.req.query();
    const match = matchQuery(q.q ?? "");
    if (!match) return c.json({ total: 0, stories: [] });
    const dates = ["status = 'stored'"];
    const args: SQLQueryBindings[] = [match];
    if (q.from) {
      dates.push("published >= ?");
      args.push(q.from);
    }
    if (q.to) {
      dates.push("published <= ?");
      args.push(q.to);
    }
    // The count and the order read the indexes alone, and only the page's own
    // stories are loaded: a common word matches thousands, and each is a read
    // from disk. The + keeps SQLite from searching once per story.
    const stored = "FROM articles INDEXED BY articles_stored WHERE";
    const matched = `${stored} +id IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?)
      AND ${dates.join(" AND ")}`;
    const offset = Math.max(0, Number(q.page ?? 0) || 0) * PAGE;
    const ids = all<{ id: number }>(
      q.order === "date"
        ? `SELECT id ${matched} ORDER BY published DESC, id DESC LIMIT ${PAGE} OFFSET ${offset}`
        : `SELECT rowid id FROM articles_fts WHERE articles_fts MATCH ?
           AND +rowid IN (SELECT id ${stored} ${dates.join(" AND ")})
           ORDER BY rank LIMIT ${PAGE} OFFSET ${offset}`,
      ...args,
    ).map((r) => r.id);
    const rows = all<{ id: number }>(
      `SELECT a.id, a.outlet, a.title, a.published, a.url,
       snippet(articles_fts, 1, char(2), char(3), '…', 32) snippet
       FROM articles_fts JOIN articles a ON a.id = articles_fts.rowid
       WHERE articles_fts MATCH ? AND articles_fts.rowid IN (SELECT value FROM json_each(?))`,
      match,
      JSON.stringify(ids),
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    return c.json({
      total: all<{ n: number }>(`SELECT count(*) n ${matched}`, ...args)[0]!.n,
      stories: ids.map((id) => byId.get(id)),
    });
  });

  api.get("/stories/:id{[0-9]+}", (c) => {
    const id = Number(c.req.param("id"));
    const story = all<object>(
      "SELECT id, outlet, title, published, url, text FROM articles WHERE id = ? AND status = 'stored'",
      id,
    )[0];
    if (!story) return c.json({ error: "not_found" }, 404);
    const acts = all<ActRow>(
      `SELECT DISTINCT acts.* FROM acts JOIN act_incidents ON act_id = acts.id
       JOIN incidents i ON i.id = incident_id WHERE i.article_id = ?`,
      id,
    );
    const page = pages.kept([id]).get(id)?.fetched_at ?? null;
    return c.json({ story: { ...story, page }, acts: withGroups(acts) });
  });

  // Always a download: shown here, the outlet's scripts would run as this app.
  api.get("/stories/:id{[0-9]+}/page", (c) => {
    const id = Number(c.req.param("id"));
    const page = pages.original(id);
    if (!page) return c.json({ error: "not_found" }, 404);
    return c.body(page as Uint8Array<ArrayBuffer>, 200, {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="noticia-${id}.html"`,
      "x-content-type-options": "nosniff",
    });
  });

  return api;
}
