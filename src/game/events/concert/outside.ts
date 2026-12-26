// Before the arena: people come from the tram and the car parks, queue at the gates and go in; barriers, signs over the
// doors, stalls. Where all this stands: `front` in content/concert/hall.json, in metres along the wall and out from it.
import * as THREE from 'three';
import hall from '@region/content/concert/hall.json';
import type { Figure } from '../../../people/figure';
import type { FigureLibrary } from '../../../people/library';
import type { Markets } from '../../../world/market';
import type { Kind, MarketPlace } from '../../../world/market/plan';
import { NIGHT_EXPOSURE, dark } from '../../../world/night/dark';
import type { Paints } from './paints';
import { random } from './plan';
import { GATES, OUT, headingOf, onFront } from './place';
import { Queue } from './queue';
import { texture } from './screens';
import { Solid } from './solid';

/** People on each of the ways. */
const EACH = 9;
/** Nobody appears closer than this to the player. */
const UNSEEN = 30;

export const STALLS: MarketPlace = {
  id: hall.id, name: 'Arena', style: 'wood', strings: [],
  huts: hall.front.stalls.map((s) => ({ ...onFront(s.t, s.n), to: OUT.to, w: s.w, kind: s.kind as Kind })),
  tables: hall.front.tables.flatMap(([t, n]) => {
    const p = onFront(t!, n!);
    return [p.x, p.z];
  }),
};

function sign(): THREE.Texture {
  const c = document.createElement('canvas');
  [c.width, c.height] = [512, 96];
  const p = c.getContext('2d')!;
  p.fillStyle = '#0c0c0e';
  p.fillRect(0, 0, 512, 96);
  p.fillStyle = '#f3e9d6';
  p.font = '600 66px "Barlow Semi Condensed", sans-serif';
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  p.fillText('EINLASS', 256, 52);
  return texture(c);
}

export class Outside {
  private group = new THREE.Group();
  private ways: { queue: Queue; people: Figure[] }[] = [];
  private print: THREE.MeshBasicMaterial | null = null;
  private flat: THREE.MeshBasicMaterial;
  private takeStalls: (() => void) | null = null;
  private built = false;

  constructor(private scene: THREE.Scene, private library: FigureLibrary, paints: Paints, private standAt: (x: number, z: number) => number | null, private markets: () => Markets | null) {
    this.group.name = 'concert gates';
    this.flat = paints.flat.clone(); // same shader, its own brightness
    this.print = paints.printed();
  }

  get stands(): boolean {
    return this.built;
  }

  /** False while the ground is not there yet. */
  build(): boolean {
    if (this.built) return true;
    const ground = GATES.map((g) => this.standAt(g.x, g.z));
    if (ground.some((y) => y === null) || hall.front.ways.flat().some(([t, n]) => {
      const p = onFront(t!, n!);
      return this.standAt(p.x, p.z) === null;
    })) return false;
    this.built = true;
    const s = new Solid(() => [1, 1, 1]);
    const steel: [number, number, number] = [0.022, 0.022, 0.024];
    const signs: number[] = [];
    for (const g of GATES) {
      // a lane to every door between two barriers
      for (const side of [-0.75, 0.75]) {
        const posts = [2, 3.6, 5.2, 6.8, 8.4].map((n) => {
          const p = onFront(g.t + side, n);
          return [p.x, this.standAt(p.x, p.z) ?? ground[0]!, p.z] as [number, number, number];
        });
        posts.forEach((p, i) => {
          s.bar(p, [p[0], p[1] + 1.05, p[2]], 0.025, steel, 4);
          const q = posts[i + 1];
          if (q) for (const h of [0.45, 1.05]) s.bar([p[0], p[1] + h, p[2]], [q[0], q[1] + h, q[2]], 0.02, steel, 3);
        });
      }
      const y = this.standAt(g.x, g.z)! + 3.1;
      const [a, b] = [onFront(g.t - 1.9, 0.62), onFront(g.t + 1.9, 0.62)];
      // a plate behind it, or whoever stands under it reads it the wrong way round
      const [c, d] = [onFront(g.t - 1.9, 0.55), onFront(g.t + 1.9, 0.55)];
      s.quad([c.x, y, c.z], [d.x, y, d.z], [d.x, y + 0.71, d.z], [c.x, y + 0.71, c.z], steel);
      signs.push(a.x, y, a.z, b.x, y, b.z, b.x, y + 0.71, b.z, a.x, y, a.z, b.x, y + 0.71, b.z, a.x, y + 0.71, a.z);
    }
    const board = new THREE.BufferGeometry();
    board.setAttribute('position', new THREE.Float32BufferAttribute(signs, 3));
    board.setAttribute('color', new THREE.Float32BufferAttribute(signs.map(() => 1), 3));
    board.setAttribute('uv', new THREE.Float32BufferAttribute(GATES.flatMap(() => [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), 2));
    this.print!.map = sign();
    for (const mesh of [new THREE.Mesh(s.geometry(), this.flat), new THREE.Mesh(board, this.print!)]) {
      mesh.userData.shadow = 'none';
      mesh.name = 'concert gates';
      this.group.add(mesh);
    }
    this.scene.add(this.group);
    const next = random(hall.seed + 3);
    hall.front.ways.forEach((way) => {
      const pace = Array.from({ length: EACH }, () => 1.15 + next() * 0.45);
      const queue = new Queue(way.map(([t, n]) => onFront(t!, n!)), EACH, (who) => pace[who]!);
      const people: Figure[] = [];
      for (let i = 0; i < EACH; i++) {
        const f = this.library.make(hall.guests[Math.floor(next() * hall.guests.length)]!, { variant: Math.floor(next() * 5), size: 0.95 + next() * 0.1 });
        if (!f) continue;
        f.reach = 130;
        people.push(f);
        this.scene.add(f.root);
      }
      if (people.length === EACH) this.ways.push({ queue, people });
    });
    this.takeStalls = this.markets()?.guest(STALLS) ?? null;
    return true;
  }

  update(dt: number, me: { x: number; z: number }): void {
    if (!this.built) return;
    const open = 1 + (NIGHT_EXPOSURE - 1) * dark.open;
    this.flat.color.setScalar(NIGHT_EXPOSURE / open);
    this.print!.color.setScalar((NIGHT_EXPOSURE / open) * 0.8);
    for (const { queue, people } of this.ways) {
      const start = queue.place(people.length - 1);
      const watched = queue.at[people.length - 1]! <= 0 && Math.hypot(start.x - me.x, start.z - me.z) < UNSEEN;
      queue.step(dt);
      queue.who.forEach((who, i) => {
        const f = people[who]!;
        const p = queue.place(i);
        f.root.visible = queue.at[i]! > 0 && !(watched && i === people.length - 1);
        f.root.position.set(p.x, this.standAt(p.x, p.z) ?? f.root.position.y, p.z);
        const by = headingOf(p.dx, p.dz) - f.root.rotation.y;
        f.root.rotation.y += Math.atan2(Math.sin(by), Math.cos(by)) * Math.min(1, dt * 5);
        f.move(queue.speed[i]!);
        f.update(dt);
      });
    }
  }

  strike(): void {
    if (!this.built) return;
    this.built = false;
    this.takeStalls?.();
    this.takeStalls = null;
    for (const { people } of this.ways) for (const f of people) this.library.remove(f);
    this.ways = [];
    for (const mesh of [...this.group.children] as THREE.Mesh[]) {
      mesh.geometry.dispose();
      mesh.removeFromParent();
    }
    this.print!.map?.dispose();
    this.group.removeFromParent();
  }

  state(): Record<string, unknown> {
    return { stands: this.built, people: this.ways.flatMap((w) => w.queue.at.map((s) => Math.round(s * 10) / 10)) };
  }
}
