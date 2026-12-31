// The finer bodies of the trams, from `public/models/vehicles/trams.glb` (made by tools/assets/vehicles/trams/build.py):
// near, middle and far; the car of the U lines from `lightrail.glb` beside it (lightrail.py). Until the file has arrived, and for the body somebody looks out of, the shapes in code stand.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { dataUrl } from '../../core/base';
import { isOn } from '../../core/switches';
import { LENGTH, type Part, type PartId } from './parts';

/** What the file is made of; `room` is what one sees through the glass. */
export type TramSurface = 'paint' | 'glass' | 'lamp' | 'tail' | 'display' | 'room';
export type TramShape = Partial<Record<TramSurface, THREE.BufferGeometry>>;
export type TramLevel = 'near' | 'mid' | 'far';
/** Feet of somebody on a seat, in the frame of the body as it is drawn; `way` -1 looks to its front. */
export interface TramSeat {
  x: number;
  y: number;
  z: number;
  way: number;
  driver: boolean;
}

/** Metres from the eye to the middle of a body up to which these are drawn; beyond the second the glass is closed. */
const TO = { near: 32, mid: 75 };
/** Folds of the bellows between two bodies, and metres each body leaves free for them. */
const FOLDS = { near: 6, mid: 4, far: 2 } as const;
const FREE = 0.2;

const shapes = new Map<string, TramShape>();
const seats = new Map<string, TramSeat[]>();
let coming: Promise<void> | null = null;

/** Takes the file apart. Paint and glass have four numbers a colour, as all vehicle paint; the rest three, as the plain materials want them. */
export function takeTrams(scene: THREE.Object3D, places: Record<string, [number, number, number, number, string?][]>): void {
  for (const node of scene.children) {
    const shape: TramShape = {};
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const surface = (mesh.material as THREE.Material).name as TramSurface;
      const { geometry } = mesh;
      const was = geometry.getAttribute('color');
      if (surface !== 'paint' && surface !== 'glass') {
        const rgb = new Float32Array(was.count * 3);
        for (let i = 0; i < was.count; i++) rgb.set([was.getX(i), was.getY(i), was.getZ(i)], i * 3);
        geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
      }
      shape[surface] = geometry;
    });
    // the loader leaves the point out of a name; the level is the last word
    shapes.set(node.name.replace(/\.?(near|mid|far)$/, ' $1'), shape);
  }
  for (const [id, list] of Object.entries(places)) seats.set(id, list.map(([x, y, z, way, who]) => ({ x, y, z, way, driver: who === 'driver' })));
}

const fetched = (name: string): Promise<void> =>
  new GLTFLoader().loadAsync(dataUrl(`/models/vehicles/${name}.glb`)).then(
    (file) => takeTrams(file.scene, (file.asset.extras as { seats: Parameters<typeof takeTrams>[1] }).seats),
    (e) => console.warn(`traffic: no ${name} file, the simple shapes stay:`, e),
  );
/** Asks for the files once, while the game loads. */
export function loadTrams(): Promise<void> {
  return (coming ??= Promise.all([fetched('trams'), ...(isOn('railBodies') ? [fetched('lightrail')] : [])]).then(() => undefined));
}

const at = new THREE.Vector3();

/** Is the eye inside this body? */
const holds = (part: Part, eye: THREE.Vector3): boolean => {
  const [dx, dz, s, c] = [eye.x - part.x, eye.z - part.z, Math.sin(part.heading), Math.cos(part.heading)];
  return Math.abs(dx * c - dz * s) < 1.35 && Math.abs(dx * s + dz * c) < LENGTH[part.id] / 2 + 0.1 && Math.abs(eye.y - part.y - 1.8) < 2;
};

/** How this body is drawn from there; null = by the shapes in code. */
export function tramLevel(part: Part, eye: THREE.Vector3): TramLevel | null {
  if (!shapes.has(`${part.id} near`) || holds(part, eye)) return null;
  const away = at.set(part.x, part.y, part.z).distanceTo(eye);
  return away < TO.near ? 'near' : away < TO.mid ? 'mid' : 'far';
}
/** Name of the body in the file: the rear of the later car is its front without the driver's things on it. */
export const tramFile = (part: Part): string => (part.id === 'new_head' && part.back ? 'new_tail' : part.id);
export const tramShape = (file: string, level: TramLevel): TramShape => shapes.get(`${file} ${level}`)!;
/** A fold of the bellows behind a body; the rear half of a U car has none, there the next car is coupled. */
export const foldShape = (id: PartId, level: TramLevel): TramShape | undefined => shapes.get(`rib_${id.slice(0, 3)} ${level}`);
/** The arms of the collector, where they are a piece of their own. */
export const armsShape = (id: PartId, level: TramLevel): TramShape | undefined => (id === 'u_front' ? shapes.get(`u_arms ${level}`) : undefined);

/** Leaves of the doors, and the ring round a button, where they are pieces of their own: only near by. */
export const doorShape = (piece: 'wing_a' | 'wing_b' | 'ring'): TramShape | undefined => shapes.get(`u_${piece} near`);

/** Seats behind glass one looks through; null = the panes are closed, people are pictures on them. */
export const seatsBehind = (part: Part, eye: THREE.Vector3): readonly TramSeat[] | null => {
  const level = tramLevel(part, eye);
  return level && level !== 'far' ? (seats.get(tramFile(part)) ?? null) : null;
};

const [a, b, m, q, e, one] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(0, 0, 0, 'YXZ'), new THREE.Vector3(1, 1, 1)];
/** Where a body ends towards the next one: `way` 1 = its rear as it travels. */
const end = (p: Part, way: number, out: THREE.Vector3): THREE.Vector3 => {
  const d = way * (LENGTH[p.id] / 2 - FREE);
  return out.set(p.x + Math.sin(p.heading) * Math.cos(p.pitch) * d, p.y - Math.sin(p.pitch) * d, p.z + Math.cos(p.heading) * Math.cos(p.pitch) * d);
};
/** Sets the folds between a body and the one behind it, each turned a little more than the last. */
export function folds(front: Part, rear: Part, level: TramLevel, put: (m: THREE.Matrix4) => void): void {
  end(front, 1, a);
  end(rear, -1, b);
  const turn = Math.atan2(Math.sin(rear.heading - front.heading), Math.cos(rear.heading - front.heading));
  const n = FOLDS[level];
  // fewer folds are drawn deeper, so that no light falls between them
  one.set(1, 1, 6 / n);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    at.lerpVectors(a, b, t);
    put(m.compose(at, q.setFromEuler(e.set(front.pitch + (rear.pitch - front.pitch) * t, front.heading + turn * t, 0)), one));
  }
}
