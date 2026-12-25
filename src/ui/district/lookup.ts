// Which district and which quarter a point of the world lies in. The outlines come from
// content/districts.json of the region (baked by tools/districts/bake.py). Bounding boxes first, then point in polygon;
// asked a few times a second, never per frame.

/** A closed outline in whole metres: x, z of the first corner, then the steps from corner to corner. */
type Coded = readonly number[];

interface AreaData {
  name: string;
  /** Outlines and holes of all parts, even-odd. */
  rings: readonly Coded[];
}
export interface DistrictData {
  /** The official Stadtteile. `borough` = number of the Stadtbezirk. */
  districts: readonly (AreaData & { borough: number })[];
  /** The towns around the city. */
  towns: readonly AreaData[];
  /** Named parts of districts and towns; `in` = name of the district or town, `real` = the outline is mapped, not derived from a point, `source` = object in OpenStreetMap. The smaller ones come first. */
  quarters: readonly (AreaData & { in: string; real: boolean; source?: string })[];
  /** Parks, woods, lakes: no parts of a district, they lie over them. The smaller ones come first. */
  landscapes?: readonly AreaData[];
  waters: readonly AreaData[];
}

export interface Where {
  kind: 'district' | 'town' | 'water';
  /** The big name: "Benrath", "Hilden", "Rhein". */
  area: string;
  quarter: string | null;
  /** Number of the Stadtbezirk; null outside the city. */
  borough: number | null;
}

interface Shape {
  name: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  rings: Float64Array[];
}

export function shapeOf(a: AreaData): Shape {
  const s: Shape = { name: a.name, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, rings: [] };
  for (const coded of a.rings) {
    const ring = new Float64Array(coded.length);
    let [x, z] = [0, 0];
    for (let i = 0; i < coded.length; i += 2) {
      ring[i] = x += coded[i]!;
      ring[i + 1] = z += coded[i + 1]!;
      s.x0 = Math.min(s.x0, x);
      s.x1 = Math.max(s.x1, x);
      s.z0 = Math.min(s.z0, z);
      s.z1 = Math.max(s.z1, z);
    }
    s.rings.push(ring);
  }
  return s;
}

function inside(s: Shape, x: number, z: number): boolean {
  if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) return false;
  let odd = false;
  for (const r of s.rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [zi, zj] = [r[i + 1]!, r[j + 1]!];
      if (zi > z !== zj > z && x < ((r[j]! - r[i]!) * (z - zi)) / (zj - zi) + r[i]!) odd = !odd;
    }
  }
  return odd;
}

export class Districts {
  private waters: Shape[];
  private landscapes: Shape[];
  private areas: { shape: Shape; kind: 'district' | 'town'; borough: number | null; quarters: Shape[] }[];

  constructor(data: DistrictData) {
    this.waters = data.waters.map(shapeOf);
    this.landscapes = (data.landscapes ?? []).map(shapeOf);
    const quarters = (name: string): Shape[] => data.quarters.filter((q) => q.in === name).map(shapeOf);
    this.areas = [
      ...data.districts.map((d) => ({ shape: shapeOf(d), kind: 'district' as const, borough: d.borough, quarters: quarters(d.name) })),
      ...data.towns.map((t) => ({ shape: shapeOf(t), kind: 'town' as const, borough: null, quarters: quarters(t.name) })),
    ];
  }

  /** null = beyond everything the data knows. */
  at(x: number, z: number): Where | null {
    const water = this.waters.find((w) => inside(w, x, z));
    if (water) return { kind: 'water', area: water.name, quarter: null, borough: null };
    const a = this.areas.find((d) => inside(d.shape, x, z));
    if (!a) return null;
    return { kind: a.kind, area: a.shape.name, quarter: a.quarters.find((q) => inside(q, x, z))?.name ?? null, borough: a.borough };
  }

  /** The park, wood or lake at this point. */
  landscape(x: number, z: number): string | null {
    return this.landscapes.find((s) => inside(s, x, z))?.name ?? null;
  }
}

export const sameWhere = (a: Where | null, b: Where | null): boolean => a?.area === b?.area && a?.quarter === b?.quarter;

/** Metres and seconds in a new area until it counts. */
const FAR_IN = 25;
const LONG_IN = 1.5;

/** Something that is true at a place, taken over only when it has held for a while. */
class Settled<T> {
  private next: { value: T; x: number; z: number; since: number } | null = null;

  constructor(
    public now: T,
    private readonly same: (a: T, b: T) => boolean,
  ) {}

  /** True when it has become another one. */
  update(value: T, x: number, z: number, time: number): boolean {
    if (this.same(value, this.now)) {
      this.next = null;
      return false;
    }
    if (!this.next || !this.same(value, this.next.value)) this.next = { value, x, z, since: time };
    const n = this.next;
    if (Math.hypot(x - n.x, z - n.z) < FAR_IN && time - n.since < LONG_IN) return false;
    this.now = value;
    this.next = null;
    return true;
  }
}

/** Follows a moving point; a drive along a boundary does not make the name flicker. */
export class Follower {
  private where = new Settled<Where | null>(null, sameWhere);
  private land = new Settled<string | null>(null, (a, b) => a === b);

  constructor(private readonly districts: Districts) {}

  get now(): Where | null {
    return this.where.now;
  }
  get landscape(): string | null {
    return this.land.now;
  }

  /** `time` in seconds, growing. True when the district or quarter has become another one. */
  update(x: number, z: number, time: number): boolean {
    this.land.update(this.districts.landscape(x, z), x, z, time);
    return this.where.update(this.districts.at(x, z), x, z, time);
  }
}
