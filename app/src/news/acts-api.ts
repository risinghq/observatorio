import type { Database, SQLQueryBindings } from "bun:sqlite";
import { Hono } from "hono";
import { z } from "zod";

import { requireRole, type AppEnv } from "../auth.ts";
import { packed, zipStream, type ZipEntry } from "../zip.ts";
import { actDetail } from "./act-detail.ts";
import { linkGroups } from "./act-groups.ts";
import { exportActs, pageFile } from "./acts-export.ts";
import {
  actFilter,
  dayAgo,
  firstDay,
  matchQuery,
  periodColumn,
  placeCodes,
  STATE,
  withGroups,
  type ActQuery,
  type ActRow,
} from "./acts-query.ts";
import { describeActs } from "./acts.ts";
import { attackedCompanies } from "./attacked-companies.ts";
import { attackedDistricts } from "./attacked-districts.ts";
import { briefActs } from "./brief.ts";
import {
  actsApart,
  currentAct,
  putTogether,
  takeOut,
  type How,
} from "./cases.ts";
import {
  actsCompared,
  groupChanges,
  storiesRead,
  twoPeriods,
} from "./change.ts";
import { alike, groupKey, namingSentence } from "./group-names.ts";
import { groupTrends, headsOf, membersOf } from "./group-trends.ts";
import { deathsByPlace } from "./deaths.ts";
import { findExtortionWays } from "./extortion-ways.ts";
import { followUp } from "./follow-up.ts";
import { nextPlaces } from "./next.ts";
import type { PageStore } from "./pages.ts";
import { findPatterns } from "./patterns.ts";
import { backingCounts, groupRelations } from "./relations.ts";
import { similarActs } from "./similar.ts";

const PAGE = 50;
const SUMMARY_GROUPS = 100;

const count = <T extends string>(values: T[]): [T, number][] => {
  const seen = new Map<T, number>();
  for (const v of values) seen.set(v, (seen.get(v) ?? 0) + 1);
  return [...seen].sort((a, b) => b[1] - a[1]);
};

/** Groups whose name is close to this one's and that act in its departments. */
function similarGroups(db: Database, id: number): number[] {
  const rows = db
    .query<{ id: number; key: string; department: string | null }, []>(
      `SELECT groups.id, key, substr(ubigeo, 1, 2) department
       FROM act_groups JOIN groups ON groups.id = group_id JOIN acts ON acts.id = act_id
       WHERE NOT hidden`,
    )
    .all();
  const groups = Map.groupBy(rows, (r) => r.id);
  const mine = groups.get(id);
  if (!mine) return [];
  const where = new Set(mine.flatMap((r) => r.department ?? []));
  return [...groups.values()]
    .filter(
      ([first, ...rest]) =>
        first!.id !== id &&
        alike(first!.key, mine[0]!.key) &&
        [first!, ...rest].some((r) => r.department && where.has(r.department)),
    )
    .sort((a, b) => b.length - a.length)
    .slice(0, 5)
    .map((uses) => uses[0]!.id);
}

/** Every group in the filtered acts, the ones in most of them first. */
function groupCounts(db: Database, q: ActQuery) {
  const { where, args } = actFilter(q);
  const rows = db
    .query<
      {
        act: number;
        id: number;
        name: string;
        role: string;
        date: string;
        crime: string;
        ubigeo: string | null;
      },
      SQLQueryBindings[]
    >(
      `SELECT acts.id act, groups.id, name, role, date, crime, ubigeo
       FROM acts JOIN act_groups ON act_id = acts.id JOIN groups ON groups.id = group_id
       WHERE NOT hidden AND ${where}`,
    )
    .all(...args);
  return [...Map.groupBy(rows, (r) => r.id).values()]
    .map((uses) => {
      const acted = uses.filter((u) => /autor$/.test(u.role));
      const shown = acted.length ? acted : uses;
      return {
        id: uses[0]!.id,
        name: uses[0]!.name,
        acts: acted.length,
        mentions: uses.length - acted.length,
        last: shown.reduce((last, u) => (u.date > last ? u.date : last), ""),
        crime: count(shown.map((u) => u.crime))[0]![0],
        place:
          count(shown.flatMap((u) => u.ubigeo?.slice(0, 4) ?? []))[0]?.[0] ??
          null,
      };
    })
    .sort(
      (a, b) =>
        b.acts + b.mentions - (a.acts + a.mentions) ||
        a.name.localeCompare(b.name, "es"),
    );
}

/** The groups, acts and stories the web reads. */
export function actRoutes(db: Database, pages: PageStore): Hono<AppEnv> {
  const api = new Hono<AppEnv>();
  const all = <T>(sql: string, ...args: SQLQueryBindings[]) =>
    db.query<T, SQLQueryBindings[]>(sql).all(...args);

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
      `SELECT * FROM acts WHERE ${where} ORDER BY ${periodColumn(q)} DESC, stories DESC, id LIMIT ${PAGE} OFFSET ${offset}`,
      ...args,
    );
    return c.json({ acts: withGroups(db, acts), page: PAGE });
  });

  api.get("/acts.xlsx", async (c) => {
    const { book } = await exportActs({
      newsPath: db.filename,
      pagesPath: null,
      query: c.req.query(),
    });
    return c.body(book, 200, {
      "content-type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="hechos.xlsx"`,
    });
  });

  // The workbook and the original page of each story, to work without internet.
  api.get("/acts.zip", async (c) => {
    const { book, pages: inside } = await exportActs({
      newsPath: db.filename,
      pagesPath: pages.path,
      query: c.req.query(),
    });
    function* entries(): Generator<ZipEntry> {
      yield packed("hechos.xlsx", book);
      for (const id of inside) {
        const page = pages.packed(id);
        if (page) yield { name: pageFile(id), ...page };
      }
    }
    return c.body(zipStream(entries()), 200, {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="hechos.zip"`,
    });
  });

  api.get("/acts/brief", (c) => c.json({ acts: briefActs(db, c.req.query()) }));

  api.get("/acts/next", (c) => c.json(nextPlaces(db, c.req.query())));

  api.get("/acts/patterns", (c) => c.json(findPatterns(db, c.req.query())));

  api.get("/acts/extortion", (c) =>
    c.json(findExtortionWays(db, c.req.query())),
  );

  api.get("/acts/deaths", (c) => {
    const year = c.req.query("year") ?? "";
    if (!/^\d{4}$/.test(year)) return c.json({ error: "invalid_year" }, 400);
    return c.json({ deaths: deathsByPlace(db, Number(year)) });
  });

  // What the screen shows beside the list. Each count leaves its own filter
  // out, so the values a reader could switch to keep their numbers.
  api.get("/acts/summary", (c) => {
    const q: ActQuery = c.req.query();
    const counts = (column: string, filter: ActQuery) => {
      const { where, args } = actFilter(filter);
      return all<{ value: string | null; acts: number }>(
        `SELECT ${column} value, count(*) acts FROM acts WHERE ${where} GROUP BY 1 ORDER BY 2 DESC, 1`,
        ...args,
      ).flatMap((r) => (r.value ? [[r.value, r.acts] as const] : []));
    };
    const total = (filter: ActQuery) => {
      const { where, args } = actFilter(filter);
      return all<{ n: number }>(
        `SELECT count(*) n FROM acts WHERE ${where}`,
        ...args,
      )[0]!.n;
    };
    // A chosen district is seen beside the others of its province.
    const provinces = placeCodes(q.place).map((code) => code.slice(0, 4));
    const around = { place: provinces.join() };
    const tally = (filter: ActQuery) => ({
      total: total(filter),
      places: counts("ubigeo", { ...filter, ...around }),
      // A chosen crime shows all its acts, so its count holds them all too.
      crimes: counts("crime", { ...filter, crime: "", todo: "1" }),
    });
    const groups = groupCounts(db, q);
    // The list of older cases that moved has no period before it.
    const periods = q.moved ? null : twoPeriods(q);
    const earlier = periods && {
      ...q,
      days: "",
      ...periods.before,
      told: periods.told,
    };
    return c.json({
      ...tally(q),
      around: total({ ...q, ...around }),
      all: total({ ...q, todo: "1" }),
      moved: firstDay(q) ? total({ ...q, moved: "1" }) : 0,
      months: counts(`substr(${periodColumn(q)}, 1, 7)`, {
        ...q,
        from: "",
        to: dayAgo(0),
        days: "",
      }).sort(),
      targets: counts("target", { ...q, target: "" }),
      states: counts(STATE, { ...q, state: "" }),
      arms: counts("arms", { ...q, arms: "" }),
      groups: groups.slice(0, SUMMARY_GROUPS),
      relations: groupRelations(db, q),
      backing: backingCounts(db, q),
      before: earlier && {
        ...periods.before,
        ...tally(earlier),
        groups: groupChanges(groups, groupCounts(db, earlier)),
        read: [storiesRead(db, periods.now), storiesRead(db, periods.before)],
        compared: [
          actsCompared(db, periods.now),
          actsCompared(db, periods.before),
        ],
      },
    });
  });

  /** An act joined to another is found there, so an old link stays valid. */
  const actOf = (id: number) =>
    all<ActRow>("SELECT * FROM acts WHERE id = ?", currentAct(db, id))[0];

  api.get("/acts/:id{[0-9]+}", (c) => {
    const act = actOf(Number(c.req.param("id")));
    if (!act) return c.json({ error: "not_found" }, 404);
    const shown = new Set(
      all<{ key: string }>("SELECT key FROM groups WHERE NOT hidden").map(
        (g) => g.key,
      ),
    );
    const sources = all<{
      text: string;
      named: string;
      how: How;
      sure: number;
    }>(
      `SELECT a.id, i.id incident, step_id step, a.url, a.outlet, a.title, a.published, i.summary, i.method, a.text,
       how, why, sure,
       (SELECT json_group_array(name) FROM incident_groups g WHERE g.incident_id = i.id) named
       FROM act_members m JOIN incidents i ON i.id = m.incident_id JOIN articles a ON a.id = i.article_id
       WHERE act_id = ? ORDER BY a.published, a.id`,
      act.id,
    ).map(({ text, named, sure, ...source }) => ({
      ...source,
      sure: !!sure,
      quotes: [
        ...new Set(
          (JSON.parse(named) as string[])
            .filter((name) => shown.has(groupKey(name)))
            .flatMap((name) => namingSentence(text, name) ?? []),
        ),
      ],
    }));
    const steps = all(
      `SELECT id, outcome, date, dated, summary, stories FROM act_steps
       WHERE act_id = ? ORDER BY date, id`,
      act.id,
    );
    const separated = all<ActRow>(
      "SELECT * FROM acts WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id",
      JSON.stringify(actsApart(db, act.id)),
    );
    return c.json({
      act: withGroups(db, [act])[0],
      detail: actDetail(db, act.id),
      steps,
      sources,
      separated: withGroups(db, separated),
    });
  });

  api.get("/acts/:id{[0-9]+}/similar", (c) => {
    const act = actOf(Number(c.req.param("id")));
    if (!act) return c.json({ error: "not_found" }, 404);
    const similar = similarActs(db, act.id);
    const acts = withGroups(
      db,
      similar.map((s) => s.act),
    );
    return c.json({
      similar: similar.map(({ shared }, at) => ({ act: acts[at], shared })),
    });
  });

  // The answer names the act that the stories, or both acts, are in now.
  api.post("/acts/:id{[0-9]+}/take-out", requireRole("analyst"), async (c) => {
    const act = actOf(Number(c.req.param("id")));
    if (!act) return c.json({ error: "not_found" }, 404);
    const body = z
      .object({ incidents: z.array(z.number().int()).min(1) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const opened = takeOut(db, act.id, body.data.incidents);
    if (!opened) return c.json({ error: "not_in_act" }, 422);
    describeActs(db);
    return c.json({ ok: true, act: opened });
  });

  api.post("/acts/:id{[0-9]+}/join", requireRole("analyst"), async (c) => {
    const act = actOf(Number(c.req.param("id")));
    const body = z
      .object({ act: z.number().int() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_body" }, 400);
    const other = actOf(body.data.act);
    if (!act || !other) return c.json({ error: "not_found" }, 404);
    if (act.id === other.id) return c.json({ error: "same_act" }, 422);
    const kept = putTogether(db, act.id, other.id);
    describeActs(db);
    return c.json({ ok: true, act: kept });
  });

  api.get("/groups", (c) => c.json({ groups: groupCounts(db, {}) }));

  api.get("/companies", (c) => c.json(attackedCompanies(db, c.req.query())));

  api.get("/follow-up", (c) => c.json(followUp(db, c.req.query())));

  api.get("/companies/districts", (c) => c.json(attackedDistricts(db)));

  api.get("/groups/trends", (c) => {
    const trends = groupTrends(db, c.req.query());
    return trends ? c.json(trends) : c.json({ error: "invalid_period" }, 400);
  });

  api.get("/groups/:id{[0-9]+}", (c) => {
    const id = Number(c.req.param("id"));
    const group = all<{ id: number; name: string; hidden: number }>(
      "SELECT id, name, hidden FROM groups WHERE id = coalesce((SELECT joined_to FROM groups WHERE id = ?1), ?1)",
      id,
    )[0];
    if (!group) return c.json({ error: "not_found" }, 404);
    return c.json({
      group,
      spellings: all<{ id: number; name: string }>(
        "SELECT id, name FROM groups WHERE joined_to = ? ORDER BY name",
        group.id,
      ),
      similar: similarGroups(db, group.id),
      members: membersOf(db, group.id),
      heads: headsOf(db, group.id),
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
      db.query("UPDATE groups SET joined_to = NULL WHERE id = ?").run(id);
      linkGroups(db);
      return c.json({ ok: true, id });
    }
    const to = all<{ id: number }>(
      "SELECT coalesce(joined_to, id) id FROM groups WHERE id = ?",
      body.data.joined_to,
    )[0]?.id;
    if (!to || to === id) return c.json({ error: "same_group" }, 422);
    db.query(
      "UPDATE groups SET joined_to = ?1 WHERE id = ?2 OR joined_to = ?2",
    ).run(to, id);
    linkGroups(db);
    return c.json({ ok: true, id: to });
  });

  api.get("/stories", (c) => {
    const q = c.req.query();
    const match = matchQuery(q.q ?? "");
    if (!match) return c.json({ total: 0, stories: [] });
    const dates = ["status = 'stored'"];
    const args: SQLQueryBindings[] = [match];
    const from = firstDay(q);
    if (from) {
      dates.push("published >= ?");
      args.push(from);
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
      `SELECT DISTINCT acts.* FROM acts JOIN act_members ON act_id = acts.id
       JOIN incidents i ON i.id = incident_id WHERE i.article_id = ?`,
      id,
    );
    const page = pages.kept([id]).get(id)?.fetched_at ?? null;
    return c.json({ story: { ...story, page }, acts: withGroups(db, acts) });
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
