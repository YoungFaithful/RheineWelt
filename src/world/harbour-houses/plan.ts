// Where the houses of the media harbour that are built by hand stand, and their walls. Pure.
import data from '../../../regions/de-0211-duesseldorf/content/harbour-houses/houses.json' with { type: 'json' };

export type XZ = readonly [number, number];
interface Box { foot: number; roof: number; instead: number[][] }

export const WAREHOUSE = data.warehouse as unknown as Box & { ring: XZ[]; first: number; bays: number };
export const MOSAIC = data.mosaic as unknown as Box & { ring: XZ[]; cap: number; storeys: number; balconies: { wall: number; from: number; to: number; rows: number } };
export const ROUND = data.round as unknown as Box & { nose: [XZ, XZ]; half: number; eaves: number; storeys: number; core: { ring: XZ[]; roof: number } };
export const TWINS = data.twins as unknown as Box & { rings: XZ[][]; storeys: number };

export const middle = (ring: readonly XZ[]): XZ => [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];

/** One straight wall: `at(t, out)` = the point `t` metres along it and `out` metres before it. */
export class Wall {
  readonly long: number;
  private readonly u: XZ;
  private readonly n: XZ;
  constructor(readonly a: XZ, b: XZ, inner: XZ) {
    this.long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.u = [(b[0] - a[0]) / this.long, (b[1] - a[1]) / this.long];
    const side = Math.sign(this.u[1] * (a[0] - inner[0]) - this.u[0] * (a[1] - inner[1])) || 1;
    this.n = [this.u[1] * side, -this.u[0] * side];
  }
  at(t: number, out = 0): XZ {
    return [this.a[0] + this.u[0] * t + this.n[0] * out, this.a[1] + this.u[1] * t + this.n[1] * out];
  }
}
/** The walls of an outline that is convex enough to have its middle inside. */
export const walls = (ring: readonly XZ[]): Wall[] => ring.map((a, i) => new Wall(a, ring[(i + 1) % ring.length]!, middle(ring)));

/** Outline of the round tower: a band of glass with half a circle at both ends, going round; `o` = metres from its long middle line. */
export function roundOutline(step: number): { at: XZ; o: number }[] {
  const [[ax, az], [bx, bz]] = ROUND.nose;
  const long = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / long, (bz - az) / long];
  const r = ROUND.half;
  const out: { at: XZ; o: number }[] = [];
  const point = (s: number, o: number): void => void out.push({ at: [ax + ux * s - uz * o, az + uz * s + ux * o], o });
  const [n, m] = [Math.round(long / step), Math.round((Math.PI * r) / step)];
  for (let i = 0; i < n; i++) point((long * i) / n, r);
  for (let i = 0; i < m; i++) point(long + r * Math.sin((Math.PI * i) / m), r * Math.cos((Math.PI * i) / m));
  for (let i = 0; i < n; i++) point(long - (long * i) / n, -r);
  for (let i = 0; i < m; i++) point(-r * Math.sin((Math.PI * i) / m), -r * Math.cos((Math.PI * i) / m));
  return out;
}
/** Height of the barrel roof over the round tower, `o` metres from its middle line. */
export const barrel = (o: number): number => ROUND.eaves + (ROUND.roof - ROUND.eaves) * Math.sqrt(Math.max(0, 1 - (o / ROUND.half) ** 2));

/** What of the baked houses is not drawn. */
export const instead = (): number[][] => [WAREHOUSE, MOSAIC, ROUND, TWINS].flatMap((h) => h.instead);
/** The same draw of lots for the same place, every time. */
export function lot(...k: number[]): number {
  let h = 2166136261;
  for (const v of k) h = Math.imul(h ^ (v + 0x9e37), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
}
