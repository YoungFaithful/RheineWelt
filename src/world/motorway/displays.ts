// The electronic signs over the motorways: a panel over every lane with a limit, and a wide one for a warning.
// What they show is data: `set` puts a limit up, the weather lowers it by itself, `onLimit` tells the traffic.
import * as THREE from 'three';

/** As baked (`displays` in `{path}/{tile}.json`). `line`, `from`, `to`: the piece of carriageway it speaks for, as in the alignment. */
export interface DisplayGantry {
  id: string;
  line: number;
  from: number;
  to: number;
  /** What it shows when nothing is the matter; null = dark. */
  limit: number | null;
  /** Turn of its faces, as for signs. */
  r: number;
  /** Middle of the panel over each lane, from the left. */
  lanes: [number, number, number][];
  board: [number, number, number];
}

export type Warning = 'STAU' | 'NEBEL' | 'REGEN' | 'GLÄTTE' | 'UNFALL' | 'BAUSTELLE';
export interface Shown {
  limit: number | null;
  warning: Warning | null;
}
/** What of a weather report counts (src/world/weather/index.ts). */
export interface Air {
  rain: number;
  snow: number;
  snowCover: number;
  /** Metres. */
  visibility: number;
}

/** What the weather asks for; the lower of this and the gantry's own limit is shown. */
export function forAir(a: Air): Shown {
  if (a.visibility < 220) return { limit: 60, warning: 'NEBEL' };
  if (a.snow > 0.2 || a.snowCover > 0.35) return { limit: 80, warning: 'GLÄTTE' };
  if (a.rain > 0.6) return { limit: 80, warning: 'REGEN' };
  if (a.rain > 0.25) return { limit: 100, warning: 'REGEN' };
  return { limit: null, warning: null };
}

const LIMITS = [40, 50, 60, 70, 80, 90, 100, 110, 120, 130];
const WARNINGS: Warning[] = ['STAU', 'NEBEL', 'REGEN', 'GLÄTTE', 'UNFALL', 'BAUSTELLE'];
const PANEL = 1.25;
const BOARD: [number, number] = [3.2, 0.8];
const CELL = 128;
const DOTS = 32;
/** Metres up to which the lights are drawn. */
const FAR = 900;

type Rect = [number, number, number, number];
/** The arrow of a roadworks trailer: the two cells after the limits. */
const ARROW: Rect = [2 / 8, 1 / 4, 4 / 8, 2 / 4];
const DARK: Rect = [0.99, 0.49, 0.99, 0.49];
const cell = (i: number): Rect => [(i % 8) / 8, Math.floor(i / 8) / 4, ((i % 8) + 1) / 8, (Math.floor(i / 8) + 1) / 4];
const wide = (i: number): Rect => [((i % 2) * 4) / 8, (2 + Math.floor(i / 2) * 0.5) / 4, ((i % 2) * 4 + 4) / 8, (2.5 + Math.floor(i / 2) * 0.5) / 4];

/** One picture with all that can light up, drawn as rows of lamps: ten limits, then six warnings with a triangle. */
function lamps(): THREE.Texture {
  const [small, large] = [document.createElement('canvas'), document.createElement('canvas')];
  [small.width, small.height, large.width, large.height] = [DOTS * 8, DOTS * 4, CELL * 8, CELL * 4];
  const s = small.getContext('2d', { willReadFrequently: true })!;
  const l = large.getContext('2d')!;
  s.textAlign = 'center';
  s.textBaseline = 'middle';
  LIMITS.forEach((v, i) => {
    const [x, y] = [(i % 8) * DOTS + DOTS / 2, Math.floor(i / 8) * DOTS + DOTS / 2];
    s.strokeStyle = '#ff2a1a';
    s.lineWidth = 2.6;
    s.beginPath();
    s.arc(x, y, 13.6, 0, 7);
    s.stroke();
    s.fillStyle = '#fff';
    s.font = `bold ${v < 100 ? 17 : 13}px D-DIN, Arial, sans-serif`;
    s.fillText(String(v), x, y + 1, 22);
  });
  s.strokeStyle = '#ffb020'; // two cells wide, half as high: an arrow to the left
  s.lineWidth = 4;
  s.beginPath();
  s.moveTo(2 * DOTS + 58, DOTS + 16);
  s.lineTo(2 * DOTS + 8, DOTS + 16);
  s.moveTo(2 * DOTS + 20, DOTS + 4);
  s.lineTo(2 * DOTS + 7, DOTS + 16);
  s.lineTo(2 * DOTS + 20, DOTS + 28);
  s.stroke();
  WARNINGS.forEach((t, i) => {
    const [x, y] = [(i % 2) * 4 * DOTS, 2 * DOTS + Math.floor(i / 2) * (DOTS / 2)];
    s.strokeStyle = '#ff2a1a';
    s.lineWidth = 2;
    s.beginPath();
    s.moveTo(x + 4, y + 13.5);
    s.lineTo(x + 20, y + 13.5);
    s.lineTo(x + 12, y + 1.5);
    s.closePath();
    s.stroke();
    s.fillStyle = '#ffd890';
    s.font = 'bold 13px D-DIN, Arial, sans-serif';
    s.fillText(t, x + 74, y + 8.5, 100);
  });
  const d = s.getImageData(0, 0, small.width, small.height).data;
  l.fillStyle = '#000';
  l.fillRect(0, 0, large.width, large.height);
  const step = CELL / DOTS;
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const k = (y * small.width + x) * 4;
      if (d[k + 3]! < 110) continue;
      l.fillStyle = `rgb(${d[k]},${d[k + 1]},${d[k + 2]})`;
      l.beginPath();
      l.arc((x + 0.5) * step, (y + 0.5) * step, step * 0.44, 0, 7);
      l.fill();
    }
  }
  const t = new THREE.CanvasTexture(large);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One metre square, front to −z, its picture beginning at the top left as seen from there. */
function face(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0.5, 0.5, 0, -0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return g;
}

interface Drawn {
  gantries: DisplayGantry[];
  group: THREE.Group;
  lit: THREE.InstancedMesh;
  rects: THREE.InstancedBufferAttribute;
}

export class MotorwayDisplays {
  readonly group = new THREE.Group();
  /** Called whenever a gantry that is there shows another limit, and when one appears or goes (`null`). */
  readonly onLimit: ((g: DisplayGantry, limit: number | null) => void)[] = [];
  private tiles = new Map<string, Drawn>();
  private byHand = new Map<string, Shown>();
  private air: Shown = { limit: null, warning: null };
  private told = new Map<string, number | null>();
  /** Lit arrows of roadworks by square; they blink together. */
  private arrows = new Map<string, { lit: THREE.InstancedMesh; rects: THREE.InstancedBufferAttribute; group: THREE.Group }>();
  private on = true;
  private look: { box: THREE.BufferGeometry; face: THREE.BufferGeometry; housing: THREE.Material; light: THREE.MeshBasicMaterial } | null = null;

  constructor() {
    this.group.name = 'motorway displays';
  }

  /** Puts a limit and a warning up at one gantry; `limit` undefined = back to what weather and stretch ask for. */
  set(id: string, limit: number | null | undefined, warning: Warning | null = null): void {
    if (limit === undefined) this.byHand.delete(id);
    else this.byHand.set(id, { limit: limit === null ? null : nearest(limit), warning });
    this.refresh();
  }

  /** The weather as it is now; cheap to call often. */
  weather(a: Air): void {
    const next = forAir(a);
    if (next.limit === this.air.limit && next.warning === this.air.warning) return;
    this.air = next;
    this.refresh();
  }

  shown(g: DisplayGantry): Shown {
    const hand = this.byHand.get(g.id);
    if (hand) return hand;
    const all = [g.limit, this.air.limit].filter((v) => v !== null);
    return { limit: all.length ? Math.min(...all) : null, warning: this.air.warning };
  }

  /** The gantries of the squares that are there. */
  list(): (DisplayGantry & Shown)[] {
    return [...this.tiles.values()].flatMap((t) => t.gantries.map((g) => ({ ...g, ...this.shown(g) })));
  }

  bring(tile: string, gantries: DisplayGantry[], arrows: [number, number, number, number][] = []): void {
    this.drop(tile);
    if (arrows.length) this.bringArrows(tile, arrows);
    if (!gantries.length) return;
    const look = (this.look ??= this.makeLook());
    const n = gantries.reduce((a, g) => a + g.lanes.length + 1, 0);
    const boxes = new THREE.InstancedMesh(look.box, look.housing, n);
    const geometry = look.face.clone();
    const rects = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    geometry.setAttribute('iRect', rects);
    const lit = new THREE.InstancedMesh(geometry, look.light, n);
    let i = 0;
    const [m, q, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
    for (const g of gantries) {
      q.setFromAxisAngle(up, g.r);
      const front = new THREE.Vector3(0, 0, -0.16).applyQuaternion(q);
      for (const [k, p] of [...g.lanes, g.board].entries()) {
        const [w, h] = k < g.lanes.length ? [PANEL, PANEL] : BOARD;
        const at = new THREE.Vector3(...p);
        boxes.setMatrixAt(i, m.compose(at, q, new THREE.Vector3(w + 0.12, h + 0.12, 0.3)));
        lit.setMatrixAt(i++, m.compose(at.add(front), q, new THREE.Vector3(w, h, 1)));
      }
    }
    const group = new THREE.Group();
    group.add(boxes, lit);
    boxes.computeBoundingSphere();
    lit.computeBoundingSphere();
    this.tiles.set(tile, { gantries, group, lit, rects });
    this.group.add(group);
    this.refresh();
  }

  private bringArrows(tile: string, arrows: [number, number, number, number][]): void {
    const look = (this.look ??= this.makeLook());
    const geometry = look.face.clone();
    const rects = new THREE.InstancedBufferAttribute(new Float32Array(arrows.length * 4), 4);
    geometry.setAttribute('iRect', rects);
    const [boxes, lit] = [new THREE.InstancedMesh(look.box, look.housing, arrows.length), new THREE.InstancedMesh(geometry, look.light, arrows.length)];
    const [m, q, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0)];
    arrows.forEach(([x, y, z, r], i) => {
      q.setFromAxisAngle(up, r);
      boxes.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(2.6, 1.4, 0.12)));
      lit.setMatrixAt(i, m.compose(new THREE.Vector3(0, 0, -0.07).applyQuaternion(q).add(new THREE.Vector3(x, y, z)), q, new THREE.Vector3(2.5, 1.25, 1)));
      rects.setXYZW(i, ...ARROW);
    });
    const group = new THREE.Group().add(boxes, lit);
    boxes.computeBoundingSphere();
    lit.computeBoundingSphere();
    this.arrows.set(tile, { lit, rects, group });
    this.group.add(group);
  }

  drop(tile: string): void {
    const a = this.arrows.get(tile);
    if (a) {
      this.arrows.delete(tile);
      this.group.remove(a.group);
      a.lit.geometry.dispose();
      for (const o of a.group.children) (o as THREE.InstancedMesh).dispose();
    }
    const t = this.tiles.get(tile);
    if (!t) return;
    this.tiles.delete(tile);
    this.group.remove(t.group);
    t.lit.geometry.dispose();
    for (const o of t.group.children) (o as THREE.InstancedMesh).dispose();
    for (const g of t.gantries) {
      this.told.delete(g.id);
      for (const f of this.onLimit) f(g, null);
    }
  }

  update(camera: THREE.Camera): void {
    const on = performance.now() % 1200 < 700;
    if (on !== this.on) {
      this.on = on;
      for (const a of this.arrows.values()) {
        for (let i = 0; i < a.rects.count; i++) a.rects.setXYZW(i, ...(on ? ARROW : DARK));
        a.rects.needsUpdate = true;
      }
    }
    for (const t of this.tiles.values()) {
      const s = t.lit.boundingSphere!;
      t.group.visible = camera.position.distanceTo(s.center) - s.radius < FAR;
    }
  }

  private refresh(): void {
    for (const t of this.tiles.values()) {
      let i = 0;
      for (const g of t.gantries) {
        const { limit, warning } = this.shown(g);
        const lane = limit === null ? DARK : cell(LIMITS.indexOf(nearest(limit)));
        for (let k = 0; k < g.lanes.length; k++) t.rects.setXYZW(i++, ...lane);
        t.rects.setXYZW(i++, ...(warning ? wide(WARNINGS.indexOf(warning)) : DARK));
        if (this.told.get(g.id) === limit) continue;
        this.told.set(g.id, limit);
        for (const f of this.onLimit) f(g, limit);
      }
      t.rects.needsUpdate = true;
    }
  }

  private makeLook(): NonNullable<MotorwayDisplays['look']> {
    const light = new THREE.MeshBasicMaterial({ map: lamps(), toneMapped: false });
    light.name = 'motorway display';
    light.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iRect;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = mix(iRect.xy, iRect.zw, uv);');
    };
    light.customProgramCacheKey = () => 'motorway-display';
    const housing = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.2 });
    housing.name = 'motorway display housing';
    return { box: new THREE.BoxGeometry(1, 1, 1), face: face(), housing, light };
  }
}

/** The limit the panels can show that comes nearest. */
const nearest = (v: number): number => LIMITS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
