// What the kit's models are like: written by tools/assets/street/publish.mjs, read by placement and drawing.
import type { ObjectShape } from '../../core/types';
import { outlineOf } from '../../traffic/outline';

interface RawCollision {
  shape: 'cylinder' | 'box' | 'none';
  radius?: number;
  height?: number;
  size?: [number, number, number];
  center?: [number, number, number];
}

export interface KitModel {
  size: [number, number, number];
  min: [number, number, number];
  collision: RawCollision;
  knock: 'solid' | 'breaks' | 'loose';
  /** Rough, kg. */
  mass: number;
  /** Metres per second from which it gives way. */
  breakSpeed?: number;
  /** Metres up to which the full and the simple model are drawn. */
  near: number;
  far: number;
  /** Where the light sits, in the model's own axes. */
  light?: [number, number, number];
  /** Throws a shadow at any distance. */
  tall?: true;
  tris: { near?: number; far?: number };
}

/** public/models/street/street.json */
export interface StreetCatalogue {
  models: Record<string, KitModel>;
  /** Pictures on the ground: size in metres (across, front to back), place in decals.png (u0, v0, u1, v1). */
  decals: Record<string, { size: [number, number]; uv: [number, number, number, number] }>;
  /** Model of each mapped gas lamp by its map id; "removed" = taken out since, still standing in 2005. */
  lamps: Record<string, string>;
}

export interface CarModel {
  /** Width, height, length. */
  size: [number, number, number];
  box: { centre: [number, number, number]; halfExtents: [number, number, number] };
  /** Centres of the four wheels, [x, z]. */
  wheels: [number, number][];
  /** Share among parked cars. */
  share: number;
  mass: number;
  /** Stands in the place of some of these, on the same spot; it is no larger than they are. */
  instead?: { of: string; share: number };
  /** Fixed paint (taxi, van); otherwise any of the list. */
  paint?: [number, number, number];
  /** Shadow picture on the ground: x0, z0, x1, z1. */
  shadow: [number, number, number, number];
  tris: { near: number; far: number; hull: number };
}

/** public/models/vehicles/parked.json */
export interface CarCatalogue {
  colours: { share: number; name: string; hex: string[] }[];
  /** Number plates in the picture, and the size of one in it. */
  plates: number;
  plateCell: [number, number];
  models: Record<string, CarModel>;
}

/** One thing placed in the world. */
export interface Placed {
  id: string;
  model: string;
  x: number;
  /** Height of its foot. */
  y: number;
  z: number;
  rotation: number;
  /** Lean on sloping ground, radians: nose up, right side down. Only cars. */
  pitch?: number;
  roll?: number;
  /** Size factor, and an extra one along its own x (fences are fitted to their run). */
  scale?: number;
  scaleX?: number;
  invented?: true;
  /** Street-name boards on the post. */
  blades?: { name: string; y: number; rotation: number }[];
  /** Traffic signs on their post or posts (place-signs.ts): the face, height of its middle, metres to the
   * side, turn against the object, and the way the traffic goes that it speaks to. */
  signs?: { faces: { cell: string; y: number; aside: number; turn: number; go: [number, number]; /** Set on all parts of the cycle signs: metres in front of the post's middle (negative), no clamps of the sign kit, never slipped. */ off?: number; /** Cycle signs: a face seen from the front only, or a solid `deep` metres thick; `wide` and `tall` instead of its cell's size. */ model?: 'front' | 'box'; deep?: number; wide?: number; tall?: number }[]; posts: number[]; height: number; radius: number; arm?: number };
  /** The sign of a bus or tram stop (src/world/stops/). */
  stop?: true;
  /** Paint (sRGB hex) and number plate of a car. */
  paint?: string;
  plate?: number;
}

/** A picture on the ground: cover, drain, crack, patch, leaves. */
export interface Decal {
  kind: string;
  x: number;
  z: number;
  rotation: number;
  scale: number;
  alpha: number;
  /** Stretched along its own x by this much (a trench). */
  long?: number;
  /** Only this part of the picture across, 0 … 1; from > to = mirrored. Pieces laid end to end go without their inner rims. */
  cut?: [number, number];
  /** Lies in the gutter: follows the road there, not the step up to the pavement beside it. */
  gutter?: true;
}

/** The body of a kit model for physics: its pivot is the foot of the object. */
export function kitShape(m: KitModel, scale = 1, scaleX = 1): ObjectShape | null {
  const c = m.collision;
  if (c.shape === 'cylinder') return { kind: 'cylinder', radius: c.radius! * scale, height: c.height! * scale };
  if (c.shape !== 'box') return null;
  const [w, h, d] = c.size!;
  const [x, y, z] = c.center!;
  return { kind: 'box', half: [(w / 2) * scale * scaleX, (h / 2) * scale, (d / 2) * scale], centre: [x * scale * scaleX, y * scale, z * scale] };
}

export function carShape(m: CarModel, id: string): ObjectShape {
  const plan = outlineOf(id);
  return { kind: 'box', half: [...m.box.halfExtents], centre: [...m.box.centre], ...(plan && { plan }) };
}
