// The coach from inside, for whoever rides along and looks through his own eyes: walls with the very windows of the body
// outside, seats in rows, lamps on the ceiling. The body itself is seen only from outside, so nothing of it is in the way.
import * as THREE from 'three';
import { BUTTON, DOORS, hasDoors } from '../../stock/tram-doors';
import { placesIn } from '../../../game/street/passengers/crowd';
import { rgb, Shape } from '../../../world/market/shape';
import { PICTURE, stationMaterials } from '../../../world/stations/look';
import { LENGTH, type Part, type PartId } from '../../stock/parts';
import { farBuses } from '../../stock/buses';
import { SHAPES } from '../../stock/view';
import { CAB, CABS } from '../cabin/plan';

const WALL = rgb(0xcfcabb);
const LOW = rgb(0x8f8c84);
const CEILING = rgb(0xdedbd2);
const FLOOR = rgb(0x4a4d50);
const FRAME = rgb(0x3a3d40);
const SEAT = rgb(0x2c4a72);
const SEAT_EDGE = rgb(0x20344f);
const STEEL = rgb(0x9a9ea2);
const DOOR = rgb(0x6f777c);
const LAMP = rgb(0xfff4dc);
/** How strongly walls and seats throw back the light of the lamps at night. */
const LIT = 0.5;
/** Metres from the panes outside to the wall inside. */
const THICK = 0.07;
/** Sill above the floor, and his eyes above the sill. */
const SILL = 1;
const LOOK_OUT = 0.28;
/** Ceiling above the panes. */
const OVER = 0.32;
const END = 0.35;

/** Somebody's place: the feet, in the frame of the body as it is drawn. All look to its front (−z). */
export interface Place {
  x: number;
  y: number;
  z: number;
}
export interface Room {
  geometry: THREE.BufferGeometry;
  /** Places of others: not his own, and nobody right in front of him. */
  seats: Place[];
  eye: Place;
}

interface Pane {
  side: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}

function panesOf(glass: THREE.BufferGeometry): { panes: Pane[]; half: number } {
  const p = glass.getAttribute('position');
  const n = glass.index ? glass.index.count : p.count;
  const panes: Pane[] = [];
  let half = Infinity;
  for (let i = 0; i < n; i += 3) {
    const t = [0, 1, 2].map((k) => (glass.index ? glass.index.getX(i + k) : i + k));
    const [xs, ys, zs] = [t.map((k) => p.getX(k)), t.map((k) => p.getY(k)), t.map((k) => p.getZ(k))] as [number[], number[], number[]];
    // a side window, not a windscreen
    if (Math.max(...xs) - Math.min(...xs) > 0.12 || Math.min(...xs.map(Math.abs)) < 0.9) continue;
    half = Math.min(half, ...xs.map(Math.abs));
    panes.push({ side: Math.sign(xs[0]!), z0: Math.min(...zs), z1: Math.max(...zs), y0: Math.min(...ys), y1: Math.max(...ys) });
  }
  return { panes, half };
}

const cuts = (v: number[]): number[] => v.sort((a, b) => a - b).filter((x, i, l) => !i || x - l[i - 1]! > 0.004);

/** `driven`: he sits at the front of it, and sees the passengers through the openings in the wall behind him. */
export function roomOf(id: PartId, driven = false): Room | null {
  // nobody rides in the engine; the windows of a bus are those of its simple shape: the full one takes too long to make
  const glass = id === 'loco' ? null : (farBuses[id] ?? SHAPES[id])().glass;
  if (!glass) return null;
  const places = placesIn(glass, LENGTH[id]);
  const { panes, half } = panesOf(glass);
  const right = places.filter((p) => p.side > 0);
  if (!right.length) return null;
  const sill = right.map((p) => p.y).sort((a, b) => a - b)[right.length >> 1]!;
  const [floor, x] = [sill - SILL, half - THICK];
  const [z0, z1] = [-LENGTH[id] / 2 + (CAB[id] ?? END), LENGTH[id] / 2 - END];
  const inRoom = (z: number): boolean => z >= z0 + 0.6 && z <= z1 - 0.35;
  // he sits at the rear end of a wide window near the middle: the town lies before him, not the wall beside it
  const runs: { z0: number; z1: number }[] = [];
  for (const p of panes.filter((q) => q.side > 0 && Math.abs(q.y0 - sill) < 0.15).sort((a, b) => a.z0 - b.z0)) {
    const last = runs.at(-1);
    if (last && p.z0 - last.z1 < 0.05) last.z1 = Math.max(last.z1, p.z1);
    else runs.push({ z0: p.z0, z1: p.z1 });
  }
  const worth = (r: { z0: number; z1: number }): number => Math.min(r.z1 - r.z0, 2) - Math.abs(r.z0 + r.z1) * 0.03;
  const wide = runs.filter((r) => inRoom(r.z1 - 0.26) && right.some((p) => p.z > r.z0 && p.z < r.z1)).reduce<{ z0: number; z1: number } | null>((a, b) => (a && worth(a) >= worth(b) ? a : b), null);
  const seatAt = wide ? wide.z1 - 0.26 : null;
  if (seatAt !== null) {
    for (let i = places.length - 1; i >= 0; i--) if (places[i]!.side > 0 && Math.abs(places[i]!.z - seatAt) < 0.78) places.splice(i, 1);
    places.push({ ...right[0]!, z: seatAt });
  }
  const top = Math.max(...panes.map((p) => p.y1)) + OVER;
  const s = new Shape(PICTURE.white).place(0, 0, 0);

  for (const side of [-1, 1]) {
    const mine = panes.filter((p) => p.side === side);
    const zs = cuts([z0, z1, ...mine.flatMap((p) => [p.z0, p.z1]).filter((z) => z > z0 && z < z1)]);
    const ys = cuts([floor, top, ...mine.flatMap((p) => [p.y0, p.y1])]);
    const open = (i: number, k: number): boolean => {
      if (i < 0 || k < 0 || i > zs.length - 2 || k > ys.length - 2) return false;
      const [z, y] = [(zs[i]! + zs[i + 1]!) / 2, (ys[k]! + ys[k + 1]!) / 2];
      return mine.some((p) => p.z0 <= z && p.z1 >= z && p.y0 <= y && p.y1 >= y);
    };
    /** Corners as seen from inside, whichever wall it is. */
    const quad = (q: [number, number, number][], colour: typeof WALL): void => {
      const [a, b, c, d] = q as [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
      if (side > 0) s.quad(a, b, c, d, colour, LIT);
      else s.quad(b, a, d, c, colour, LIT);
    };
    const [inner, outer] = [side * x, side * (x + THICK)];
    for (let i = 0; i + 1 < zs.length; i++) for (let k = 0; k + 1 < ys.length; k++) {
      const [za, zb, ya, yb] = [zs[i]!, zs[i + 1]!, ys[k]!, ys[k + 1]!];
      if (!open(i, k)) {
        quad([[inner, ya, za], [inner, ya, zb], [inner, yb, zb], [inner, yb, za]], yb <= sill + 0.01 ? LOW : WALL);
        continue;
      }
      // the depth of the window
      if (!open(i, k - 1)) quad([[inner, ya, za], [outer, ya, za], [outer, ya, zb], [inner, ya, zb]].reverse() as [number, number, number][], FRAME);
      if (!open(i, k + 1)) quad([[inner, yb, za], [outer, yb, za], [outer, yb, zb], [inner, yb, zb]] as [number, number, number][], FRAME);
      if (!open(i - 1, k)) quad([[inner, ya, za], [outer, ya, za], [outer, yb, za], [inner, yb, za]] as [number, number, number][], FRAME);
      if (!open(i + 1, k)) quad([[inner, ya, zb], [outer, ya, zb], [outer, yb, zb], [inner, yb, zb]].reverse() as [number, number, number][], FRAME);
    }
    // a rail along the wall for the hands, under the panes
    s.box(side * (x - 0.02), sill - 0.05, (z0 + z1) / 2, 0.03, 0.04, z1 - z0, STEEL, LIT);
  }
  s.quad([-x, floor, z1], [x, floor, z1], [x, floor, z0], [-x, floor, z0], FLOOR, LIT * 0.6);
  s.quad([-x, top, z0], [x, top, z0], [x, top, z1], [-x, top, z1], CEILING, LIT);
  for (const [z, to] of [[z0, 1], [z1, -1]] as const) {
    const wall = (xa: number, xb: number, ya: number, yb: number, out: number, colour: typeof WALL): void => {
      const q: [number, number, number][] = [[xa * to, ya, z + out * to], [xb * to, ya, z + out * to], [xb * to, yb, z + out * to], [xa * to, yb, z + out * to]];
      s.quad(q[0]!, q[1]!, q[2]!, q[3]!, colour, LIT);
    };
    const holes = driven && to > 0 ? (CABS[id]?.holes ?? []) : [];
    if (holes.length) {
      const [us, ys] = [cuts([-x, x, ...holes.flatMap((h) => [h[0], h[1]])]), cuts([floor, top, ...holes.flatMap((h) => [h[2], h[3]])])];
      for (let i = 0; i + 1 < us.length; i++) for (let k = 0; k + 1 < ys.length; k++) {
        const [u, y] = [(us[i]! + us[i + 1]!) / 2, (ys[k]! + ys[k + 1]!) / 2];
        if (!holes.some((h) => u > h[0] && u < h[1] && y > h[2] && y < h[3])) wall(us[i]!, us[i + 1]!, ys[k]!, ys[k + 1]!, 0, WALL);
      }
      continue;
    }
    wall(-x, x, floor, top, 0, WALL);
    wall(-0.42, 0.42, floor, floor + 2, 0.02, DOOR);
    wall(-0.22, 0.22, floor + 1, floor + 1.8, 0.03, FRAME);
  }
  // the buttons on the posts beside the doors; the rings round them are lit by the train (stock/view.ts)
  if (hasDoors({ id })) for (const side of [-1, 1]) for (const d of DOORS) for (const way of [-1, 1]) {
    const z = d + way * BUTTON.beside;
    if (z < z0 + 0.06 || z > z1 - 0.06) continue;
    s.box(side * (x - 0.006), 1.56, z, 0.012, 0.1, 0.1, FRAME, LIT);
    s.box(side * (x - 0.012), 1.56, z, 0.016, 0.042, 0.042, SEAT, LIT);
  }
  const lamps = Math.max(1, Math.floor((z1 - z0) / 2.4));
  for (let i = 0; i < lamps; i++) s.box(0, top - 0.03, z0 + ((z1 - z0) * (i + 0.5)) / lamps, 0.3, 0.05, 1.5, LAMP, 5);

  // two beside each other at every window; in a narrow tram one on the left
  const seats: Place[] = [];
  for (const p of places) {
    if (!inRoom(p.z)) continue;
    for (const off of p.side < 0 && x < 1.25 ? [0.25] : [0.25, 0.7]) seats.push({ x: p.side * (x - off), y: floor, z: p.z });
  }
  for (const q of seats) {
    s.box(q.x, floor + 0.2, q.z + 0.02, 0.08, 0.36, 0.3, FRAME, LIT);
    s.box(q.x, floor + 0.42, q.z, 0.43, 0.1, 0.45, SEAT, LIT);
    s.box(q.x, floor + 0.8, q.z + 0.25, 0.43, 0.7, 0.07, SEAT, LIT);
    s.box(q.x, floor + 1.16, q.z + 0.25, 0.43, 0.04, 0.08, SEAT_EDGE, LIT);
  }
  // poles where there is room to stand: at the doors
  const rows = cuts([z0, z1, ...seats.map((q) => q.z)]);
  for (let i = 0; i + 1 < rows.length; i++) {
    if (rows[i + 1]! - rows[i]! < 1.5) continue;
    for (const side of [-1, 1]) s.turned(side * 0.42, (rows[i]! + rows[i + 1]!) / 2, [[0.018, floor], [0.018, top]], 6, STEEL, LIT);
  }

  const window = seats.filter((q) => q.x > x - 0.3);
  const target = seatAt ?? 0;
  const own = window.reduce((a, b) => (Math.abs(b.z - target) < Math.abs(a.z - target) ? b : a), window[0] ?? { x: x - 0.25, y: floor, z: 0 });
  return {
    geometry: s.geometry(),
    seats: seats.filter((q) => !(q.x > 0 && q.z <= own.z + 0.01 && q.z > own.z - 1.1)),
    eye: { x: own.x, y: sill + LOOK_OUT, z: own.z - 0.02 },
  };
}

/** The pictures of the rooms, each made when he first looks out of one. */
export class Coach {
  private made = new Map<string, { room: Room; mesh: THREE.Mesh } | null>();
  private shown: THREE.Mesh | null = null;
  private at = new THREE.Vector3();
  /** The body he is in and who may sit there, for the people's part. */
  now: { part: Part; seats: readonly Place[]; at: THREE.Matrix4 } | null = null;

  constructor(private scene: THREE.Scene, private night: { value: number }, private anisotropy: number) {}

  /** Puts the room round him; gives the place of his eyes, null = there is no such room. */
  show(part: Part, driven = false): THREE.Vector3 | null {
    const key = driven ? `${part.id} driven` : part.id;
    let it = this.made.get(key);
    if (it === undefined) {
      const room = roomOf(part.id, driven);
      const mesh = room && new THREE.Mesh(room.geometry, stationMaterials(this.night, this.anisotropy).kit);
      if (mesh) {
        mesh.name = `inside ${part.id}`;
        mesh.userData.shadow = 'receive';
        mesh.rotation.order = 'YXZ';
        this.scene.add(mesh);
      }
      this.made.set(key, (it = room && mesh && { room, mesh }));
    }
    if (it?.mesh !== this.shown || this.now?.part !== part) this.hide();
    if (!it) return null;
    const { mesh, room } = it;
    mesh.visible = true;
    this.shown = mesh;
    mesh.position.set(part.x, part.y, part.z);
    mesh.rotation.set(part.back ? -part.pitch : part.pitch, part.heading + (part.back ? Math.PI : 0), 0);
    mesh.updateMatrixWorld();
    part.within = true;
    this.now = { part, seats: room.seats, at: mesh.matrixWorld };
    return this.at.set(room.eye.x, room.eye.y, room.eye.z).applyMatrix4(mesh.matrixWorld);
  }

  hide(): void {
    if (this.shown) this.shown.visible = false;
    if (this.now) this.now.part.within = false;
    this.shown = this.now = null;
  }
}
