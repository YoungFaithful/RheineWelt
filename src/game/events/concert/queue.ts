// People on their way to a gate: they walk along a line one behind the other, and wait before the door, which lets one in
// every few seconds. So a queue comes into being by itself. Pure: metres along the line and seconds.

export type Point = { x: number; z: number };
/** Seconds between two who go in, and metres between two who stand. */
export const GATE = { every: 5, gap: 0.95 } as const;

export class Queue {
  readonly length: number;
  /** Metres from the beginning of the line; the first is the one nearest to the gate. Below 0 = not there yet. */
  readonly at: number[];
  readonly speed: number[];
  /** The number of the person at each place: whoever has gone in comes again from the beginning. */
  readonly who: number[];
  private legs: { from: Point; to: Point; long: number; start: number }[] = [];
  private closed = 0;

  constructor(line: readonly Point[], n: number, private pace: (who: number) => number) {
    let start = 0;
    for (let i = 0; i + 1 < line.length; i++) {
      const [from, to] = [line[i]!, line[i + 1]!];
      const long = Math.hypot(to.x - from.x, to.z - from.z);
      this.legs.push({ from, to, long, start });
      start += long;
    }
    this.length = start;
    // half of them stand already, the others are on the way
    const standing = Math.ceil(n / 2);
    const way = this.length - standing * GATE.gap;
    this.at = Array.from({ length: n }, (_, i) => (i < standing ? this.length - (i + 1) * GATE.gap : way - ((i - standing + 0.6) / (n - standing)) * way));
    this.speed = this.at.map(() => 0);
    this.who = this.at.map((_, i) => i);
  }

  step(dt: number): void {
    this.closed -= dt;
    for (let i = 0; i < this.at.length; i++) {
      const end = i ? this.at[i - 1]! - GATE.gap : this.closed > 0 ? this.length - GATE.gap : this.length;
      const go = Math.max(0, Math.min(this.pace(this.who[i]!), (end - this.at[i]!) / Math.max(dt, 1e-3)));
      // nobody starts or stops from one picture to the next
      this.speed[i]! += Math.max(-4 * dt, Math.min(1.6 * dt, go - this.speed[i]!));
      const before = this.at[i]!;
      this.at[i] = Math.min(Math.max(before, end), before + this.speed[i]! * dt);
      if (this.at[i] === before) this.speed[i] = 0;
    }
    if (this.at[0]! < this.length - 0.02) return;
    this.closed = GATE.every;
    const who = this.who.shift()!;
    this.at.shift();
    this.speed.shift();
    this.at.push(Math.min(0, (this.at[this.at.length - 1] ?? 0) - 2.5));
    this.speed.push(0);
    this.who.push(who);
  }

  place(i: number): Point & { dx: number; dz: number } {
    const s = Math.max(0, this.at[i]!);
    const leg = this.legs.filter((l) => l.start <= s).pop() ?? this.legs[0]!;
    const [dx, dz] = [(leg.to.x - leg.from.x) / leg.long, (leg.to.z - leg.from.z) / leg.long];
    return { x: leg.from.x + dx * (s - leg.start), z: leg.from.z + dz * (s - leg.start), dx, dz };
  }
}
