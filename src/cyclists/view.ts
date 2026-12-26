// The picture of the cyclists: figures of the people pack on the game's bicycle, pedalling as fast as
// they ride. Off the bicycle they move like everybody else. Far ones get a plain bicycle.
import { lampOn, seedOf } from '../world/night/dark';
import * as THREE from 'three';
import { letGo, own } from '../vehicles/let-go';
import type { Models } from '../core/models';
import type { Figure } from '../people/figure';
import { wrapAngle } from '../people/gait';
import { halfView, offView } from '../people/sight';
import type { Car } from '../player/car';
import { MAT, Sketch, paint } from '../vehicles/sketch';
import { bicycleView } from '../vehicles/models/two-wheels';
import type { VehicleView } from '../vehicles/view';
import type { Rider } from './crowd';

/** Metres up to which the full bicycle is drawn, the detailed figure, and anything at all. */
const FULL = 30;
const NEAR = 16;
const REACH = 170;
/** Radians a bicycle lies on its side. */
const LIES = 1.32;

/** What the bicycle's model asks of a vehicle that is ridden (src/vehicles/two-wheeler.ts). */
class Ridden {
  steer = 0;
  crank = 0;
  sprinting = false;
  /** 1 = the left foot is on the ground. */
  stand = 0;
  wheelSpin = 0;
  rearLock = { amount: 0 };
  speed = 0;
  forwardSpeed = (): number => this.speed;
}

const hex = (c: string): number => new THREE.Color(c).getHex();

/** A bicycle of a few hundred triangles for a distance. */
function plainBicycle(colour: string): THREE.Group {
  const col = own(paint(hex(colour)));
  const [r, front, rear] = [0.31, -0.504, 0.477];
  const s = new Sketch();
  for (const z of [front, rear]) s.ring(MAT.black, r - 0.02, 0.02, [0, r, z], Math.PI * 2, 0, 14);
  s.tube(col, [0, 0.28, 0.07], [0, 0.88, 0.3], 0.018, 4).tube(col, [0, 0.3, 0.05], [0, 0.72, -0.32], 0.02, 4).tube(col, [0, 0.6, 0.2], [0, 0.8, -0.32], 0.016, 4)
    .tube(col, [0, r, rear], [0, 0.28, 0.07], 0.012, 4).tube(col, [0, r, rear], [0, 0.62, 0.22], 0.012, 4).tube(col, [0, r, front], [0, 1.0, -0.26], 0.016, 4)
    .tube(MAT.black, [-0.27, 1.0, -0.08], [0.27, 1.0, -0.08], 0.013, 4).box(MAT.black, [0.16, 0.07, 0.24], [0, 0.92, 0.31]);
  return s.build('far bicycle');
}

/** Box on the carrier and a bag on each side, in plain grey-green. */
function load(): THREE.Group {
  const canvas = own(new THREE.MeshStandardMaterial({ color: 0x4d5245, roughness: 0.95 }));
  const s = new Sketch().box(MAT.wood, [0.38, 0.24, 0.32], [0, 0.8, 0.62], [0, 0, 0], 0.015).box(canvas, [0.35, 0.05, 0.29], [0, 0.925, 0.62], [0, 0, 0], 0.02);
  for (const x of [-1, 1]) s.box(canvas, [0.12, 0.28, 0.34], [x * 0.14, 0.55, 0.6], [0, 0, 0], 0.03);
  return s.build('load');
}

/** Origin between the shoulder blades, the back is at +z. */
function rucksack(colour: string): THREE.Group {
  const cloth = own(new THREE.MeshStandardMaterial({ color: colour, roughness: 0.9 }));
  const s = new Sketch().box(cloth, [0.29, 0.42, 0.16], [0, -0.15, 0.14], [0, 0, 0], 0.05).box(cloth, [0.22, 0.2, 0.07], [0, -0.23, 0.24], [0, 0, 0], 0.03).box(MAT.black, [0.23, 0.012, 0.075], [0, -0.125, 0.24]);
  return s.build('rucksack');
}
const SACKS = ['#a83232', '#27476e', '#3d6b45', '#d08a2a'];

interface Shown {
  rider: Rider;
  /** Where it is in the world; the bicycle's file clears its own groups when it arrives. */
  root: THREE.Group;
  sack: THREE.Group | null;
  bike: VehicleView;
  plain: THREE.Group;
  figure: Figure | null;
  ridden: Ridden;
  /** Colours made for this one alone. */
  own: Map<THREE.Material, THREE.Material>;
  painted: boolean;
  lean: number;
  heading: number;
  rolled: number;
  /** What the figure plays: 'ride' or a phase of the fall. */
  doing: string;
}

export class CyclistsView {
  readonly group = new THREE.Group();
  readonly shown = new Map<Rider, Shown>();
  private forward = new THREE.Vector3();

  constructor(
    private scene: THREE.Scene,
    private models: Models,
    private liftAt: (x: number, z: number) => number = () => 0,
    private groundAt: (x: number, z: number) => number | null = () => 0,
  ) {
    this.group.name = 'cyclists';
    scene.add(this.group);
  }

  private make(r: Rider): Shown {
    const bike = bicycleView(this.models, r.kind.crouch);
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const plain = plainBicycle(r.v.colour ?? '#444444');
    root.add(bike.root, plain);
    const sack = r.kind.rucksack ? rucksack(SACKS[r.id % SACKS.length]!) : null;
    if (sack) this.group.add(sack);
    this.group.add(root);
    const figure = this.models.figures.make(r.look, { variant: r.variant, size: r.kind.size });
    if (figure) this.scene.add(figure.root);
    const s: Shown = { rider: r, root, sack, bike, plain, figure, ridden: new Ridden(), own: new Map(), painted: false, lean: 0, heading: r.v.heading, rolled: r.v.rolled, doing: '' };
    s.ridden.crank = r.id;
    this.shown.set(r, s);
    return s;
  }

  private drop(s: Shown): void {
    s.root.removeFromParent();
    s.sack?.removeFromParent();
    // what is made per bicycle; the file's own shapes are shared
    for (const g of [s.plain, s.sack, s.bike.body.getObjectByName('load')]) g?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of s.own.values()) m.dispose();
    letGo(s.root);
    if (s.sack) letGo(s.sack);
    if (s.figure) this.models.figures.remove(s.figure);
    this.shown.delete(s.rider);
  }

  update(riders: readonly Rider[], camera: THREE.PerspectiveCamera, dt: number): void {
    for (const s of [...this.shown.values()]) if (!riders.includes(s.rider)) this.drop(s);
    camera.getWorldDirection(this.forward);
    const half = halfView(camera);
    for (const r of riders) {
      const s = this.shown.get(r) ?? this.make(r);
      const [dx, dy, dz] = [r.v.x - camera.position.x, r.v.y + 0.9 - camera.position.y, r.v.z - camera.position.z];
      const away = Math.hypot(dx, dy, dz);
      // a little more than the picture: shadows, and a rider lying beside his bicycle
      const inside = away < REACH && (away < 9 || offView(dx, dy, dz, away, this.forward) < half + Math.asin(Math.min(1, 3 / away)));
      this.move(s, dt);
      this.bicycle(s, away, inside && !s.figure?.waiting); // it waits for its rider, but not for one who never comes: it is solid
      this.person(s, away, inside, dt);
      this.carry(s, inside && away < 60);
    }
  }

  /** Lean, cranks, handlebar from how it rides. */
  private move(s: Shown, dt: number): void {
    const { v, kind } = s.rider;
    const c = s.ridden;
    if (dt > 0) {
      const turned = wrapAngle(v.heading - s.heading) / dt;
      const lean = Math.max(-0.45, Math.min(0.45, Math.atan((v.v * turned) / 9.81)));
      s.lean += (lean - s.lean) * Math.min(1, dt * 5);
      s.heading = v.heading;
      if (!v.braking) c.crank -= (v.rolled - s.rolled) / kind.gear;
      s.rolled = v.rolled;
      c.stand += ((v.v < 0.35 ? 1 : 0) - c.stand) * Math.min(1, dt * 7);
    }
    c.speed = v.v;
    c.steer = v.fallen ? 0.5 : v.steer;
  }

  private bicycle(s: Shown, away: number, inside: boolean): void {
    const { v, fall } = s.rider;
    const { bike } = s;
    s.root.visible = inside;
    if (!inside) return;
    if (!s.painted && bike.fromFile) {
      s.painted = true;
      if (s.rider.kind.load) bike.body.add(load());
      bike.body.traverse((o) => {
        const m = o as THREE.Mesh;
        const was = m.material as THREE.MeshStandardMaterial;
        if (!m.isMesh || was.name !== 'paint') return;
        let mine = s.own.get(was);
        if (!mine) s.own.set(was, (mine = was.clone())), (mine as THREE.MeshStandardMaterial).color.set(v.colour ?? '#444444');
        m.material = mine;
      });
    }
    const lay = fall ? fall.lay * LIES * -fall.side : 0;
    s.root.position.set(v.x, v.y + this.liftAt(v.x, v.z) + Math.abs(lay) * 0.04, v.z);
    s.root.rotation.set(v.pitch, v.heading, 0);
    // left foot down: the bicycle tilts that way
    bike.body.rotation.z = s.lean + s.ridden.stand * (fall ? 0 : 0.07) + lay;
    s.plain.rotation.z = bike.body.rotation.z;
    bike.animate?.(s.ridden as unknown as Car, 0, 1);
    this.roll(s);
    const full = away < FULL && bike.fromFile;
    bike.body.visible = full;
    s.plain.visible = !full;
    const lamp = fall ? 0 : lampOn(seedOf(v.id));
    bike.setLamp('head', lamp);
    bike.setLamp('tail', lamp);
  }

  /** The wheels by the metres rolled, exactly. */
  private roll(s: Shown): void {
    const a = -s.rider.v.rolled / 0.31;
    for (const n of ['wheel_front', 'wheel_rear']) s.bike.body.getObjectByName(n)?.rotation.set(a, 0, 0);
  }

  /** The rucksack goes where the back is. */
  private carry(s: Shown, inside: boolean): void {
    if (!s.sack) return;
    const [low, high] = ['Spine2', 'Neck'].map((n) => s.figure?.root.getObjectByName(n));
    s.sack.visible = inside && !!low && !!high;
    if (!s.sack.visible) return;
    s.figure!.root.updateWorldMatrix(true, true);
    const at = new THREE.Vector3().setFromMatrixPosition(low!.matrixWorld);
    const up = new THREE.Vector3().setFromMatrixPosition(high!.matrixWorld).sub(at).normalize();
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(s.figure!.root.quaternion);
    const right = new THREE.Vector3().crossVectors(up, back).normalize();
    s.sack.position.copy(at);
    s.sack.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back.crossVectors(right, up)));
  }

  private person(s: Shown, away: number, inside: boolean, dt: number): void {
    const f = s.figure;
    if (!f) return;
    const { figures } = this.models;
    const { fall } = s.rider;
    if (!fall || fall.phase === 'mount' || fall.phase === 'riding') {
      if (s.doing !== 'ride') {
        s.doing = 'ride';
        figures.figures.delete(f); // posed here, after its own movement, not by the library
        f.show(null);
        f.lifted = true;
        f.lookAt(null);
        f.play('drive', { fade: 0 });
        f.over = () => s.bike.rider?.(f.root, s.ridden as unknown as Car);
      }
      f.show(inside ? (away < NEAR * figures.nearShare ? 'near' : 'far') : null);
      f.update(dt);
      if (!inside) return;
      // still off, one leg over: he takes the bicycle up with him
      s.root.updateMatrixWorld(true);
      return f.pose();
    }
    if (s.doing !== fall.phase) {
      if (s.doing === 'ride' || s.doing === '') {
        f.show(null);
        f.over = null;
        f.lifted = false;
        figures.figures.add(f);
      }
      s.doing = fall.phase;
      f.gait = 'idle';
      const clip = { jump: 'jump', down: 'stagger_fall', rise: 'get_up', scold: 'talk', walk: '', mount: '', riding: '' }[fall.phase];
      if (clip) f.play(clip, { fade: 0.12, at: clip === 'jump' ? 0.5 : 0 });
    }
    if (fall.phase === 'walk') f.move(fall.speed);
    f.root.position.set(fall.x, (this.groundAt(fall.x, fall.z) ?? s.rider.v.y) + this.liftAt(fall.x, fall.z), fall.z);
    f.root.rotation.set(0, fall.heading, 0);
    f.update(dt);
  }
}
