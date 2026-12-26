// The white lady of the castle tower (switch `ghost`, event part `ghost`): on some nights a pale figure stands behind a window
// of the tower or walks along its gallery, for seconds, and is gone when somebody comes close. The tower itself stays as
// it is: she is a picture right behind its panes, so frames and arches stand before her. When and where: rules.ts.
import * as THREE from 'three';
import def from '@region/content/ghost/lady.json';
import type { EventPart, EventRun } from '../../calendar';
import { WayIn } from '../way-in';
import type { EventContext } from '..';
import { Apparition, type Glimpse, type Opening } from './rules';

/** Metres: how large she is, and how strongly she shines at most. */
const TALL = 1.75;
const WIDE = 0.95;
const SHINE = 1;
const OPENINGS = def.openings as (Opening & { r: number; side: number })[];

/** A veiled woman, drawn soft: no face, only shadows where one would be. */
function picture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  [c.width, c.height] = [128, 256];
  const g = c.getContext('2d')!;
  const soft = (x: number, y: number, rx: number, ry: number, a: number, dark = false): void => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const f = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    const rgb = dark ? '0,0,0' : '255,255,255';
    f.addColorStop(0, `rgba(${rgb},${a})`);
    f.addColorStop(0.55, `rgba(${rgb},${a * 0.62})`);
    f.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = f;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  g.fillStyle = '#000';
  g.fillRect(0, 0, 128, 256);
  // the gown falls wide and fades out before it ends
  for (let y = 78; y < 246; y += 5) soft(64 + Math.sin(y * 0.05) * 2, y, 19 + (y - 78) * 0.15, 15, 0.34 * (1 - Math.max(0, y - 170) / 90));
  soft(64, 92, 28, 26, 0.75);
  // folded hands, veil, head
  soft(64, 122, 11, 9, 0.5);
  for (const e of [-1, 1]) soft(64 + e * 15, 74, 11, 42, 0.42);
  soft(64, 42, 17, 23, 0.95);
  soft(64, 30, 21, 17, 0.4);
  for (const e of [-1, 1]) soft(64 + e * 6, 42, 4.5, 4, 0.55, true);
  soft(64, 54, 5, 3.5, 0.3, true);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Ghost implements EventPart {
  private readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly way: WayIn;
  private lady: Apparition | null = null;
  private now: Glimpse | null = null;
  /** Only for pictures: she stays there. */
  private held: Glimpse | null = null;
  private day = '';

  constructor(private c: EventContext) {
    const material = new THREE.MeshBasicMaterial({ map: picture(), color: new THREE.Color(1.5, 1.75, 1.95), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: true });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(WIDE, TALL), material);
    this.mesh.name = 'white lady';
    this.mesh.userData.shadow = 'none';
    // drawn from the start, far below, so that its shader is there
    this.mesh.frustumCulled = false;
    this.rest();
    c.scene.add(this.mesh);
    this.way = new WayIn(c, def.event, def.name, { x: def.start[0]!, z: def.start[1]! });
    c.actions.push((key) => {
      const p = c.player.getPosition();
      return this.day || c.player.mode !== 'foot' || Math.hypot(p.x - def.start[0]!, p.z - def.start[1]!) > 5 ? null : this.way.offer(key);
    });
  }

  begin(run: EventRun): void {
    this.day = run.day;
    const [y, m, d] = run.day.split('-').map(Number) as [number, number, number];
    this.lady = new Apparition(OPENINGS, y * 372 + m * 31 + d);
  }

  update(dt: number, run: EventRun): void {
    if (!this.lady) return;
    const eye = this.c.camera.position;
    const [dx, dz] = [eye.x - def.tower[0]!, eye.z - def.tower[1]!];
    const dark = run.phase === 'on' && this.c.world.night.value > 0.5;
    this.now = this.lady.step(dt, (Math.atan2(dz, dx) * 180) / Math.PI, Math.hypot(dx, dz), dark);
    // the card comes with the first sight of her
    this.way.update(dt, run, !!this.now && this.now.strength > 0.6, '');
    this.show(this.held ?? this.now);
  }

  private show(g: Glimpse | null): void {
    if (!g) return this.rest();
    const o = g.opening as (typeof OPENINGS)[number];
    // beside the bar in the middle of a window; in the gallery she passes behind the pillars
    const along = o.side + g.drift;
    const a = (o.deg * Math.PI) / 180;
    const [c, n] = [Math.cos(a), Math.sin(a)];
    this.mesh.position.set(def.tower[0]! + c * o.r + n * along, o.y + 0.02 * Math.sin(g.drift * 7), def.tower[1]! + n * o.r - c * along);
    this.mesh.rotation.y = Math.PI / 2 - (o.deg * Math.PI) / 180;
    this.mesh.material.opacity = g.strength * SHINE;
  }
  private rest(): void {
    this.mesh.position.y = -900;
    this.mesh.material.opacity = 0;
  }

  end(): void {
    this.way.end();
    this.lady = null;
    this.now = null;
    this.day = '';
    this.rest();
  }

  /** For pictures: she stays at opening `i`; null lets her go. */
  hold(i: number | null, drift = 0): void {
    this.held = i === null ? null : { opening: OPENINGS[i]!, strength: 1, drift };
  }
  state(): { seen: boolean; strength: number; openings: number } {
    return { seen: !!this.now, strength: this.now?.strength ?? 0, openings: OPENINGS.length };
  }
}
