/** Joins numbers two at a time. A set is known by its lowest number. */
export class Sets {
  private readonly parent = new Map<number, number>();

  root(id: number): number {
    const up = this.parent.get(id);
    if (up === undefined) return id;
    const root = this.root(up);
    this.parent.set(id, root);
    return root;
  }

  join(a: number, b: number) {
    const [x, y] = [this.root(a), this.root(b)];
    if (x !== y) this.parent.set(Math.max(x, y), Math.min(x, y));
  }
}
