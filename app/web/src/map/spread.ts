type Point = { x: number; y: number };

/** Two numbered dots side by side, with a gap between them. */
const APART = 25;
const ROUNDS = 60;

/** How far to move each dot, in pixels, so that none covers another. */
export function spread(points: Point[]): [number, number][] {
  const at = points.map(({ x, y }) => ({ x, y }));
  for (let round = 0; round < ROUNDS; round++) {
    let crowded = false;
    at.forEach((a, i) => {
      for (const b of at.slice(i + 1)) {
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const far = Math.hypot(dx, dy);
        if (far >= APART - 0.5) continue;
        crowded = true;
        const push = (APART - far) / 2;
        // Dots on the same point part along a line of their own.
        const [ux, uy] = far
          ? [dx / far, dy / far]
          : [Math.cos(i + 1), Math.sin(i + 1)];
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    });
    if (!crowded) break;
  }
  return at.map((p, i) => [p.x - points[i]!.x, p.y - points[i]!.y]);
}
