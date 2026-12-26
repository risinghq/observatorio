import type { Database, SQLQueryBindings } from "bun:sqlite";

import { VIOLENT_CRIMES } from "./act-reader.ts";
import type { Arms } from "./arms.ts";
import { ATTACK_FILTERS } from "./attack-patterns.ts";
import { companyKey } from "./companies.ts";
import type { People } from "./incidents.ts";
import { ORGANISED } from "./organised.ts";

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
  arms: Arms | null;
  people: People;
  stories: number;
  moved: string | null;
  /** The day of its first story. */
  told: string;
};
/** SQLite keeps the counts as JSON. */
export type ActRow = Omit<Act, "people"> & { people: string | null };
/** Who gives the group its role: a state body, several outlets, or one. */
export type Backing = "oficial" | "varios" | "uno";
export type GroupRef = {
  id: number;
  name: string;
  role: string;
  backing: Backing;
};

/** Every word must appear, and the last one may be half typed. */
export function matchQuery(q: string): string | null {
  const words = q.match(/[\p{L}\p{N}]+/gu);
  if (!words) return null;
  return words
    .map((w, i) => (i === words.length - 1 ? `"${w}"*` : `"${w}"`))
    .join(" ");
}

export type ActQuery = Record<string, string | undefined>;
type Filter = { where: string; args: SQLQueryBindings[] };

/** The acts an address lists: "12,40". */
export const idList = (ids = ""): number[] =>
  ids.split(",").map(Number).filter(Number.isSafeInteger).filter(Boolean);

/**
 * The INEI codes an address lists. Metropolitan Lima and Callao are one city in
 * two departments: "1501,0701".
 */
export const placeCodes = (place = ""): string[] =>
  place.split(",").filter((code) => /^(\d{2}){1,3}$/.test(code));

/** Whether a district is in the place asked for. No place is the whole country. */
export function within(ubigeo: string, place?: string): boolean {
  const codes = placeCodes(place);
  return !codes.length || codes.some((code) => ubigeo.startsWith(code));
}

/** Peru keeps UTC-5 all year. */
const LIMA = 5 * 3_600_000;

/** The day in Peru, some days ago. */
export const dayAgo = (days: number): string =>
  new Date(Date.now() - LIMA - days * 86_400_000).toISOString().slice(0, 10);

/** The first day asked for. `days` counts back from today, so a saved link moves on. */
export const firstDay = ({ days, from }: ActQuery): string | undefined =>
  days && /^\d{1,4}$/.test(days) ? dayAgo(Number(days)) : from;

/**
 * The date a period speaks of: the crime's, or with `moved` the last arrest,
 * seizure or sentence of an older one.
 */
export const periodColumn = (q: ActQuery) =>
  q.moved ? "acts.moved" : "acts.date";

/** How far the press says a case got. `outcome` holds the furthest step. */
export const STATE =
  "CASE WHEN acts.outcome IN ('captura', 'condena') THEN acts.outcome ELSE 'abierto' END";

/** A link to a group that was joined to another shows the other. */
export const THE_GROUP =
  "(SELECT coalesce(joined_to, id) FROM groups WHERE id = ?)";

/** The group and those that carry its name. */
const ITS_FAMILY = `(SELECT ${THE_GROUP} UNION SELECT member_id FROM group_families
  JOIN groups ON groups.id = member_id WHERE NOT hidden AND head_id = ${THE_GROUP})`;

/** The press says the group did the act, or that it is believed to have. */
export const ACCUSED = "role IN ('autor', 'presunto_autor')";

/** What joins the groups `mine` and `other` in one act, a `RelationKind`. */
export const RELATION = `CASE
  WHEN 'mencionado' IN (mine.role, other.role) THEN 'mencion'
  WHEN 'rival' IN (mine.role, other.role) THEN 'rival'
  WHEN mine.role = 'victima' AND other.role = 'victima' THEN 'mencion'
  WHEN 'victima' IN (mine.role, other.role) THEN 'rival'
  ELSE 'junto' END`;

/**
 * Whether the acts outside organised crime stay out. A reader who names a
 * crime, a group, words or the acts themselves gets all that match.
 */
const organisedOnly = (q: ActQuery) =>
  !(q.todo || q.crime || q.group || q.company || q.q || q.hechos);

/** The threat that marks each way of extorting, and the one it goes without. */
const WAYS: Record<string, [threat: string, without: string]> = {
  explosivos: ["explosivo", "disparos"],
  disparos: ["disparos", "explosivo"],
};

/** What is only read, and only counted, for violent crimes. */
const READ_FILTERS = [
  "trade",
  "shift",
  "setting",
  "company",
  ...Object.keys(ATTACK_FILTERS),
];

export function actFilter(q: ActQuery): Filter {
  const conds: string[] = ["1"];
  const args: SQLQueryBindings[] = [];
  const add = (cond: string, ...values: SQLQueryBindings[]) => {
    conds.push(cond);
    args.push(...values);
  };
  if (organisedOnly(q)) add(ORGANISED);
  // An act joined to another since it was chosen is found there.
  if (q.hechos)
    add(
      `acts.id IN (SELECT coalesce(into_id, id) FROM act_ids
       WHERE id IN (SELECT value FROM json_each(?)))`,
      JSON.stringify(idList(q.hechos)),
    );
  if (q.crime) add("acts.crime = ?", q.crime);
  if (q.target) add("acts.target = ?", q.target);
  // An act can be judged another crime after its details were read.
  if (READ_FILTERS.some((name) => q[name]))
    add(`acts.crime IN (${VIOLENT_CRIMES})`);
  if (q.trade)
    add("acts.id IN (SELECT act_id FROM victims WHERE trade = ?)", q.trade);
  if (q.shift)
    add("acts.id IN (SELECT act_id FROM scenes WHERE shift = ?)", q.shift);
  if (q.setting)
    add("acts.id IN (SELECT act_id FROM scenes WHERE setting = ?)", q.setting);
  if (q.company)
    add(
      "acts.id IN (SELECT act_id FROM act_companies WHERE company = ?)",
      companyKey(q.company),
    );
  for (const [name, attacks] of Object.entries(ATTACK_FILTERS)) {
    const value = q[name];
    if (value) add(`acts.id IN (${attacks})`, value);
  }
  const way = WAYS[q.way ?? ""];
  // The ways are compared by half-year, so an act known only by its year is out.
  if (way)
    add(
      `acts.dated <> 3
       AND acts.id IN (SELECT act_id FROM threats WHERE threat = ?)
       AND acts.id NOT IN (SELECT act_id FROM threats WHERE threat = ?)`,
      ...way,
    );
  if (q.state) add(`${STATE} = ?`, q.state);
  const codes = placeCodes(q.place);
  if (codes.length)
    add(
      `(${codes.map(() => "acts.ubigeo GLOB ?").join(" OR ")})`,
      ...codes.map((code) => `${code}*`),
    );
  const from = firstDay(q);
  const when = periodColumn(q);
  if (from) add(`${when} >= ?`, from);
  if (q.to) add(`${when} <= ?`, q.to);
  if (q.told) add("acts.told <= ?", q.told);
  // The crimes of the period itself are in the plain list, and an act known only
  // by its arrest is no crime of any period.
  if (q.moved) add("acts.moved IS NOT NULL");
  else if (from || q.to) add("acts.dated <> 4");
  if (q.moved && from) add("(acts.date < ? OR acts.dated = 4)", from);
  if (q.group === "any") {
    add(
      `EXISTS (SELECT 1 FROM act_groups g JOIN groups ON groups.id = g.group_id
       WHERE g.act_id = acts.id AND NOT hidden)`,
    );
  } else if (q.group) {
    const id = Number(q.group);
    if (q.family)
      add(
        `acts.id IN (SELECT act_id FROM act_groups WHERE group_id IN ${ITS_FAMILY})`,
        id,
        id,
      );
    else
      add(
        `acts.id IN (SELECT act_id FROM act_groups WHERE group_id = ${THE_GROUP})`,
        id,
      );
    if (q.accused)
      add(
        `acts.id IN (SELECT act_id FROM act_groups
         WHERE group_id = ${THE_GROUP} AND ${ACCUSED})`,
        id,
      );
    if (q.backing)
      add(
        `acts.id IN (SELECT act_id FROM act_groups
         WHERE group_id = ${THE_GROUP} AND ${ACCUSED} AND backing = ?)`,
        id,
        q.backing,
      );
    const other = q.with?.match(/^(junto|rival|mencion)-(\d+)$/);
    if (other)
      add(
        `acts.id IN (SELECT mine.act_id FROM act_groups mine JOIN act_groups other
         ON other.act_id = mine.act_id AND other.group_id <> mine.group_id
         WHERE mine.group_id = ${THE_GROUP} AND other.group_id = ${THE_GROUP}
         AND ${RELATION} = ?)`,
        id,
        Number(other[2]),
        other[1]!,
      );
  }
  if (q.arms) add("acts.arms = ?", q.arms);
  const match = q.q && matchQuery(q.q);
  if (match) {
    add(
      `acts.id IN (SELECT act_id FROM act_members JOIN incidents i ON i.id = incident_id
       WHERE i.article_id IN (SELECT rowid FROM articles_fts WHERE articles_fts MATCH ?))`,
      match,
    );
  }
  return { where: conds.join(" AND "), args };
}

/** The acts with their counts read and the groups that show. */
export function withGroups<T extends ActRow>(db: Database, acts: T[]) {
  const groups = Map.groupBy(
    db
      .query<GroupRef & { act: number }, [string]>(
        `SELECT act_id act, groups.id, name, role, backing FROM act_groups JOIN groups ON groups.id = group_id
         WHERE NOT hidden AND act_id IN (SELECT value FROM json_each(?)) ORDER BY name`,
      )
      .all(JSON.stringify(acts.map((a) => a.id))),
    (g) => g.act,
  );
  return acts.map((a) => ({
    ...a,
    people: JSON.parse(a.people ?? "{}") as People,
    groups: (groups.get(a.id) ?? []).map(({ act: _act, ...g }) => g),
  }));
}
