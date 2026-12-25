// Which kinds of people may show their detailed body. One kind's pictures take 8 to 38 MB on the
// graphics chip; without a ceiling every kind that ever came close stays there (32 kinds, 1 GB).

/** So many kinds at a time … */
export const MOST_KINDS = 9;
/** … but somebody this close (metres) is always shown in detail. */
export const ALWAYS_NEAR = 5;
/** A kind not seen close for so long goes (ms) … */
export const IDLE = 45_000;
/** … and after this long already when another kind needs the place. */
export const SPARE = 4_000;

export class NearKinds {
  /** File → when it was last shown in detail. */
  private seen = new Map<string, number>();
  private here = new Set<string>();

  get size(): number {
    return this.seen.size;
  }

  ask(file: string, now: number, distance: number): boolean {
    if (!this.seen.has(file) && this.seen.size >= MOST_KINDS && distance > ALWAYS_NEAR) return false;
    this.seen.set(file, now);
    return true;
  }

  arrived(file: string): void {
    this.here.add(file);
  }

  /** The files to let go now, the one not seen for longest first. Files still loading stay. */
  leave(now: number): string[] {
    const oldest = [...this.seen].filter(([f, t]) => this.here.has(f) && now - t > SPARE).sort((a, b) => a[1] - b[1]);
    const out = oldest.filter(([, t], i) => now - t > IDLE || this.seen.size - i >= MOST_KINDS).map(([f]) => f);
    for (const f of out) this.seen.delete(f), this.here.delete(f);
    return out;
  }
}
