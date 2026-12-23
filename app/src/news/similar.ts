import type { Database } from "bun:sqlite";

import type { ActRow } from "./acts-query.ts";
import { fold } from "./places.ts";

/** What two acts can have in common, beyond the crime, the province and the time. */
export type Shared = "grupo" | "victima" | "explosivos" | "sitio" | "distrito";
export type Similar = { act: ActRow; shared: Shared[] };

const DAYS = 60;
const MOST = 5;
/** Says nothing of the victim that sets the act apart. */
const VAGUE = ["particular", "otro"];
const EXPLOSIVE = /dinamit|explosi|granada|emulsi|detona/;

type Row = ActRow & { authors: string };

/** What of an act another may share. The same value means the same thing. */
function traits(a: ActRow, authors: number[]): [Shared, string][] {
  const found: [Shared, string][] = authors.map((id) => ["grupo", String(id)]);
  if (a.target && !VAGUE.includes(a.target)) found.push(["victima", a.target]);
  if (EXPLOSIVE.test(fold(`${a.weapon ?? ""} ${a.method ?? ""}`)))
    found.push(["explosivos", ""]);
  if (a.spot) found.push(["sitio", fold(a.spot)]);
  if (a.ubigeo?.length === 6) found.push(["distrito", a.ubigeo]);
  return found;
}

/**
 * Acts of the same crime and province, within two months, that share a group, a
 * named place, or two other things: explosives alone link most extortions of a
 * city. What few of the acts have weighs more.
 */
export function similarActs(db: Database, id: number): Similar[] {
  const rows = db
    .query<Row, [number]>(
      `SELECT a.*, (SELECT json_group_array(group_id) FROM act_groups
         JOIN groups ON groups.id = group_id
         WHERE act_id = a.id AND NOT hidden AND role IN ('autor', 'presunto_autor')) authors
       FROM acts me JOIN acts a ON a.crime = me.crime
       AND substr(a.ubigeo, 1, 4) = substr(me.ubigeo, 1, 4)
       AND abs(julianday(substr(a.date, 1, 10)) - julianday(substr(me.date, 1, 10))) <= ${DAYS}
       WHERE me.id = ? AND me.crime <> 'otro' AND length(me.ubigeo) >= 4
       AND me.dated <> 3 AND a.dated <> 3`,
    )
    .all(id);
  const held = rows.map(({ authors, ...act }) => ({
    act,
    traits: traits(act, JSON.parse(authors)),
  }));
  const mine = held.find((h) => h.act.id === id);
  if (!mine) return [];
  const uses = new Map<string, number>();
  for (const h of held)
    for (const t of h.traits)
      uses.set(t.join(" "), (uses.get(t.join(" ")) ?? 0) + 1);
  const wanted = new Set(mine.traits.map((t) => t.join(" ")));
  const day = Date.parse(mine.act.date.slice(0, 10));
  const away = (a: ActRow) => Math.abs(Date.parse(a.date.slice(0, 10)) - day);
  return held
    .filter((h) => h !== mine)
    .map(({ act, traits: theirs }) => {
      const both = theirs.filter((t) => wanted.has(t.join(" ")));
      return {
        act,
        shared: [...new Set(both.map(([kind]) => kind))],
        weight: both.reduce(
          (sum, t) => sum + Math.log(1 + rows.length / uses.get(t.join(" "))!),
          0,
        ),
      };
    })
    .filter(
      ({ shared }) =>
        shared.length > 1 ||
        shared.includes("grupo") ||
        shared.includes("sitio"),
    )
    .sort((a, b) => b.weight - a.weight || away(a.act) - away(b.act))
    .slice(0, MOST)
    .map(({ act, shared }) => ({ act, shared }));
}
