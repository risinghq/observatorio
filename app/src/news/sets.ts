/**
 * Joins numbers two at a time. A set is known by its lowest number. Two numbers
 * given as apart never share one, whatever else is joined.
 */
export class Sets {
  private readonly parent = new Map<number, number>();
  /** The sets that a set may not join, all by their lowest number. */
  private readonly foes = new Map<number, Set<number>>();

  constructor(apart: [number, number][] = []) {
    for (const [a, b] of apart) {
      this.foesOf(a).add(b);
      this.foesOf(b).add(a);
    }
  }

  root(id: number): number {
    const up = this.parent.get(id);
    if (up === undefined) return id;
    const root = this.root(up);
    this.parent.set(id, root);
    return root;
  }

  join(a: number, b: number) {
    const [x, y] = [this.root(a), this.root(b)];
    if (x === y || this.foes.get(x)?.has(y)) return;
    const [kept, gone] = [Math.min(x, y), Math.max(x, y)];
    this.parent.set(gone, kept);
    for (const foe of this.foes.get(gone) ?? []) {
      this.foesOf(foe).delete(gone);
      this.foesOf(foe).add(kept);
      this.foesOf(kept).add(foe);
    }
    this.foes.delete(gone);
  }

  private foesOf(id: number): Set<number> {
    const foes = this.foes.get(id) ?? new Set();
    this.foes.set(id, foes);
    return foes;
  }
}
