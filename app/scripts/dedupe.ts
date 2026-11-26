// Merges the nodes that name one real-world entity. A blocking pass
// (scripts/harvest/dedupe.ts) proposes groups of candidates, a judge model
// decides which of them are the same entity, and the harvest API merges each
// verdict into one node or records the pair as distinct so it is not
// proposed again.
//
//   bun scripts/dedupe.ts [--dry-run] [--limit N] [--concurrency 4] [--model M]
//
// HARVEST_TOKEN, or the file harvest.token in ~/.config/observatorio, holds
// the key. OBSERVATORIO_URL defaults to https://observatorio.rising.sh.

import { parseArgs } from "node:util";

import { parseCatalogSet, readCatalogFiles } from "../src/catalogs.ts";
import {
  HALTED_EXIT,
  harvestApi,
  MAX_FAILURE_STREAK,
  pool,
  readSecret,
  type HarvestApi,
} from "./harvest/client.ts";
import {
  candidateGroups,
  typesCompatible,
  type DedupeNode,
  type ParentOf,
} from "./harvest/dedupe.ts";
import { devinJson, type Usage } from "./harvest/taggers.ts";

const JUDGE_SYSTEM = `Eres un analista que depura una red de entidades extraídas de noticias peruanas. Recibes una lista de nodos, cada uno con id, tipo, nombre y alias. Agrupa los nodos que nombran exactamente la misma entidad del mundo real: la misma organización, el mismo lugar o el mismo hecho (el mismo incidente, en la misma fecha y lugar). No agrupes entidades relacionadas pero distintas: una dependencia y su institución madre, una ciudad y su región, dos ataques distintos del mismo grupo, o hechos de fechas distintas. Si dudas, deja el nodo solo. Devuelve solo los grupos de dos o más ids; cada id aparece a lo sumo en un grupo.`;

const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    groups: {
      type: "array",
      items: { type: "array", items: { type: "integer" } },
    },
  },
  required: ["groups"],
  additionalProperties: false,
} as const;

export type DedupeApiNode = DedupeNode & { edges: number };

export type Judge = (nodes: DedupeApiNode[]) => Promise<number[][]>;

export type DedupeOptions = {
  parentOf: ParentOf;
  dryRun: boolean;
  limit?: number;
  concurrency: number;
  log?: (line: string) => void;
};

export type DedupeSummary = {
  groups: number;
  judged: number;
  merged: number;
  distinct: number;
  failed: number;
  halted: boolean;
};

/** A judge that runs one Devin SWE call per group, like devinTagger. */
export async function sweJudge(
  bin: string,
  model: string,
  home: string | undefined,
): Promise<{ judge: Judge; usage: Usage; close: () => Promise<void> }> {
  const devin = await devinJson(bin, model, home);
  const judge = async (nodes: DedupeApiNode[]): Promise<number[][]> => {
    const input = nodes
      .map((n) =>
        JSON.stringify({
          id: n.id,
          tipo: n.type,
          nombre: n.name,
          alias: n.aliases,
        }),
      )
      .join("\n");
    const out = JSON.parse(
      await devin.ask(JUDGE_SYSTEM, JUDGE_SCHEMA, "NODOS", input),
    ) as { groups?: unknown };
    if (!Array.isArray(out?.groups)) {
      throw new Error(`judge gave no groups: ${JSON.stringify(out)}`);
    }
    return out.groups.filter(
      (g): g is number[] =>
        Array.isArray(g) && g.every((id) => Number.isInteger(id)),
    );
  };
  return { judge, usage: devin.usage, close: devin.close };
}

/** Keeps the clusters that name ids of the group, disjoint and type-compatible. */
function validClusters(
  verdict: number[][],
  group: DedupeApiNode[],
  parentOf: ParentOf,
): number[][] {
  const inGroup = new Set(group.map((n) => n.id));
  const typeOf = new Map(group.map((n) => [n.id, n.type]));
  const taken = new Set<number>();
  const kept: number[][] = [];
  for (const cluster of verdict) {
    const ids = [...new Set(cluster)];
    if (ids.length < 2) continue;
    if (ids.some((id) => !inGroup.has(id) || taken.has(id))) continue;
    const types = ids.map((id) => typeOf.get(id)!);
    const compatible = types.every((t, i) =>
      types.slice(i + 1).every((u) => typesCompatible(t, u, parentOf)),
    );
    if (!compatible) continue;
    for (const id of ids) taken.add(id);
    kept.push(ids);
  }
  return kept;
}

/** The node that keeps its id: a specific type over plain "event", then the most linked, then the lowest id. */
function survivorOf(cluster: number[], nodes: DedupeApiNode[]): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return [...cluster].sort((a, b) => {
    const [x, y] = [byId.get(a)!, byId.get(b)!];
    const specific = Number(x.type === "event") - Number(y.type === "event");
    return specific || y.edges - x.edges || x.id - y.id;
  })[0]!;
}

/**
 * The pairs of the group the judge left apart, each merged id replaced by its
 * survivor: the merge deletes it, and the survivor now carries its name.
 */
function distinctPairs(
  ids: number[],
  verdict: number[][],
  members: DedupeApiNode[],
): [number, number][] {
  const into = new Map<number, number>();
  for (const cluster of verdict) {
    const survivor = survivorOf(cluster, members);
    for (const id of cluster) into.set(id, survivor);
  }
  const kept = new Set(ids.map((id) => into.get(id) ?? id));
  const sorted = [...kept].sort((a, b) => a - b);
  const pairs: [number, number][] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      pairs.push([sorted[i]!, sorted[j]!]);
    }
  }
  return pairs;
}

async function allNodes(api: HarvestApi): Promise<DedupeApiNode[]> {
  const nodes: DedupeApiNode[] = [];
  let after = 0;
  for (;;) {
    const page = await api<{ nodes: DedupeApiNode[]; next: number | null }>(
      `/nodes?after=${after}&limit=1000`,
    );
    nodes.push(...page.nodes);
    if (page.next === null || page.nodes.length === 0) return nodes;
    after = page.next;
  }
}

export async function runDedupe(
  api: HarvestApi,
  judge: Judge,
  opts: DedupeOptions,
): Promise<DedupeSummary> {
  const log = opts.log ?? (() => {});
  const [nodes, distinctRows] = await Promise.all([
    allNodes(api),
    api<{ pairs: [number, number][] }>("/distinct"),
  ]);
  const distinct = new Set(distinctRows.pairs.map(([a, b]) => `${a}:${b}`));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let groups = candidateGroups(nodes, distinct, opts.parentOf);
  if (opts.limit !== undefined) groups = groups.slice(0, opts.limit);

  const summary: DedupeSummary = {
    groups: groups.length,
    judged: 0,
    merged: 0,
    distinct: 0,
    failed: 0,
    halted: false,
  };
  let streak = 0;

  await pool(
    groups,
    opts.concurrency,
    async (ids) => {
      const members = ids.map((id) => byId.get(id)!);
      try {
        const verdict = validClusters(
          await judge(members),
          members,
          opts.parentOf,
        );
        summary.judged += verdict.length;
        const pairs = distinctPairs(ids, verdict, members);
        if (opts.dryRun) {
          log(
            `group ${ids.join(",")}: ` +
              (verdict.length
                ? verdict
                    .map(
                      (c) =>
                        `merge into ${survivorOf(c, members)}: [${c.join(",")}]`,
                    )
                    .join("; ")
                : "no merges") +
              (pairs.length ? `; ${pairs.length} distinct pairs` : ""),
          );
        } else {
          for (const cluster of verdict) {
            const survivor = survivorOf(cluster, members);
            const merged = cluster.filter((id) => id !== survivor);
            const r = await api<{ merged: number }>("/merge", {
              survivor,
              merged,
            });
            summary.merged += r.merged;
            log(`merged [${merged.join(",")}] into ${survivor}`);
          }
          for (let i = 0; i < pairs.length; i += 200) {
            await api("/distinct", { pairs: pairs.slice(i, i + 200) });
            summary.distinct += Math.min(200, pairs.length - i);
          }
        }
        streak = 0;
      } catch (err) {
        summary.failed++;
        streak++;
        console.error(`group ${ids.join(",")}: ${err}`);
      }
    },
    () => streak >= MAX_FAILURE_STREAK,
  );

  summary.halted = streak >= MAX_FAILURE_STREAK;
  return summary;
}

async function main(): Promise<void> {
  const { values: args } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      limit: { type: "string" },
      concurrency: { type: "string", default: "4" },
      model: { type: "string" },
    },
  });
  const token = await readSecret("HARVEST_TOKEN", "harvest.token");
  if (!token) throw new Error("no HARVEST_TOKEN");
  const api = harvestApi(token);

  const dir = new URL("../../catalogs/", import.meta.url).pathname;
  const { types } = parseCatalogSet(await readCatalogFiles(dir));
  const parent = new Map(types.map((t) => [t.code, t.parent ?? undefined]));
  const parentOf: ParentOf = (type) => parent.get(type);

  const { judge, usage, close } = await sweJudge(
    process.env.DEVIN_BIN ?? "devin",
    args.model ?? "swe-2-1-medium",
    process.env.OBSERVATORIO_DEVIN_HOME,
  );
  let summary: DedupeSummary;
  try {
    summary = await runDedupe(api, judge, {
      parentOf,
      dryRun: args["dry-run"],
      limit: args.limit === undefined ? undefined : Number(args.limit),
      concurrency: Number(args.concurrency),
      log: console.log,
    });
  } finally {
    await close();
  }
  console.log(
    `groups ${summary.groups}, clusters ${summary.judged}, merged ${summary.merged} nodes, ` +
      `distinct ${summary.distinct} pairs, failed ${summary.failed}`,
  );
  console.log(
    `tokens: ${usage.calls} calls, ${usage.input} in (${usage.cachedInput} cached), ${usage.output} out`,
  );
  if (summary.halted) {
    console.error(`stopped after ${MAX_FAILURE_STREAK} failures in a row`);
    process.exit(HALTED_EXIT);
  }
}

if (import.meta.main) await main();
