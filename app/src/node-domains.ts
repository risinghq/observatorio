import { Column, getTableName, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

// A node has no domain column. It is in a domain when an edge of that domain
// touches it or a mention made for that domain links to it. A mention without
// its own domain takes its document's.

type NodeRef = SQLiteColumn | SQL | number;

// Drizzle renders a column in a single-table select list as a bare "id".
// Inside these subqueries a bare "id" binds to the edge's or mention's own id,
// so a column is always written with its table.
export function qualified(node: NodeRef): SQL | number {
  if (!(node instanceof Column)) return node;
  return sql`${sql.identifier(getTableName(node.table))}.${sql.identifier(node.name)}`;
}

const MENTION_DOMAIN = sql`coalesce(dm.domain,
  (select dd.domain from documents dd where dd.id = dm.document_id))`;

/** True when the node is in the domain. */
export function inDomain(ref: NodeRef, domain: string): SQL {
  const node = qualified(ref);
  return sql`(exists (select 1 from edges de
      where de.type_domain = ${domain}
        and (de.source_id = ${node} or de.target_id = ${node}))
    or exists (select 1 from mentions dm
      where dm.node_id = ${node} and ${MENTION_DOMAIN} = ${domain}))`;
}

/** The node's domains, comma-joined, or null for a node in none. */
export function domainList(ref: NodeRef): SQL<string | null> {
  const node = qualified(ref);
  return sql<string | null>`(select group_concat(d) from (
      select de.type_domain as d from edges de where de.source_id = ${node}
      union select de.type_domain from edges de where de.target_id = ${node}
      union select ${MENTION_DOMAIN} from mentions dm
        where dm.node_id = ${node}))`;
}

export function splitDomains(list: string | null): string[] {
  return list ? list.split(",").sort() : [];
}
