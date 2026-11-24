export type EdgeEnds = { source: number; target: number };

export function adjacency(
  edges: readonly EdgeEnds[],
): Map<number, Set<number>> {
  const map = new Map<number, Set<number>>();
  for (const e of edges) {
    if (!map.has(e.source)) map.set(e.source, new Set());
    if (!map.has(e.target)) map.set(e.target, new Set());
    map.get(e.source)!.add(e.target);
    map.get(e.target)!.add(e.source);
  }
  return map;
}

export function neighbourhood(
  adj: Map<number, Set<number>>,
  focus: number,
): Set<number> {
  const out = new Set<number>([focus]);
  for (const n of adj.get(focus) ?? []) out.add(n);
  return out;
}

export function focusPartition(
  nodeIds: readonly number[],
  edges: readonly EdgeEnds[],
  focus: number | null,
): { bright: Set<number>; dim: Set<number>; brightEdges: Set<number> } {
  if (focus === null) {
    return {
      bright: new Set(nodeIds),
      dim: new Set(),
      brightEdges: new Set(edges.map((_, i) => i)),
    };
  }
  const bright = neighbourhood(adjacency(edges), focus);
  const dim = new Set(nodeIds.filter((id) => !bright.has(id)));
  const brightEdges = new Set<number>();
  edges.forEach((e, i) => {
    if (e.source === focus || e.target === focus) brightEdges.add(i);
  });
  return { bright, dim, brightEdges };
}
