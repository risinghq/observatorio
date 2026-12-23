import type { Database, SQLQueryBindings } from "bun:sqlite";
import { Hono } from "hono";
import { z } from "zod";

import { requireRole, type AppEnv } from "../auth.ts";
import { actsWorkbook } from "./acts-sheet.ts";

const PAGE = 50;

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
  stories: number;
};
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
export function actRoutes(db: Database): Hono<AppEnv> {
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
  const withGroups = <T extends Act>(acts: T[]) => {
    const groups = groupsOf(acts.map((a) => a.id));
    return acts.map((a) => ({
      ...a,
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
    const acts = all<Act>(
      `SELECT * FROM acts WHERE ${where} ORDER BY date DESC, stories DESC, id LIMIT ${PAGE} OFFSET ${offset}`,
      ...args,
    );
    return c.json({ acts: withGroups(acts), page: PAGE });
  });

  api.get("/acts.xlsx", (c) => {
    const { where, args } = actFilter(c.req.query());
    const acts = all<Act & { urls: string }>(
      `SELECT acts.*, (SELECT group_concat(url, char(10)) FROM (
         SELECT DISTINCT url FROM act_incidents JOIN incidents i ON i.id = incident_id
         JOIN articles a ON a.id = i.article_id WHERE act_id = acts.id LIMIT 10)) urls
       FROM acts WHERE ${where} ORDER BY date DESC, id`,
      ...args,
    );
    const places = all<{ ubigeo: string; name: string }>(
      "SELECT * FROM places",
    );
    const book = actsWorkbook(
      withGroups(acts),
      new Map(places.map((p) => [p.ubigeo, p.name])),
    );
    return c.body(book as Uint8Array<ArrayBuffer>, 200, {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="hechos.xlsx"`,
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
    const act = all<Act>(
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
    const acts = all<Act & { role: string }>(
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
    const acts = all<Act>(
      `SELECT DISTINCT acts.* FROM acts JOIN act_incidents ON act_id = acts.id
       JOIN incidents i ON i.id = incident_id WHERE i.article_id = ?`,
      id,
    );
    return c.json({ story, acts: withGroups(acts) });
  });

  return api;
}
