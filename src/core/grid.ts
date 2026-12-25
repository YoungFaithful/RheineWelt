// Finds what lies near a point without looking at everything: a grid of square cells.

export class Grid<T> {
  private items: T[] = [];
  private cells = new Map<number, number[]>();

  /** `cell`: metres, about as large as the distances asked for. */
  constructor(private cell: number) {}

  /** A thing within this rectangle; without x1, z1 a point. */
  add(item: T, x0: number, z0: number, x1 = x0, z1 = z0): void {
    const n = this.items.push(item) - 1;
    this.each(x0, z0, x1, z1, (key) => {
      const list = this.cells.get(key);
      if (list) list.push(n);
      else this.cells.set(key, [n]);
    });
  }

  /** Everything that may lie within `r` metres of the point, some of it farther, in the order in which it was added. */
  around(x: number, z: number, r: number): T[] {
    const found = new Set<number>();
    this.each(x - r, z - r, x + r, z + r, (key) => {
      for (const n of this.cells.get(key) ?? []) found.add(n);
    });
    return [...found].sort((a, b) => a - b).map((n) => this.items[n]!);
  }

  private each(x0: number, z0: number, x1: number, z1: number, f: (key: number) => void): void {
    const { cell } = this;
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++) for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) f(i * 1000003 + j);
  }
}
