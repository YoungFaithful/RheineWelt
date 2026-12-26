// Five musicians: figures of the people pack (townspeople, nobody's likeness) with instruments made here.
import * as THREE from 'three';
import type { Figure } from '../../../people/figure';
import type { FigureLibrary } from '../../../people/library';
import { fist, lean, reach } from './limbs';
import type { Rgb } from './light';
import { STAGE } from './plan';
import { Solid } from './solid';

type P = [number, number, number];
const H = STAGE.height;

/** Light on the instruments: from above and before, in the figure's own frame (it faces −z). */
const front = (_x: number, _y: number, _z: number, n: readonly [number, number, number]): Rgb => {
  const k = 0.3 + 0.9 * Math.max(0, -n[2]) + 0.6 * Math.max(0, n[1]);
  return [k, k * 0.72, k * 0.52];
};

/** Body, neck and head along the line from the right hip to the left hand. */
function guitar(body: Rgb, long: number): THREE.BufferGeometry {
  const s = new Solid(front);
  const [a, d]: [P, P] = [[0.17, 1.0, -0.2], [-0.93, 0.33, -0.1]];
  const at = (t: number, up: number, out = 0): P => [a[0] + d[0] * t - 0.33 * up, a[1] + d[1] * t + 0.94 * up, a[2] + d[2] * t - out];
  // outline of the body: a plain one with two horns
  const line: [number, number][] = [[-0.24, 0.08], [-0.16, 0.18], [-0.04, 0.17], [0.05, 0.12], [0.18, 0.19], [0.15, 0.07], [0.15, -0.06], [0.16, -0.16], [0.03, -0.12], [-0.06, -0.18], [-0.18, -0.19], [-0.25, -0.08]];
  line.forEach(([t, u], i) => {
    const [t1, u1] = line[(i + 1) % line.length]!;
    s.tri(at(-0.04, 0, 0.03), at(t, u, 0.03), at(t1, u1, 0.03), body);
    s.tri(at(-0.04, 0, 0.03), at(t1, u1, 0.03), at(t, u, 0.03), body);
    s.quad(at(t, u, 0.03), at(t, u, -0.03), at(t1, u1, -0.03), at(t1, u1, 0.03), body);
    s.quad(at(t1, u1, 0.03), at(t1, u1, -0.03), at(t, u, -0.03), at(t, u, 0.03), body);
  });
  s.bar(at(0.1, 0, 0.04), at(long, 0, 0.03), 0.032, [0.25, 0.13, 0.06], 4);
  s.bar(at(long, 0, 0.03), at(long + 0.18, 0.02, 0.02), 0.055, body, 4, 0.045, true);
  s.bar(at(-0.2, 0.05, 0), [-0.12, 1.5, -0.1], 0.02, [0.03, 0.03, 0.03], 3);
  return s.geometry();
}

function stand(y: number): THREE.BufferGeometry {
  const s = new Solid(front);
  const steel: Rgb = [0.4, 0.4, 0.42];
  s.bar([0, 0, 0], [0, y, 0], 0.014, steel, 4);
  s.bar([0, 0, 0], [0, 0.03, 0], 0.17, [0.05, 0.05, 0.05], 8, 0.15, true);
  s.bar([0, y, 0], [0, y + 0.06, 0.14], 0.025, [0.06, 0.06, 0.06], 6, 0.035, true);
  return s.geometry();
}

function mic(): THREE.BufferGeometry {
  const s = new Solid(front);
  s.bar([0.12, 1.55, -0.33], [0.04, 1.61, -0.24], 0.016, [0.05, 0.05, 0.05], 6, 0.022, true);
  s.bar([0.04, 1.61, -0.24], [0.015, 1.63, -0.21], 0.032, [0.4, 0.4, 0.42], 8, 0.028, true);
  return s.geometry();
}

function drums(): THREE.BufferGeometry {
  const s = new Solid((x, y, z, n) => front(x, y, z, [n[0], n[1], -n[2]]));
  const shell: Rgb = [0.55, 0.04, 0.04];
  const skin: Rgb = [0.75, 0.73, 0.7];
  const drum = (a: P, b: P, r: number): void => {
    s.bar(a, b, r, shell, 16, r);
    s.bar(b, [b[0] + (b[0] - a[0]) * 0.02, b[1] + (b[1] - a[1]) * 0.02, b[2] + (b[2] - a[2]) * 0.02], r * 1.02, skin, 16, r * 0.98, true);
  };
  drum([0, 0.32, 0.55], [0, 0.32, 1.05], 0.32);
  drum([-0.25, 0.72, 0.62], [-0.23, 0.98, 0.55], 0.17);
  drum([0.2, 0.72, 0.62], [0.18, 0.98, 0.55], 0.18);
  drum([0.62, 0.2, 0.2], [0.62, 0.66, 0.18], 0.24);
  drum([-0.42, 0.55, 0.18], [-0.42, 0.7, 0.18], 0.19);
  for (const [x, y, z, r] of [[-0.75, 0.95, 0.35, 0.2], [-0.65, 1.4, 0.75, 0.27], [0.55, 1.42, 0.75, 0.28], [0.95, 1.2, 0.35, 0.3]] as const) {
    s.bar([x, 0, z], [x, y, z], 0.014, [0.4, 0.4, 0.4], 4);
    s.bar([x, y, z], [x, y + 0.03, z + 0.01], r, [0.75, 0.52, 0.16], 16, 0.03, true);
    s.bar([x, y + 0.001, z], [x, y - 0.01, z], r, [0.6, 0.42, 0.13], 16, 0.03, true);
  }
  s.bar([0, 0, -0.02], [0, 0.5, -0.02], 0.16, [0.03, 0.03, 0.03], 10, 0.17, true);
  return s.geometry();
}

type Part = 'singer' | 'guitar' | 'bass' | 'drums';
interface Player {
  part: Part;
  look: string;
  at: P;
  /** Turned from facing the crowd, radians. */
  turn: number;
  body?: Rgb;
}
export const PLAYERS: readonly Player[] = [
  { part: 'singer', look: 'man_jacket', at: [0, H, STAGE.walk.end + 1.6], turn: 0.05 },
  { part: 'guitar', look: 'man_denim', at: [-6.5, H, -41.2], turn: -0.2, body: [0.72, 0.68, 0.6] },
  { part: 'guitar', look: 'man_vest', at: [6.8, H, -41], turn: 0.25, body: [0.45, 0.03, 0.03] },
  { part: 'bass', look: 'man_sweater', at: [11.8, H, -42], turn: 0.3, body: [0.03, 0.03, 0.035] },
  { part: 'drums', look: 'man_worker', at: [0, H + 1, -52], turn: 0 },
];

/** Wrist of the hand with the microphone. */
const MIC: P = [0.13, 1.53, -0.27];

/** Lays the pose of a musician over his figure. `beat`: beats since the start. */
export function strike(root: THREE.Object3D, part: Part, beat: number): void {
  const wave = (n: number, by = 0): number => Math.sin((beat * n + by) * 2 * Math.PI);
  if (part === 'singer') {
    lean(root, 'Spine', [1, 0, 0], 0.12 + 0.05 * wave(0.5));
    reach(root, 'R', MIC, [0.75, -0.65, -0.1]);
    // a closed fist over a bent elbow, forearm upright: never a straight arm with a flat hand, that is another sign
    reach(root, 'L', [-0.4 + 0.03 * wave(0.25), 1.82 + 0.06 * wave(1), -0.14], [-1, -0.5, 0]);
    fist(root, 'L');
    fist(root, 'R');
  } else if (part === 'drums') {
    const hit = (by: number): number => Math.max(0, wave(1, by));
    reach(root, 'R', [0.2 - 0.3 * hit(0.5), 0.92 + 0.42 * hit(0), -0.42], [1, -0.4, 0.2]);
    reach(root, 'L', [-0.36, 0.86 + 0.36 * hit(0.5), -0.36], [-1, -0.4, 0.2]);
  } else {
    lean(root, 'Spine', [1, 0, 0], 0.1 + 0.08 * wave(0.5));
    reach(root, 'L', [part === 'bass' ? -0.66 : -0.55, part === 'bass' ? 1.3 : 1.26, -0.3], [-0.5, -1, 0.1]);
    reach(root, 'R', [0.16 + 0.02 * wave(2), 1.0 + 0.07 * wave(2), -0.27], [0.9, -0.3, 0.5]);
  }
}

/** A variant nobody else asks for, with the clothes as in the file: so the band has materials of its own. */
const OWN = 400;
/** How much of the lamps' light they get: over the night's light in which they stand like everybody. */
const SPOT = { singer: [30, 29, 29], others: [9, 6.6, 5.2] } as const;

export class Band {
  private lit = new WeakSet<THREE.Material>();
  readonly group = new THREE.Group();
  readonly figures: { figure: Figure; player: Player }[] = [];
  private beat = 0;

  constructor(material: THREE.Material, library: FigureLibrary) {
    this.group.name = 'concert band';
    const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, at: P = [0, 0, 0], turn = 0): void => {
      const mesh = new THREE.Mesh(g, material);
      mesh.userData.shadow = 'none';
      mesh.position.set(...at);
      mesh.rotation.y = turn;
      parent.add(mesh);
    };
    for (const player of PLAYERS) {
      // the crowd is towards +z, figures face −z
      const own = new THREE.Group();
      own.position.set(...player.at);
      own.rotation.y = Math.PI + player.turn;
      this.group.add(own);
      if (player.part === 'singer') add(own, mic());
      if (player.body) add(own, guitar(player.body, player.part === 'bass' ? 0.98 : 0.8));
      if (player.part === 'guitar' || player.part === 'bass') add(this.group, stand(1.5), [player.at[0] * 1.03, H, player.at[2] + 0.75]);
      if (player.part === 'drums') add(this.group, drums(), [player.at[0], player.at[1], player.at[2] + 0.1]);
      const figure = library.make(player.look, { size: 1, variant: OWN });
      if (!figure) continue;
      figure.lifted = true;
      figure.over = () => strike(figure.root, player.part, this.beat);
      if (player.part === 'drums') figure.play('sit');
      this.figures.push({ figure, player });
    }
  }

  /** Figures stand in the world and not in the hall's frame: the library measures their distance by their own place. */
  place(scene: THREE.Object3D, frame: THREE.Matrix4, turn: number): void {
    for (const { figure, player } of this.figures) {
      figure.root.position.set(...player.at).applyMatrix4(frame);
      figure.root.rotation.y = turn + Math.PI + player.turn;
      scene.add(figure.root);
    }
  }

  /** Tests and pictures: everybody at the same moment of what he does. */
  still(): void {
    this.figures.forEach(({ figure, player }, i) => figure.play(player.part === 'drums' ? 'sit' : 'idle', { at: i * 0.7, fade: 0 }));
  }

  update(dt: number, beat: number): void {
    this.beat = beat;
    for (const { figure, player } of this.figures) {
      figure.update(dt);
      figure.root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m?.isMeshStandardMaterial || this.lit.has(m)) return; // the materials are the band's own (OWN)
        this.lit.add(m);
        const [r, g, b] = player.part === 'singer' ? SPOT.singer : SPOT.others;
        m.color.setRGB(r, g, b);
      });
    }
  }

  show(on: boolean): void {
    for (const { figure } of this.figures) figure.root.visible = on;
  }
}
