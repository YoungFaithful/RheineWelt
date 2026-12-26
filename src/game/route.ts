// The way to the goal: soft arrows lying on the road, from the player to the goal. The way itself
// comes from src/world/routing/navigation.ts, the same one the maps show.
import * as THREE from 'three';
import { apart, type XZ } from '../core/coords';
import { GUIDE } from '../core/guide-colours';
import { painted } from '../core/shapes';
import type { GroundAt, PlayerMode, RoutePart, RouteResult, Vec3 } from '../core/types';
import type { Plan } from '../world/routing/navigation';
import type { RouteTrack } from '../world/routing/track';
import { dark } from '../world/night/dark';
import { unlit } from '../world/night/unlit';

/** Metres above the ground; the depth offset of the material does the rest far away. */
const LIFT = 0.06;
const GRID = 4; // every arrow is a small cloth of 4 × 4 cells that follows the ground
/** Small and close where one walks, large where one drives. */
const STYLE = {
  car: { size: 2.6, spacing: 7, ahead: 5 },
  foot: { size: 1.1, spacing: 3.5, ahead: 1.5 },
} as const satisfies Record<PlayerMode, unknown>;
/** On the course of a race: closer in bends, larger and wider apart on the motorway. */
const COURSE = { town: { size: 2.6, spacing: 7 }, motorway: { size: 3.8, spacing: 13 }, bend: 4.5, turn: 0.2 };

/** The course of a race: its arrows run on past the next point and round the bends. */
export interface CourseArrows {
  track: RouteTrack;
  /** Metres along it. */
  progress: number;
  wide: boolean;
}
const styleOf = (p: RoutePart) => STYLE[p.profile === 'walk' ? 'foot' : 'car'];
/** Over open ground longer than this there are no arrows. */
const ACROSS = 60;
/** Metres of the way that carry arrows, from the player on (they fade out at 220), and when that much is left there are new ones. */
const SHOWN = 500;
const LEFT = 300;
/** This close to the goal the beacon is enough. */
const NEAR_GOAL = 12;

export class RouteGuide {
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private track: RouteTrack | null = null;
  private route: RouteResult | null = null;
  private mode: PlayerMode = 'foot';
  /** Metres from the beginning of the way, per arrow. */
  private marks: number[] = [];
  /** The stretch of the way that has its arrows. */
  private from = 0;
  private to = 0;
  private progress = 0;
  private course: CourseArrows | null = null;
  /** Every arrow of the course, worked out once. */
  private all: { s: number; size: number }[] = [];
  private color = new THREE.Color(GUIDE.way);

  constructor(
    scene: THREE.Scene,
    private standAt: GroundAt,
  ) {
    const material = new THREE.MeshBasicMaterial({
      map: arrowTexture(), color: GUIDE.way, transparent: true, opacity: 0.9, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    // fades in in front of the camera and out in the distance
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vRouteDistance;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvRouteDistance = length(mvPosition.xyz);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vRouteDistance;')
        .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= smoothstep(2.0, 6.0, vRouteDistance) * (1.0 - smoothstep(140.0, 220.0, vRouteDistance));');
    };
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.name = 'route';
    this.mesh.renderOrder = 4;
    this.mesh.userData.shadow = 'none';
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** `plan`: the way to show, or null; `to`: whose way it is, in the colour the maps give it; `course`: shown instead of the way. */
  update(pos: Vec3, mode: PlayerMode, plan: Plan | null, to: keyof typeof GUIDE, course: CourseArrows | null = null): void {
    this.mode = mode;
    this.color.set(GUIDE[to]);
    unlit(this.mesh.material.color, this.color, 1.3);
    // at night the road shines in the headlights: nothing of it may come through and make the arrows pale
    this.mesh.material.opacity = 0.9 + 0.1 * Math.min(1, dark.open);
    const track = course?.track ?? plan?.track ?? null;
    this.progress = course?.progress ?? track?.progress ?? 0;
    this.course = course;
    if (track !== this.track) {
      this.track = track;
      this.route = plan?.route ?? null;
      if (course) this.all = this.alongCourse(course.wide);
      this.build();
    } else if (track && (this.progress < this.from || (this.progress + LEFT > this.to && this.to < track.length))) this.build();
    if (!plan || !this.track || !this.marks.length) {
      this.mesh.visible = false;
      return;
    }
    const from = this.progress + STYLE[mode].ahead;
    let first = 0;
    while (first < this.marks.length && this.marks[first]! < from) first++;
    this.mesh.geometry.setDrawRange(first * GRID * GRID * 6, Infinity);
    this.mesh.visible = first < this.marks.length && (course !== null || apart(plan.target, pos) > NEAR_GOAL);
  }

  debugState(): Record<string, unknown> | null {
    const r = this.route;
    return r && { length: r.length, startGap: r.startGap, endGap: r.endGap, arrows: this.marks.length, progress: this.progress, course: this.course !== null, visible: this.mesh.visible, use: this.mode };
  }

  private alongCourse(wide: boolean): { s: number; size: number }[] {
    const { size, spacing } = wide ? COURSE.motorway : COURSE.town;
    const out: { s: number; size: number }[] = [];
    const way = (s: number): number => {
      const [a, b] = [this.pointAt(Math.max(0, s - 2)), this.pointAt(s + 2)];
      return Math.atan2(b.x - a.x, b.z - a.z);
    };
    for (let s = spacing; s < this.track!.length; ) {
      out.push({ s, size });
      const turn = way(s + spacing) - way(s);
      s += Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > COURSE.turn ? COURSE.bend : spacing;
    }
    return out;
  }

  private pointAt(s: number): XZ & { y: number | null } {
    const { points, at } = this.track!;
    // the stretch that holds s
    let i = 0;
    let end = points.length - 2;
    while (i < end) {
      const mid = (i + end) >> 1;
      if (at[mid + 1]! < s) i = mid + 1;
      else end = mid;
    }
    const a = points[i]!;
    const b = points[i + 1]!;
    const t = Math.max(0, Math.min(1, (s - at[i]!) / (at[i + 1]! - at[i]!)));
    const y = a.y == null || b.y == null ? null : a.y + (b.y - a.y) * t;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y };
  }

  private build(): void {
    const arrows: { s: number; size: number }[] = [];
    this.from = this.progress;
    this.to = this.from + SHOWN;
    let begin = 0;
    if (this.course) arrows.push(...this.all.filter((a) => a.s >= this.from && a.s < this.to));
    else if (this.track && this.track.points.length > 1) {
      for (const part of this.route!.parts) {
        const { size, spacing } = styleOf(part);
        if (!part.across || part.length <= ACROSS) for (let s = begin + Math.ceil(Math.max(0, this.from - begin) / spacing) * spacing; s < Math.min(begin + part.length, this.to); s += spacing) arrows.push({ s, size });
        begin += part.length;
      }
    }
    const total = this.track?.length ?? 0;
    this.marks = arrows.map((a) => a.s);
    const n = GRID + 1;
    const position = new Float32Array(arrows.length * n * n * 3);
    const uv = new Float32Array(arrows.length * n * n * 2);
    const index = new Uint32Array(arrows.length * GRID * GRID * 6);
    let v = 0;
    let k = 0;
    for (const { s, size } of arrows) {
      const c = this.pointAt(s);
      const from = this.pointAt(Math.max(0, s - size));
      const to = this.pointAt(Math.min(total, s + size)); // looks a little ahead, so arrows turn into a bend
      const len = apart(to, from) || 1;
      const fx = (to.x - from.x) / len;
      const fz = (to.z - from.z) / len;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++, v++) {
          const right = (i / GRID - 0.5) * size;
          const forward = (j / GRID - 0.5) * size;
          const x = c.x + fx * forward - fz * right;
          const z = c.z + fz * forward + fx * right;
          position.set([x, (c.y ?? this.standAt(x, z) ?? 0) + LIFT, z], v * 3);
          uv.set([i / GRID, j / GRID], v * 2);
          if (i === GRID || j === GRID) continue;
          index.set([v, v + 1, v + n, v + 1, v + n + 1, v + n], k);
          k += 6;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }
}

/** A soft arrowhead pointing to the top of the picture. */
function arrowTexture(): THREE.Texture {
  return painted(128, 128, true, (g) => {
    g.strokeStyle = '#fff';
    g.lineWidth = 24;
    g.lineCap = g.lineJoin = 'round';
    g.shadowColor = '#fff';
    g.shadowBlur = 10;
    g.beginPath();
    g.moveTo(28, 82);
    g.lineTo(64, 44);
    g.lineTo(100, 82);
    g.stroke();
  });
}
