import { expect, test } from "bun:test";

import { loadCatalogDir } from "../src/catalogs.ts";
import { edges, nodes } from "../src/db/schema.ts";
import { filteredGraph } from "../src/graph.ts";
import { d1Db } from "./helpers.ts";

const domain = "crimen-organizado";

test("a graph of more nodes than D1 binds parameters for loads, with its hops", async () => {
  const db = await d1Db();
  await loadCatalogDir(db, "../catalogs");
  const ids: number[] = [];
  // 25 rows of four columns stay under D1's 100 parameters per statement.
  for (let i = 0; i < 160; i += 25) {
    const rows = await db
      .insert(nodes)
      .values(
        Array.from({ length: Math.min(25, 160 - i) }, (_, j) => ({
          name: `Lugar ${i + j}`,
          domain,
          type: "place",
          departamento: i + j === 0 ? "Callao" : "Lima",
        })),
      )
      .returning({ id: nodes.id });
    ids.push(...rows.map((r) => r.id));
  }
  // A chain: each place is linked to the next, so hops widen Callao's view.
  for (let i = 0; i < ids.length - 1; i += 20) {
    await db.insert(edges).values(
      ids.slice(i, i + 20).flatMap((sourceId, j) => {
        const targetId = ids[i + j + 1];
        return targetId === undefined
          ? []
          : [{ sourceId, targetId, typeDomain: domain, type: "OPERATES_IN" }];
      }),
    );
  }

  const all = await filteredGraph(db, { domain, hops: 0 });
  if ("error" in all) throw new Error(all.error);
  expect(all.nodes).toHaveLength(160);
  expect(all.edges).toHaveLength(159);

  const near = await filteredGraph(db, { departamento: "Callao", hops: 2 });
  if ("error" in near) throw new Error(near.error);
  expect(near.nodes.map((n) => n.name).sort()).toEqual([
    "Lugar 0",
    "Lugar 1",
    "Lugar 2",
  ]);
  expect(near.edges).toHaveLength(2);
});
