// What one picture costs, by system (switch `perf`, docs/dev/perf.md). Off = nothing of this is made.
// On, the update calls of the systems are timed from outside, so none of them has to know about it:
// `watch('traffic', traffic, 'update', 'draw')`. Times are "own" times: what a system calls that is
// watched as well counts there. Draw calls and triangles are booked on the part of the scene they
// belong to, picture and shadows apart.
import type * as THREE from 'three';

interface Draws {
  calls: number;
  triangles: number;
  shadowCalls: number;
  shadowTriangles: number;
}
export interface Picture {
  /** Script time of the picture without waiting for the graphics chip, milliseconds. */
  ms: number;
  systems: Record<string, number>;
  draws: Record<string, Draws>;
}

/** Groups that only sort others: what is inside them counts. */
const SORTING = /^(world|view driven|vegetation|dressing|tile .*|)$/;
/** Milliseconds. */
const SLOW_DRAW = 15;
const NONE: Draws = { calls: 0, triangles: 0, shadowCalls: 0, shadowTriangles: 0 };

/** The part of the scene an object belongs to: the first telling name from the top, without its number. */
export function partOf(o: THREE.Object3D): string {
  const names: string[] = [];
  for (let p: THREE.Object3D | null = o; p?.parent; p = p.parent) names.unshift(p.name);
  const name = names.find((n) => !SORTING.test(n)) ?? 'without a name';
  if (/^(street|structure) .*\//.test(name) || /^structure /.test(name)) return 'streets';
  return name.replace(/^(landmark|person|props|bridges?|barriers|house shadows|ground)\b.*$/, '$1').replace(/[-_]?\d+.*$/, '').trim() || 'without a name';
}

export class Perf {
  /** Single draws that held the picture up, mostly a shader's first use: what was drawn, and how long it took. */
  readonly slowDraws: { ms: number; at: number; part: string; object: string; material: string; shadow: boolean; program: string }[] = [];
  /** The shaders there are, by three's name for them. */
  programs = (): string[] => [];
  /** The last picture. */
  last: Picture = { ms: 0, systems: {}, draws: {} };
  /** What is being drawn at this moment, for whoever wants to know what a new texture belongs to. */
  drawing = '';
  private now: Picture = { ms: 0, systems: {}, draws: {} };
  private open: { name: string; from: number; inner: number }[] = [];
  private parts = new WeakMap<THREE.Object3D, string>();
  private watched = new WeakMap<object, Set<string>>();
  private shadow = false;

  /** Times methods of an object under a name. Nothing happens for null or a method that is not there. */
  watch(name: string, on: object | null | undefined, ...methods: string[]): void {
    if (!on) return;
    const o = on as Record<string, unknown>;
    const done = this.watched.get(on) ?? new Set<string>();
    this.watched.set(on, done);
    for (const m of methods) {
      const f = o[m];
      if (typeof f !== 'function' || done.has(m)) continue;
      done.add(m);
      o[m] = (...a: unknown[]): unknown => {
        this.begin(name);
        try {
          return f.apply(on, a);
        } finally {
          this.end();
        }
      };
    }
  }

  begin(name: string): void {
    this.open.push({ name, from: performance.now(), inner: 0 });
  }

  end(): void {
    const e = this.open.pop()!;
    const ms = performance.now() - e.from;
    this.now.systems[e.name] = (this.now.systems[e.name] ?? 0) + ms - e.inner;
    const outer = this.open[this.open.length - 1];
    if (outer) outer.inner += ms;
  }

  /** Books every draw call on the part of the scene it belongs to. */
  watchDraws(renderer: THREE.WebGLRenderer): void {
    const { info, shadowMap } = renderer;
    const shadows = shadowMap.render;
    shadowMap.render = (...a) => {
      this.shadow = true;
      this.begin('shadows');
      try {
        shadows.apply(shadowMap, a);
      } finally {
        this.end();
        this.shadow = false;
      }
    };
    this.programs = () => (info.programs ?? []).map((p) => (p as unknown as { cacheKey: string }).cacheKey);
    const direct = renderer.renderBufferDirect;
    renderer.renderBufferDirect = (...a) => {
      const { calls, triangles } = info.render;
      const object = a[4] as THREE.Object3D;
      this.drawing = `${object.name} ${(a[3] as THREE.Material).name}`;
      const from = performance.now();
      direct.apply(renderer, a);
      const took = performance.now() - from;
      this.drawing = '';
      if (took > SLOW_DRAW && this.slowDraws.length < 200) {
        const m = a[3] as THREE.Material;
        this.slowDraws.push({ ms: Math.round(took), at: from, part: object.parent ? partOf(object) : 'finishing', object: `${object.type} ${object.name}`, material: `${m.type} ${m.name}`, shadow: this.shadow, program: (renderer.properties.get(m) as { currentProgram?: { cacheKey: string } }).currentProgram?.cacheKey ?? '' });
      }
      let part = this.parts.get(object);
      if (part === undefined) this.parts.set(object, (part = object.parent ? partOf(object) : 'finishing'));
      const d = (this.now.draws[part] ??= { ...NONE });
      if (this.shadow) {
        d.shadowCalls += info.render.calls - calls;
        d.shadowTriangles += info.render.triangles - triangles;
      } else {
        d.calls += info.render.calls - calls;
        d.triangles += info.render.triangles - triangles;
      }
    };
  }

  /** After each picture. */
  picture(ms: number): void {
    this.now.ms = ms;
    this.last = this.now;
    this.now = { ms: 0, systems: {}, draws: {} };
  }
}

/** Sums of the draws of one picture. */
export function total(draws: Picture['draws']): Draws {
  const sum = { ...NONE };
  for (const d of Object.values(draws)) for (const k of Object.keys(sum) as (keyof Draws)[]) sum[k] += d[k];
  return sum;
}

/** The read-out in the corner: pictures a second, milliseconds, draw calls, triangles, the systems by cost. */
export function perfPanel(perf: Perf, root: HTMLElement): (dt: number) => void {
  const el = document.createElement('pre');
  el.id = 'perf';
  el.style.cssText = 'position:fixed;left:8px;top:50%;transform:translateY(-50%);z-index:50;margin:0;padding:8px 10px;background:rgba(0,0,0,.72);color:#fff;font:12px/1.35 ui-monospace,Menlo,monospace;pointer-events:none';
  root.append(el);
  let n = 0;
  let time = 0;
  let longest = 0;
  let script = 0;
  let calls = 0;
  let triangles = 0;
  let sums: Record<string, number> = {};
  const de = (v: number, digits = 0): string => v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (dt) => {
    const p = perf.last;
    n++;
    time += dt;
    longest = Math.max(longest, dt);
    script += p.ms;
    const t = total(p.draws);
    calls += t.calls + t.shadowCalls;
    triangles += t.triangles + t.shadowTriangles;
    for (const [k, ms] of Object.entries(p.systems)) sums[k] = (sums[k] ?? 0) + ms;
    if (time < 500) return;
    const rows = Object.entries(sums).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, ms]) => `${k.padEnd(14)}${de(ms / n, 2).padStart(7)} ms`);
    el.textContent = [
      `${de((n * 1000) / time)} Bilder/s   ${de(time / n, 1)} ms   längstes ${de(longest)} ms`,
      `Rechnen ${de(script / n, 1)} ms   Aufrufe ${de(calls / n)}   Dreiecke ${de(triangles / n)}`,
      '', ...rows,
    ].join('\n');
    n = time = longest = script = calls = triangles = 0;
    sums = {};
  };
}
