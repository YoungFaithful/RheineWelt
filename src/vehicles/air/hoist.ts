// The winch in the game (switch `winch`): what stands about to be hooked, the containers, and the picture of rope and
// containers. The rules and the rope are src/vehicles/air/winch.ts, the places regions/<region>/content/air/winch.json.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Events } from '../../core/events';
import type { SaveService } from '../../core/save';
import type { ParkedCars } from '../../player/parked';
import { FIXED_DT } from '../../player/physics';
import type { Player } from '../../player/player';
import { Aircraft } from './aircraft';
import { Helicopter } from '../helicopter';
import { isKind, kindOf } from '../kinds';
import { BOX, Box, WINCH, Winch, carLoad, type Offer } from './winch';
import data from '@region/content/air/winch.json';

interface Saved {
  hinted?: boolean;
  boxes?: Record<string, { x: number; y: number; z: number; heading: number }>;
}
interface Options {
  scene: THREE.Scene;
  events: Events;
  player: Player;
  parked: ParkedCars;
  save: SaveService;
  world: { isSolid(x: number, z: number): boolean; standAt(x: number, z: number, nearY?: number): number | null };
  /** Name of the ground (src/world/surfaces). */
  ground(x: number, z: number): string;
  people(x: number, z: number, r: number): number;
}

const COLOURS = ['#a8452f', '#2f5f86', '#5d7a3a'];

/** A light container with ribbed sides, the middle at 0. */
function boxGeometry(): THREE.BufferGeometry {
  const { x, y, z } = BOX;
  const parts = [new THREE.BoxGeometry(2 * x - 0.08, 2 * y - 0.04, 2 * z - 0.08)];
  const add = (w: number, h: number, d: number, at: [number, number, number]): void => void parts.push(new THREE.BoxGeometry(w, h, d).translate(...at));
  for (let k = -5; k <= 5; k++) for (const s of [-1, 1]) add(0.05, 2 * y - 0.3, 0.13, [s * (x - 0.025), 0, k * 0.27]);
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      add(0.12, 2 * y, 0.12, [s * (x - 0.06), 0, t * (z - 0.06)]);
      add(0.12, 0.14, 2 * z, [s * (x - 0.06), t * (y - 0.07), 0]);
      add(2 * x, 0.14, 0.12, [0, s * (y - 0.07), t * (z - 0.06)]);
    }
    add(0.04, 2 * y - 0.4, 0.04, [s * 0.3, 0, z + 0.01]); // the bars of the doors
  }
  return mergeGeometries(parts)!;
}

export class Hoist {
  readonly winch: Winch;
  private boxes = new Map<string, { box: Box; view: THREE.Mesh }>();
  private saved: Saved = {};
  private shape: THREE.BufferGeometry | null = null;
  private rope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x17191b, roughness: 0.6, metalness: 0.4 }));
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();

  constructor(private o: Options) {
    const { events, player, world } = o;
    this.rope.visible = false;
    this.rope.frustumCulled = false;
    o.scene.add(this.rope);
    this.winch = new Winch({
      events, physics: player.physics, people: o.people, isSolid: world.isSolid,
      offers: (x, z, r) => this.offers(x, z, r),
      hinted: () => !!this.saved.hinted,
      setHinted: () => this.keep({ hinted: true }),
    });
    for (const z of data.zones as { id: string; x: number; z: number; r: number }[]) this.winch.place(z.id, z);
    events.on('winch.set_down', ({ load, x, z }) => {
      const b = this.boxes.get(load)?.box;
      if (!b) return;
      if (o.ground(x, z) === 'water') {
        events.emit('toast', { text: 'Blubb. Der Container steht wieder da, wo du ihn herhattest.', seconds: 4, context: 'air' });
        b.back();
      } else this.keep({ boxes: { ...this.saved.boxes, [load]: b.resting() } });
    });
  }

  /** A game begins or goes on. */
  restore(): void {
    this.saved = (this.o.save.get('winch') as Saved | null) ?? {};
    for (const { box, view } of this.boxes.values()) {
      box.dispose();
      view.removeFromParent();
    }
    this.boxes.clear();
  }

  /** Before every physics step. */
  before(dt: number): void {
    const { player } = this.o;
    const c = player.mode === 'car' ? player.car : null;
    this.winch.step(c instanceof Helicopter ? c : null, dt);
  }

  /** After every physics step. */
  after(): void {
    const { world } = this.o;
    data.containers.forEach((c, i) => {
      const id = `container-${c.id}`;
      const there = this.boxes.get(id);
      if (there) return there.box.after(world.isSolid(there.box.curr.x, there.box.curr.z));
      const at = this.saved.boxes?.[id] ?? { x: c.x, z: c.z, heading: (-c.nose * Math.PI) / 180 };
      const y = 'y' in at ? at.y : world.standAt(at.x, at.z);
      if (y === null || !world.isSolid(at.x, at.z)) return;
      const view = new THREE.Mesh((this.shape ??= boxGeometry()), new THREE.MeshStandardMaterial({ color: COLOURS[i % COLOURS.length], roughness: 0.75, metalness: 0.15 }));
      view.castShadow = view.receiveShadow = true;
      view.name = id;
      this.o.scene.add(view);
      this.boxes.set(id, { box: new Box(id, this.o.player.physics, { ...at, y }), view });
    });
  }

  /** Once per picture; `alpha` = how far it is between the last two steps. */
  render(alpha: number): void {
    for (const { box, view } of this.boxes.values()) {
      view.visible = box.body.isEnabled();
      if (!view.visible) continue;
      const [p, c] = [box.prev, box.curr];
      view.position.set(p.x, p.y, p.z).lerp(this.a.set(c.x, c.y, c.z), alpha);
      view.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w).slerp(new THREE.Quaternion(c.q.x, c.q.y, c.q.z, c.q.w), alpha);
    }
    const ends = this.winch.ropeEnds();
    this.rope.visible = !!ends;
    if (!ends) return;
    const late = (1 - alpha) * FIXED_DT;
    const { from, to, vFrom, vTo } = ends;
    this.a.set(from.x - vFrom.x * late, from.y - vFrom.y * late, from.z - vFrom.z * late);
    this.b.set(to.x - vTo.x * late, to.y - vTo.y * late, to.z - vTo.z * late);
    this.rope.position.copy(this.b);
    this.a.sub(this.b);
    const d = this.a.length();
    this.rope.scale.set(1, d, 1);
    this.rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.a.divideScalar(d || 1));
  }

  state(): Record<string, unknown> {
    return { ...this.winch.state(), containers: [...this.boxes.values()].map(({ box }) => [box.id, +box.curr.x.toFixed(1), +box.curr.y.toFixed(1), +box.curr.z.toFixed(1)]) };
  }

  private keep(more: Saved): void {
    this.saved = { ...this.saved, ...more };
    this.o.save.set('winch', this.saved);
  }

  private offers(x: number, z: number, r: number): Offer[] {
    const { player, parked } = this.o;
    const out: Offer[] = [];
    for (const { box } of this.boxes.values()) if (box.body.isEnabled()) out.push({ id: box.id, name: box.name, x: box.curr.x, z: box.curr.z, top: box.curr.y + BOX.y, take: () => box });
    for (const { id, kind, car } of player.cars()) {
      if (car === player.car || car instanceof Aircraft || kindOf(kind).group === 'boat' || car.profile.mass > WINCH.most || car.upY() < 0.7) continue;
      const p = car.position();
      out.push({ id, name: 'Auto', x: p.x, z: p.z, top: p.y - car.rideHeight + kindOf(kind).height, take: () => carLoad(id, kindOf(kind), car) });
    }
    for (const c of parked.near(x, z, r)) {
      const kind = parked.kindOf(c.id);
      if (!kind || !isKind(kind) || kindOf(kind).profile.mass > WINCH.most) continue;
      out.push({ id: c.id, name: 'Auto', x: c.x, z: c.z, top: c.y + kindOf(kind).height, take: () => this.takeOver(c.id) });
    }
    return out.filter((c) => Math.hypot(c.x - x, c.z - z) <= r);
  }

  /** Somebody's parked car becomes one of the player's, as when he gets into it. */
  private takeOver(parkedId: string): ReturnType<Offer['take']> {
    const { player, parked } = this.o;
    const got = parked.take(parkedId);
    if (!got || !isKind(got.kind)) return null;
    const id = player.addCar(got.kind, { x: got.x, y: got.y, z: got.z, heading: got.heading });
    player.lookOf(id, got.look ?? { colour: got.colour });
    const car = player.cars().find((c) => c.id === id)?.car;
    return car ? carLoad(id, kindOf(got.kind), car) : null;
  }
}
