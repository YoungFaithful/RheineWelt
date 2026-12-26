// Other people's parked cars, for whoever wants to get into one: which stand near, and taking one out of
// the world. A taken one is out of the picture and the physics at once, stays away when its tile comes
// back, and is saved. Who takes it, and what that costs, is not decided here.
import * as THREE from 'three';
import type { SaveService } from '../core/save';
import { isKind, kindOf } from '../vehicles/kinds';
import type { VehicleLook } from '../vehicles/street';
import type { Dressing } from '../world/dressing';
import type { CarModel, Placed } from '../world/dressing/catalogue';
import type { Knocks } from './knock';
import { G_ALL, G_BUILDING, G_CAR, G_OBJECT, G_WALL, type Physics, RAPIER, groups } from './physics';

export interface ParkedNear {
  id: string;
  x: number;
  /** Its foot. */
  y: number;
  z: number;
  heading: number;
  /** The driver's door is on the left; right when something stands in front of it. */
  doorSide: 'left' | 'right';
  /** Opens fast. */
  old: boolean;
  alarm: boolean;
}
/** The same shape for a car out of the traffic. */
export interface TakenCar {
  /** Id in src/vehicles/kinds.ts. */
  kind: string;
  /** Paint, sRGB hex. */
  colour: string;
  plate: string;
  /** What it takes along of its own (src/vehicles/street.ts). */
  look?: VehicleLook;
  x: number;
  y: number;
  z: number;
  heading: number;
}

/** Models that belong to a kind of another name; the others have a kind of their own with the model's name (src/vehicles/street.ts). */
const KINDS: Record<string, string> = { car_hatch_a: 'hatch', car_suv_a: 'offroad', car_taxi: 'taxi', van_delivery: 'van', bus_18m: 'bus', bicycle_city: 'bicycle', polizeikrad: 'motorbike' };
/** What the player drives after taking one: always the same model as before. */
export const kindOfModel = (model: string): string => KINDS[model] ?? model;

/** The horn of a car in the street, by the name of its model (src/vehicles/horns.ts). */
export const hornOfModel = (model: string): string => {
  const kind = kindOfModel(model);
  return (isKind(kind) && kindOf(kind).sounds.horn) || 'horn_twin';
};

/** Shapes of the 1990s. */
const OLD: ReadonlySet<string> = new Set(['car_small_b', 'car_hatch_b']);
/** What stands on the plates in the picture, cell by cell (conventions.plates.cells of the vehicle pack). */
const PLATES = ['D RK 0417', 'D BX 0815', 'D ES 0726', 'D NK 0394', 'D UW 0552', 'D AL 0163', 'D TM 0938', 'D HZ 0271', 'D FP 0646', 'D KV 0509', 'D GL 0882', 'D WJ 0135', 'ME CT 074', 'NE RV 058', 'D XA 0960', 'D TX 0711'];

const hash = (id: string): number => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
/** Always the same for one car. */
export const traitsOf = (id: string, model: string): { old: boolean; alarm: boolean } => {
  const old = OLD.has(model);
  return { old, alarm: !old && hash(id) < 1 / 3 };
};

/** For a car whose picture has no plate of its own (the traffic). */
export const plateFor = (id: string): string => PLATES[Math.floor(hash(id) * PLATES.length)]!;

/** So many taken cars are kept in the save; the ones taken first come back. */
const MOST_KEPT = 500;

export class ParkedCars {
  constructor(private o: { physics: Physics; dressing(): Dressing | null; knocks(): Knocks | null; save?: SaveService }) {}

  /** Cars one could get into within `r` metres, the nearest first; none that lies on its side or roof. */
  near(x: number, z: number, r: number): ParkedNear[] {
    const dressing = this.o.dressing();
    if (!dressing) return [];
    const out: (ParkedNear & { d: number })[] = [];
    for (const c of dressing.carsHere()) {
      const at = this.stands(c);
      const d = at ? Math.hypot(at.x - x, at.z - z) : Infinity;
      if (at && d <= r) out.push({ id: c.id, ...at, doorSide: this.door(c, dressing.carModel(c.model), at), ...traitsOf(c.id, c.model), d });
    }
    return out.sort((a, b) => a.d - b.d).map(({ d: _, ...n }) => n);
  }

  /** What the player would drive after taking it, or null. */
  kindOf(id: string): string | null {
    const model = this.o.dressing()?.car(id)?.model;
    return model ? kindOfModel(model) : null;
  }

  /** Takes the car out of the world; null when there is none of this id, or it lies on its side. */
  take(id: string): TakenCar | null {
    const dressing = this.o.dressing();
    const c = dressing?.car(id);
    const at = c && this.stands(c);
    if (!dressing || !at) return null;
    this.remove(dressing, id);
    this.o.save?.set('parked', { gone: [...dressing.gone].slice(-MOST_KEPT) });
    const { paint } = dressing.carModel(c.model);
    const colour = c.paint || `#${new THREE.Color().setRGB(...(paint ?? [0.3, 0.3, 0.3]), THREE.LinearSRGBColorSpace).getHexString()}`;
    return { kind: kindOfModel(c.model), colour, look: { colour, plate: c.plate ?? 0 }, plate: PLATES[c.plate ?? 0] ?? PLATES[0]!, ...at };
  }

  /** The streets where this is true are cleared of parked cars until the next call; null = all stand there again. */
  keepAway(test: ((x: number, z: number) => boolean) | null): void {
    const dressing = this.o.dressing();
    const { physics } = this.o;
    for (const { tile, left, back } of dressing?.keepAway(test && ((c) => test(c.x, c.z))) ?? []) {
      for (const id of left) {
        physics.removeObject(id);
        this.o.knocks()?.forget(id);
      }
      const ids = new Set(back);
      if (ids.size) physics.addThings(tile, dressing!.collisionIn(tile).filter((o) => ids.has(o.id)));
    }
  }

  /** Its alarm goes: the indicators at all four corners blink. The noise is the caller's. */
  alarm(id: string, seconds: number): void {
    this.o.dressing()?.alarm(id, seconds);
  }

  /** A saved game goes on: those taken before are away. */
  restore(): void {
    const dressing = this.o.dressing();
    const gone = (this.o.save?.get('parked') as { gone?: unknown } | null)?.gone;
    if (dressing && Array.isArray(gone)) for (const id of gone) if (typeof id === 'string') this.remove(dressing, id);
  }

  private remove(dressing: Dressing, id: string): void {
    dressing.takeCar(id);
    this.o.physics.removeObject(id);
    this.o.knocks()?.forget(id);
  }

  /** Where it stands now, parked or pushed about; null when it is not there, or not on its wheels. */
  private stands(c: Placed): { x: number; y: number; z: number; heading: number } | null {
    if (this.o.physics.object(c.id)) return { x: c.x, y: c.y, z: c.z, heading: c.rotation };
    const loose = this.o.knocks()?.pose(c.id);
    if (!loose) return null;
    const { position: p, rotation: q } = loose;
    if (1 - 2 * (q.x * q.x + q.z * q.z) < 0.7) return null;
    return { x: p.x, y: p.y, z: p.z, heading: Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) };
  }

  private door(c: Placed, m: CarModel, at: { x: number; y: number; z: number; heading: number }): 'left' | 'right' {
    const { physics } = this.o;
    const own = this.o.knocks()?.bodyOf(c.id)?.handle;
    const free = (side: 1 | -1): boolean => {
      const [u, v] = [side * (m.size[0] / 2 + 0.4), -0.2];
      const spot = { x: at.x + u * Math.cos(at.heading) + v * Math.sin(at.heading), y: at.y + 1.1, z: at.z - u * Math.sin(at.heading) + v * Math.cos(at.heading) };
      let ok = true;
      physics.world.intersectionsWithShape(spot, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Cylinder(0.6, 0.25), (o) => {
        ok = physics.belongsTo(o.handle).object?.id === c.id || (own !== undefined && o.parent()?.handle === own);
        return ok;
      }, undefined, groups(G_ALL, G_OBJECT | G_BUILDING | G_WALL | G_CAR));
      return ok;
    };
    return !free(-1) && free(1) ? 'right' : 'left';
  }
}
