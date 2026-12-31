// The picture of trams, trains and buses: every kind of body is drawn all at once (instances).
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { operatorName } from '../../core/names';
import { GRIME, grimeRoom, HIGH_SCREEN, NO_AXLE, setGrime } from '../../vehicles/grime';
import { CarGlass, CarMetal, carPaint, forTraffic, whitePoints } from '../../vehicles/paint';
import { RoadBeams } from '../../world/night/beams';
import { inMirrors } from '../../world/mirror-view';
import { dark, lampOn, seedOf, warmUp } from '../../world/night/dark';
import { axlesOf, busShapes, busWork, FAR_FROM, farBuses, litWindows } from './buses';
import { fineBus } from './fine-bus';
import type { Shape, Surface } from './maker';
import { LENGTH, type Part, type PartId, type Stock } from './parts';
import { lightRailShapes } from './lightrail';
import { sbahnShapes } from './sbahn';
import { BUTTON, doorsOf, hasDoors, INSIDE, LEAF, type Light } from './tram-doors';
import { armsShape, doorShape, foldShape, folds, loadTrams, tramFile, tramLevel, tramShape, type TramLevel, type TramSurface } from './tram-models';
import { tramShapes } from './trams';

export const SHAPES: Readonly<Record<PartId, (far?: boolean) => Shape>> = { ...tramShapes, ...lightRailShapes, ...sbahnShapes, ...busShapes };

/** An engine's number has a check digit: every second digit doubled, the sums of the digits up to the next ten. */
export const checked = (n: string): string => `${n.slice(0, 3)} ${n.slice(3)}-${(10 - ([...n].reduce((sum, d, i) => sum + (i % 2 ? (Number(d) * 2 > 9 ? Number(d) * 2 - 9 : Number(d) * 2) : Number(d)), 0) % 10)) % 10}`;
const LOCOS = ['143039', '143556', '143581', '143604', '143622', '143647'].map(checked);
const LOW = ['2016', '2003', '2027', '2009', '2021', '2012', '2030', '2006'];
const OLD = ['2673', '2670', '2658', '2665', '2676', '2661', '2668', '2654'];
const LIGHT_RAIL = ['4235', '4206', '4260', '4224', '4250', '4266', '4220', '4205'];
/** Numbers the vehicles carry, plain digits: the first ones and all of the U cars from photographs, the rest of trams and engines chosen in between. */
const NUMBERS: Partial<Record<PartId, readonly string[]>> = {
  low_head: LOW, low_tail: LOW, new_head: ['3303', '3306', '3311', '3308'], old_front: OLD, old_rear: OLD, u_front: LIGHT_RAIL, u_rear: LIGHT_RAIL,
  loco: LOCOS, coach: ['2'], control: ['2'], bus: ['6870'], bus_front: ['6870'],
};
/** The number of one car of a train: each `u_front` begins another car. */
export function numberOf(stock: Stock, body: number): string {
  const id = stock.parts[body]!.id;
  const pool = NUMBERS[id] ?? [''];
  const car = stock.parts.slice(0, body + 1).filter((p) => p.id === 'u_front').length;
  return pool[((stock.fleet ?? 0) + Math.max(0, car - 1) * 3) % pool.length]!;
}

/** Width of a number by its height. */
const ASPECT: Partial<Record<PartId, number>> = { loco: 6.4, coach: 1, control: 1 };

/** Bodies of one kind in view at once. */
const MOST = 20;
/** Metres from the eye at which a tram or train is drawn without its small pieces. */
export const RAIL_FAR = 140;
/** Milliseconds per picture for building the bodies of buses. */
const BUILD_MS = 3;
const WHITE = new THREE.Color(1, 1, 1);
const BRIGHT = new THREE.Color(2, 1.9, 1.65);
const RED = new THREE.Color(1.5, 0.05, 0.03);
const DAY = new THREE.Color(0.6, 0.6, 0.58);
const OFF = new THREE.Color(0.12, 0.12, 0.12);
const DIM = new THREE.Color(0.35, 0.35, 0.35);
/** Light in a bus seen from the street: what comes in by day, and the lamps on the ceiling. */
const [BY_DAY, BY_NIGHT] = [new THREE.Color(0.3, 0.31, 0.32), new THREE.Color(0.52, 0.42, 0.28)];

/** A text on a picture 64 px high, over nothing or a ground of its own; null where there is no page. */
function print(text: string, width: number, most: number, ink: string, font: string, ground?: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = width;
  c.height = 64;
  const g = c.getContext('2d')!;
  if (ground) {
    g.fillStyle = ground;
    g.fillRect(0, 0, width, 64);
  }
  g.fillStyle = ink;
  g.font = `bold ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, 34, most);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Line and destination: yellow dots on black, or black print on pale cloth in the old trams. */
export const sign = (text: string, cloth: boolean): THREE.Texture | null => (cloth ? print(text, 384, 368, '#26282a', '42px sans-serif', '#c9ccc8') : print(text, 384, 368, '#d9e02a', '46px sans-serif', '#0b0c0a'));

/** Where the fleet number of a finer tram stands: on the face, so high and so far beside the middle, metres. */
const NUMBER_AT = { x: 0.5, y: 0.9, width: 0.42, height: 0.12, ink: new THREE.Color('#2c2f33') };
/** On the U car: white, in the middle of the bumper. */
const NUMBER_ON_BUMPER = { x: 0, y: 1.04, width: 0.476, height: 0.14, ink: new THREE.Color('#dcdbd6') };
/** Painted in plain colours, with a sign of cloth; the other finer trams are silver. */
const plain = (id: string): boolean => /^(old|u)_/.test(id);
/** A small plate just before the painted face of this body, to be lettered; null where the face is not found. */
export function facePlate(paint: THREE.BufferGeometry, length: number, place = NUMBER_AT): THREE.BufferGeometry | null {
  const body = new THREE.Mesh(paint, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster(new THREE.Vector3(place.x, place.y, -length), new THREE.Vector3(0, 0, 1));
  // the nose is curved: before the foremost of the points under the plate
  const hits = [-0.5, 0, 0.5].flatMap((k) => {
    ray.ray.origin.x = place.x + k * place.width;
    return ray.intersectObject(body).slice(0, 1).map((h) => h.point.z);
  });
  if (!hits.length) return null;
  const plate = new THREE.PlaneGeometry(place.width, place.height).rotateY(Math.PI).translate(place.x, place.y, Math.min(...hits) - 0.012);
  const { r, g, b } = place.ink;
  return plate.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: 4 }, () => [r, g, b]).flat()), 3));
}

/** White letters, on nothing or on a ground of their own; the piece they are on gives the colour. */
function letters(text: string, aspect: number, ground?: string): THREE.Texture | null {
  const width = Math.round(64 * aspect);
  const t = print(text, width, width - 4, '#ffffff', '60px Arial, Helvetica, sans-serif', ground);
  if (t) t.anisotropy = 4;
  return t;
}
const lettering = (text: string, aspect: number): THREE.Material => new THREE.MeshStandardMaterial({ map: letters(text, aspect), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.6 });
/** Length of a driver's place, metres: its windows stay dark at night. */
const CAB: Partial<Record<PartId, number>> = { low_head: 1.7, new_head: 1.7, old_front: 1.7, u_front: 1.6, u_rear: 1.6, control: 3.2, loco: 99 };
/** On a bus: matt black foil under the name, or the sky in the shiny side washes it out. */
const nameOnFoil = (): THREE.Material => new THREE.MeshStandardMaterial({ map: letters(operatorName(), 4.9, '#0c0d0e'), vertexColors: true, roughness: 0.95 });

const MODELS = isOn('tramModels');
/** Folds of bellows in view at once. */
const MOST_FOLDS = 240;
/** The ring round a door button; the lamp's colours are not toned down. */
const RINGS: Readonly<Record<Light, THREE.Color>> = { locked: new THREE.Color(0.05, 0.06, 0.06), free: new THREE.Color(0.08, 0.95, 0.22), open: new THREE.Color(1.1, 1.1, 1) };
const HIGH = [NO_AXLE, HIGH_SCREEN];
/** Most leaves and rings in one picture. */
const MOST_DOORS = 192;
const UNLIT = new THREE.Color(0.22, 0.23, 0.24);
const DULL = new THREE.Color(0.16, 0.16, 0.16);
const TRAMS = isOn('tramLook') ? /^(bus|low_|new_|old_|u_|loco|coach|control)/ : /^bus/;
/** Paint, windows and evening light like the cars; the others are plain. */
const shiny = (id: string): boolean => TRAMS.test(id);

export class StockView {
  readonly group = new THREE.Group();
  readonly stats = { bodies: 0, meshes: 0 };
  /** Made when the first body of a kind comes into view. */
  private meshes = new Map<string, THREE.InstancedMesh>();
  private shapes = new Map<string, Shape>();
  private paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
  private glass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.35, emissive: '#ffd79a', emissiveIntensity: 0 });
  /** Buses, and trams with the switch `tramLook`, shine like the cars of the traffic and share their shader programs. */
  private busPaint = Object.assign(carPaint(0xffffff, false), { name: 'livery' });
  /** The finer low-floor trams are silver: the same paint with metal in it. */
  private silver = Object.assign(carPaint(0xffffff, true), { name: 'livery', metalness: 0.5 });
  private busGlass = new CarMetal({ roughness: 0.04, metalness: 0 });
  /** The windows of a bus near by: tinted, one looks in; how much they cover is in the points (buses.ts). */
  private busPane = new CarGlass({ name: 'glass', color: 0xffffff, roughness: 0.03, depthWrite: false });
  private wheel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  private room = new THREE.Color();
  /** Windows one looks through, the same as in the cars of the traffic. */
  private clear = MODELS ? new CarGlass({ roughness: 0.03, metalness: 0, color: '#1b2423', opacity: 0.42, depthWrite: false }) : null;
  private boards = new Map<string, THREE.Material>();
  private plates = new Map<string, THREE.BufferGeometry | null>();
  /** Their windows at night, by shape. */
  private lit = new Map<string, THREE.BufferGeometry>();
  private lamp = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private tail = this.lamp;
  private high = this.lamp;
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere();
  private m = new THREE.Matrix4();
  private w = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private p = new THREE.Vector3();
  private eye = new THREE.Vector3();
  /** What the first body throws on the road. */
  private beams = new RoadBeams(MOST);
  private one = new THREE.Vector3(1, 1, 1);
  private tails = new THREE.Color();
  private heads = new THREE.Color();
  private windows = new THREE.Color();
  /** Whose dirt the next body carries. */
  private dirty: { id: number; back: boolean; axles: readonly number[] } = { id: 0, back: false, axles: [] };

  constructor(
    scene: THREE.Scene,
    private liftAt: (x: number, z: number) => number = () => 0,
  ) {
    this.group.name = 'trams, trains, buses';
    forTraffic(this.busPaint);
    forTraffic(this.silver);
    this.group.add(this.beams.mesh);
    this.warm();
    void fineBus().then((b) => b && this.take(b));
    if (MODELS && typeof document !== 'undefined') void loadTrams();
    scene.add(this.group);
  }

  /** Draws one unseen triangle in each of the materials while the game loads: or the first tram, train or bus that comes by holds up the picture. */
  private warm(): void {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(3 * size), size));
    const white = g.clone();
    whitePoints(white);
    const twin = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow: 'both' | 'receive' | 'none', tinted = false): void => {
      const mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.setMatrixAt(0, this.m.makeTranslation(0, -500, 0));
      if (tinted) mesh.setColorAt(0, WHITE);
      mesh.name = 'once while loading';
      mesh.userData.shadow = shadow;
      this.group.add(warmUp(mesh));
    };
    twin(g, this.paint, 'both');
    twin(g, this.glass, 'receive');
    twin(white, this.busPaint, 'both', true);
    twin(white, this.busGlass, 'receive');
    twin(white, this.busPane, 'receive');
    twin(g, this.wheel, 'both');
    if (this.clear) twin(white, this.clear, 'receive');
    twin(g, this.lamp, 'none', true);
    twin(white, this.lamp, 'none', true); // the lit windows at night
    twin(g, lettering('0', 1), 'none');
    twin(g, nameOnFoil(), 'none');
    twin(g, new THREE.MeshBasicMaterial({ map: sign('0', false) }), 'none');
    // a body on rails takes up to 7 ms to make: better now than when it comes into view
    for (const id of Object.keys(SHAPES) as PartId[]) if (!busWork[id]) this.make(id, SHAPES[id]);
  }

  private make(id: string, shape: () => Shape): Shape {
    const made = shape();
    if (shiny(id)) for (const s of ['paint', 'glass'] as const) if (made[s]) whitePoints(made[s]); // as their materials want them
    this.shapes.set(id, made);
    return made;
  }

  /** The finer solo bus takes the place of the one made in code. */
  private take({ near, far }: { near: Shape; far: Shape }): void {
    this.work.delete('bus');
    this.shapes.set('bus', near);
    this.shapes.set('bus far', far);
    this.lit.delete('bus');
    this.lit.delete('bus far');
    for (const [key, mesh] of this.meshes) if (key.startsWith('bus ')) {
      this.group.remove(mesh);
      this.meshes.delete(key);
    }
  }

  /** Bodies of buses being built: until one is done the simple shape stands for it. */
  private work = new Map<string, ReturnType<(typeof busWork)[string]>>();

  private build(): void {
    const t0 = performance.now();
    for (const [id, steps] of this.work) {
      while (performance.now() - t0 < BUILD_MS) {
        const step = steps.next();
        if (!step.done) continue;
        this.shapes.set(id, step.value);
        this.work.delete(id);
        break;
      }
    }
  }

  private mesh(key: string, geometry: THREE.BufferGeometry, material: () => THREE.Material, shadow: 'both' | 'receive' | 'none', most = MOST): THREE.InstancedMesh {
    let mesh = this.meshes.get(key);
    if (!mesh) {
      mesh = new THREE.InstancedMesh(geometry, material(), most);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (mesh.material === this.busPaint || mesh.material === this.silver) mesh.setColorAt(0, WHITE);
      mesh.count = 0;
      mesh.frustumCulled = false; // only bodies in view are put in
      mesh.userData.shadow = shadow;
      if (mesh.material === this.busPane) mesh.renderOrder = 1;
      this.group.add(mesh);
      this.meshes.set(key, mesh);
    }
    return mesh;
  }

  private put(id: string, surface: Surface, geometry: THREE.BufferGeometry, display: string, number: string, lamp: THREE.Color, tail: THREE.Color): void {
    const mesh = surface === 'name'
      ? this.mesh(`${id} name`, geometry, () => (id.startsWith('bus') ? nameOnFoil() : lettering(operatorName(), 4.9)), 'none')
      : surface === 'number'
      ? this.mesh(`${id} number ${number}`, geometry, () => lettering(number, ASPECT[id as PartId] ?? 3.4), 'none')
      : surface === 'display' || surface === 'rollsign'
      ? this.mesh(`${id} ${surface} ${display}`, geometry, () => new THREE.MeshBasicMaterial({ map: sign(display, surface === 'rollsign') }), 'none')
      : this.mesh(`${id} ${surface}`, geometry, () => (surface === 'inside' ? this.lamp : surface === 'wheel' ? this.wheel : surface === 'glass' && busWork[id] ? this.busPane : shiny(id) && surface === 'paint' ? this.busPaint : shiny(id) && surface === 'glass' ? this.busGlass : this[surface as 'paint' | 'glass' | 'lamp' | 'high' | 'tail']), surface === 'paint' || surface === 'wheel' ? 'both' : surface === 'glass' ? 'receive' : 'none');
    if (mesh.count >= MOST) return;
    const i = mesh.count++;
    mesh.setMatrixAt(i, this.m);
    this.soil(mesh, geometry, MOST, i);
    if (surface === 'inside') mesh.setColorAt(i, this.room);
    if (surface === 'lamp') mesh.setColorAt(i, lamp);
    if (surface === 'high') mesh.setColorAt(i, lamp === RED ? OFF : lamp);
    if (surface === 'tail') mesh.setColorAt(i, tail);
  }

  /** The dirt of the body that is put in next (vehicles/grime/), on paint and windows. */
  private soil(mesh: THREE.InstancedMesh, geometry: THREE.BufferGeometry, most = MOST, i = mesh.count): void {
    const m = mesh.material;
    if (!GRIME || (m !== this.busPaint && m !== this.busGlass && m !== this.silver && m !== this.clear)) return;
    grimeRoom(geometry, most);
    setGrime(geometry, i, this.dirty.id, this.dirty.back, this.dirty.axles);
  }

  /** A body of the finer trams. `night` 0 … 1 = how far its lights are on; `i` = its place in the tram, `last` = it is the last one. */
  private fine(part: Part, level: TramLevel, i: number, last: boolean, night: number, braking: boolean, display: string, number: string): void {
    const file = tramFile(part);
    const shape = tramShape(file, level);
    const add = (surface: string, g: THREE.BufferGeometry, material: () => THREE.Material, shadow: 'both' | 'receive' | 'none', colour?: THREE.Color): void => {
      const mesh = this.mesh(`${file} ${level} ${surface === 'display' ? `display ${display}` : surface}`, g, material, shadow);
      if (mesh.count >= MOST) return;
      mesh.setMatrixAt(mesh.count, this.m);
      if (colour) mesh.setColorAt(mesh.count, colour);
      this.soil(mesh, g);
      mesh.count++;
    };
    for (const [surface, g] of Object.entries(shape) as [TramSurface, THREE.BufferGeometry][]) {
      if (surface === 'paint') add(surface, g, () => (plain(part.id) ? this.busPaint : this.silver), 'both');
      else if (surface === 'glass') add(surface, g, () => (level === 'far' ? this.busGlass : this.clear!), 'receive');
      else if (surface === 'lamp') add(surface, g, () => this.lamp, 'none', i ? UNLIT : BRIGHT);
      else if (surface === 'tail') add(surface, g, () => this.tail, 'none', last ? (braking ? BRIGHT : this.tails.setScalar((part.id === 'u_rear' ? 1.5 : 0.8) + 0.4 * night)) : DULL);
      // inside: by day in the light that falls in, in the evening as bright as its own lamps make it
      else if (surface === 'room' && night > 0) add('room lit', g, () => this.lamp, 'none', this.windows.setRGB(1, 0.86, 0.66).multiplyScalar(0.35 + 1.15 * night));
      else if (surface === 'room') add(surface, g, () => this.paint, 'receive');
      else if (surface === 'display') add(surface, g, () => this.board(display, plain(part.id)), 'none');
    }
    if (level === 'near' && hasDoors(part) && doorShape('ring')) this.doors(part);
    const arms = armsShape(part.id, level)?.paint;
    if (arms) add('arms', arms, () => this.busPaint, 'both');
    // the fleet number on the face of the first body
    if (i === 0 && level !== 'far' && number && shape.paint) {
      let plate = this.plates.get(file);
      if (plate === undefined) this.plates.set(file, (plate = facePlate(shape.paint, LENGTH[part.id], part.id === 'u_front' ? NUMBER_ON_BUMPER : NUMBER_AT)));
      if (plate) add(`number ${number}`, plate, () => lettering(number, NUMBER_AT.width / NUMBER_AT.height), 'none');
    }
    if (level === 'far' && night > 0 && shape.glass) {
      const key = `${file} far`;
      let lit = this.lit.get(key);
      if (!lit) this.lit.set(key, (lit = litWindows(shape.glass, CAB[part.id] ?? 0)));
      if (part.id.startsWith('u_') && !lit.userData.cab) {
        // its driver sits in the dark, near by as from afar
        lit.userData.cab = true;
        const [p, c] = [lit.getAttribute('position'), lit.getAttribute('color')];
        for (let k = 0; k < p.count; k++) if (p.getZ(k) < -LENGTH[part.id] / 2 + 1.62) c.setXYZ(k, 0.012, 0.014, 0.016);
      }
      add('lit', lit, () => this.lamp, 'none', this.windows.setScalar(night));
    }
  }

  /** The leaves of the doors of a U car as far open as they are, and the rings round its buttons; from `inside` only these. */
  private doors(part: Part, inside = false): void {
    const put = (key: string, g: THREE.BufferGeometry, material: () => THREE.Material, shadow: 'both' | 'receive' | 'none', colour?: THREE.Color): void => {
      const mesh = this.mesh(key, g, material, shadow, MOST_DOORS);
      if (mesh.count >= MOST_DOORS) return;
      mesh.setMatrixAt(mesh.count, this.w);
      if (colour) mesh.setColorAt(mesh.count, colour);
      this.soil(mesh, g, MOST_DOORS);
      mesh.count++;
    };
    const place = (x: number, z: number, turn: number): void => void this.w.makeRotationY(turn).setPosition(x, 0, z).premultiply(this.m);
    for (const d of doorsOf(part)) {
      const about = d.side > 0 ? 0 : Math.PI;
      const swing = d.open * d.open * (3 - 2 * d.open) * LEAF.wide;
      if (!inside) for (const [piece, way] of [['wing_a', -1], ['wing_b', 1]] as const) {
        const { paint, glass } = doorShape(piece)!;
        place(LEAF.out * d.side, d.at + way * LEAF.from * d.side, about + way * swing);
        put(`u ${piece} paint`, paint!, () => this.busPaint, 'both');
        put(`u ${piece} glass`, glass!, () => this.clear!, 'receive');
      }
      for (const way of [-1, 1]) {
        place(inside ? -INSIDE * d.side : 0, d.at + way * BUTTON.beside, about);
        put('u ring', doorShape('ring')!.lamp!, () => this.lamp, 'none', RINGS[d.light]);
      }
    }
  }

  /** Line and destination for the board of a finer tram; one material for each text. */
  private board(text: string, cloth: boolean): THREE.Material {
    const key = `${cloth} ${text}`;
    let m = this.boards.get(key);
    if (!m) this.boards.set(key, (m = new THREE.MeshBasicMaterial({ map: sign(text, cloth) })));
    return m;
  }

  update(stock: readonly Stock[], camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.glass.emissiveIntensity = 0.5 * lampOn(0.4);
    for (const mesh of this.meshes.values()) mesh.count = 0;
    this.stats.bodies = this.stats.meshes = 0;
    this.beams.begin();
    for (const [n, v] of stock.entries()) {
      const night = lampOn(0.2 + 0.5 * seedOf(n));
      v.parts.forEach((part, i) => {
        if (!part.shown) return;
        const road = part.id.startsWith('bus');
        const y = part.y + (road ? this.liftAt(part.x, part.z) : 0);
        if (part.within) {
          if (doorShape('ring') && hasDoors(part)) {
            this.e.set(part.back ? -part.pitch : part.pitch, part.heading + (part.back ? Math.PI : 0), 0);
            this.m.compose(this.p.set(part.x, y, part.z), this.q.setFromEuler(this.e), this.one);
            this.doors(part, true);
          }
          // whoever drives it sees none of its body, but what its lamps throw on the track
          if (night <= 0 || i > 0) return;
          this.e.set(part.back ? -part.pitch : part.pitch, part.heading, 0);
          this.beams.add(this.w.compose(this.p.set(part.x, y, part.z), this.q.setFromEuler(this.e), this.one), -LENGTH[part.id] / 2, night);
          return;
        }
        // a little more than is seen: the shadow of what stands just outside may fall into the picture
        this.sphere.center.set(part.x, y + 2, part.z);
        this.sphere.radius = LENGTH[part.id] / 2 + 8;
        const ahead = this.frustum.intersectsSphere(this.sphere);
        if (!ahead && !inMirrors(part.x, part.z, LENGTH[part.id] / 2, 130)) return;
        this.stats.bodies++;
        this.e.set(part.back ? -part.pitch : part.pitch, part.heading + (part.back ? Math.PI : 0), 0);
        this.m.compose(this.p.set(part.x, y, part.z), this.q.setFromEuler(this.e), this.one);
        const away = this.eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(this.p);
        const seen = away * Math.min(1, Math.tan((camera.fov * Math.PI) / 360) / Math.tan(Math.PI / 6)); // a long lens brings it near
        const far = away > FAR_FROM || !ahead; // only in a mirror: the simple one
        const level: TramLevel | null = MODELS ? (ahead ? tramLevel(part, this.eye) : tramLevel(part, this.eye) && 'far') : null;
        if (level) {
          if (night > 0 && i === 0) this.beams.add(part.back ? this.w.makeRotationY(Math.PI).premultiply(this.m) : this.m, -LENGTH[part.id] / 2, night);
          Object.assign(this.dirty, { id: v.id, back: part.back, axles: part.id.startsWith('u_') ? HIGH : axlesOf(part.id) });
          this.fine(part, level, i, i === v.parts.length - 1, night, v.braking, v.display, numberOf(v, i));
          const next = v.parts[i + 1];
          const fold = foldShape(part.id, level)?.paint;
          if (fold && next?.shown && tramLevel(next, this.eye)) folds(part, next, level, (m) => {
            const mesh = this.mesh(`folds ${part.id.slice(0, 3)} ${level}`, fold, () => this.busPaint, 'both', MOST_FOLDS);
            if (mesh.count >= MOST_FOLDS) return;
            this.soil(mesh, mesh.geometry, MOST_FOLDS);
            mesh.setMatrixAt(mesh.count++, m);
          });
          return;
        }
        // the first bus far off already has the near one built
        if (busWork[part.id] && !this.shapes.has(part.id) && !this.work.has(part.id)) this.work.set(part.id, busWork[part.id]!());
        const simple = busWork[part.id] ? (far || this.work.has(part.id) ? farBuses[part.id] : undefined) : !ahead || seen - LENGTH[part.id] / 2 > RAIL_FAR ? () => SHAPES[part.id](true) : undefined;
        const id = simple ? `${part.id} far` : part.id;
        const shape = this.shapes.get(id) ?? this.make(id, simple ?? SHAPES[part.id]);
        if (night > 0 && i === 0) this.beams.add(part.back ? this.w.makeRotationY(Math.PI).premultiply(this.m) : this.m, -LENGTH[part.id] / 2, night);
        const tail = v.braking ? BRIGHT : this.tails.copy(DIM).lerp(DAY, night);
        Object.assign(this.dirty, { id: v.id, back: part.back, axles: axlesOf(part.id) });
        this.room.copy(BY_DAY).multiplyScalar(Math.max(0.06, 1 - 2 * dark.value)).lerp(BY_NIGHT, night);
        const lamp = i > 0 ? RED : road ? this.heads.copy(DAY).lerp(BRIGHT, night) : BRIGHT;
        for (const [surface, g] of Object.entries(shape) as [Surface, THREE.BufferGeometry][]) this.put(id, surface, g, v.display, surface === 'number' ? numberOf(v, i) : '', lamp, tail);
        if (night > 0 && shiny(id) && shape.glass && !shape.inside) {
          let lit = this.lit.get(id);
          if (!lit) this.lit.set(id, (lit = litWindows(shape.glass, CAB[part.id] ?? 0)));
          const mesh = this.mesh(`${id} lit`, lit, () => this.lamp, 'none');
          if (mesh.count < MOST) {
            mesh.setMatrixAt(mesh.count, this.m);
            mesh.setColorAt(mesh.count++, this.windows.setScalar(night));
          }
        }
      });
    }
    this.build();
    this.beams.end();
    for (const mesh of this.meshes.values()) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      this.stats.meshes++;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
