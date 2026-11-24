import { describe, expect, test } from "bun:test";

import {
  adjacency,
  focusPartition,
  neighbourhood,
} from "../web/src/graph-focus.ts";

const edges = [
  { source: 1, target: 2 },
  { source: 2, target: 3 },
  { source: 4, target: 5 },
];
const nodeIds = [1, 2, 3, 4, 5];

describe("click-to-focus partition", () => {
  test("clicking a node keeps its neighbourhood bright and dims the rest", () => {
    const { bright, dim, brightEdges } = focusPartition(nodeIds, edges, 1);
    expect(bright).toEqual(new Set([1, 2]));
    expect(dim).toEqual(new Set([3, 4, 5]));
    expect(brightEdges).toEqual(new Set([0]));
  });

  test("neighbours of a mid node include both sides", () => {
    const adj = adjacency(edges);
    expect(neighbourhood(adj, 2)).toEqual(new Set([1, 2, 3]));
    expect(neighbourhood(adj, 4)).toEqual(new Set([4, 5]));
  });

  test("no focus keeps everything bright", () => {
    const { bright, dim, brightEdges } = focusPartition(nodeIds, edges, null);
    expect(bright).toEqual(new Set(nodeIds));
    expect(dim.size).toBe(0);
    expect(brightEdges.size).toBe(3);
  });
});
