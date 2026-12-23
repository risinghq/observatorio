import { expect, test } from "vitest";

import { spread } from "../src/map/spread.ts";

test("dots of one city part, and a dot alone stays on its district", () => {
  // Trujillo's districts at the scale of La Libertad, two on the same point.
  const city = [
    { x: 801, y: 552 },
    { x: 811, y: 566 },
    { x: 811, y: 566 },
    { x: 820, y: 549 },
    { x: 816, y: 546 },
    { x: 805, y: 574 },
  ];
  const points = [...city, { x: 1016, y: 546 }];
  const moves = spread(points);
  const at = points.map((p, i) => [p.x + moves[i]![0], p.y + moves[i]![1]]);
  for (const [i, a] of at.entries())
    for (const b of at.slice(i + 1))
      expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeGreaterThan(22);
  expect(moves.at(-1)).toEqual([0, 0]);
});
