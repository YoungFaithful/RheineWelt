// The instruments at the bottom right, for anything the player rides or drives: the panel of that very model, as in its
// cabin (src/vehicles/instruments/: its data, the drawing of the still part, the live values). The faces are drawn once,
// needles only turn, a running figure is drawn again when it changes. Beside it the speed and the gear in plain figures.
// `vehicle.gauge` feeds it; a mini-game can put its own numbers in their place (`arcade.gauge`).
import type { Events } from '../core/events';
import type { VehicleGauge } from '../core/types';
import { CLUSTERS } from '../vehicles/instruments';
import { canvasSize, drawField, drawSign, drawStill, needleShape } from '../vehicles/instruments/draw';
import type { Cluster, Needle } from '../vehicles/instruments/format';
import { live } from '../vehicles/instruments/live';
import { plainCluster } from '../vehicles/instruments/plain';
import { kindOf } from '../vehicles/kinds';
import { lampOn } from '../world/night/dark';
import { h, show } from './dom';
import { loadFace } from './look';

/** Where each of six gears ends, as a share of the vehicle's full scale. */
const SHIFTS = [0.13, 0.27, 0.43, 0.6, 0.79, 1.08];

/** For show: the gear a car would be in at this speed, and how far its revs have climbed in it (0 … 1). */
export function gearAt(kmh: number, scaleKmh: number): { gear: number; rev: number } {
  const k = Math.max(0, kmh) / Math.max(1, scaleKmh);
  const i = Math.min(SHIFTS.length - 1, SHIFTS.findIndex((s) => k < s) === -1 ? SHIFTS.length - 1 : SHIFTS.findIndex((s) => k < s));
  const lo = i ? SHIFTS[i - 1]! : 0;
  const idle = i ? 0.42 : 0.1; // a shift drops the revs to under half
  return { gear: i + 1, rev: Math.max(0, Math.min(1, idle + (1 - idle) * ((k - lo) / (SHIFTS[i]! - lo)))) };
}

/** Points per metre of the real panel; a narrow window gets a smaller one. */
const scaleNow = (): number => Math.max(820, Math.min(1120, innerWidth * 0.875));
/** Seconds between two figures of a digital speed. */
const FIGURES = 0.15;
/** Seconds a picture counts at most: the game may have stood still. */
const LONGEST = 0.1;

/** One panel on the page. */
class Shown {
  readonly el: HTMLElement;
  private turning: { el: HTMLElement; now: () => number; at: number }[] = [];
  private running: { g: CanvasRenderingContext2D; index: number; text: string }[] = [];
  private lamps: { el: HTMLElement; index: number; on: boolean }[] = [];
  private waited = 0;

  constructor(private c: Cluster, readonly scale: number, readonly night: boolean) {
    this.el = h('div', { class: 'panel-of-car' });
    const [wide, high] = [c.size[0] * scale, c.size[1] * scale];
    this.el.style.width = `${wide}px`;
    this.el.style.height = `${high}px`;
    const fine = Math.min(2, Math.max(1, devicePixelRatio));
    /** A canvas whose left upper corner lies at x, y (metres, from the middle, y up). */
    const layer = (x: number, y: number, w: number, t: number, name: string): CanvasRenderingContext2D => {
      const el = document.createElement('canvas');
      el.className = name;
      [el.width, el.height] = [Math.ceil(w * scale * fine), Math.ceil(t * scale * fine)];
      el.style.cssText = `left:${wide / 2 + x * scale}px;top:${high / 2 - y * scale}px;width:${w * scale}px;height:${t * scale}px`;
      this.el.append(el);
      return el.getContext('2d')!;
    };

    const still = layer(-c.size[0] / 2, c.size[1] / 2, c.size[0], c.size[1], 'still');
    [still.canvas.width, still.canvas.height] = canvasSize(c, scale * fine);
    drawStill(still, c, { scale: scale * fine, night });
    c.fields.forEach((f, index) => this.running.push({ g: layer(f.x - f.wide / 2, f.y + f.high / 2, f.wide, f.high, 'field'), index, text: '' }));
    c.lamps.forEach((l, index) => {
      const g = layer(l.x - l.size / 2, l.y + l.size / 2, l.size, l.size, 'lamp');
      const half = (l.size * scale * fine) / 2;
      g.translate(half, half);
      g.scale(half * 0.92, half * 0.92);
      g.strokeStyle = g.fillStyle = l.colour;
      drawSign(g, l.sign);
      this.lamps.push({ el: g.canvas, index, on: false });
    });
    const turns = (x: number, y: number, r: number, n: Needle, now: () => number): void => {
      const [back, side] = [Math.max(n.tail, n.cap) * r, Math.max(n.wide / 2, n.cap) * r];
      const g = layer(x - back, y + side, back + n.long * r, 2 * side, 'needle');
      const k = scale * fine;
      g.translate(back * k, side * k);
      g.scale(r * k, r * k);
      g.fillStyle = night ? c.night.needles : n.colour;
      g.beginPath();
      for (const p of needleShape(n)) g.lineTo(...p);
      g.closePath();
      g.fill();
      if (n.cap) {
        g.beginPath();
        g.arc(0, 0, n.cap, 0, Math.PI * 2);
        g.fillStyle = n.capColour;
        g.fill();
      }
      g.canvas.style.transformOrigin = `${back * scale}px ${side * scale}px`;
      this.turning.push({ el: g.canvas, now, at: NaN });
    };
    for (const d of c.dials) {
      turns(d.x, d.y, d.r, d.needle, () => live.angle(d));
      if (d.minute) turns(d.x, d.y, d.r, d.minute, () => live.angle(d, true));
    }
  }

  update(dt: number): void {
    for (const t of this.turning) {
      const at = t.now();
      if (Math.abs(at - t.at) < 0.05) continue;
      t.at = at;
      t.el.style.transform = `rotate(${(-at).toFixed(2)}deg)`;
    }
    for (const l of this.lamps) {
      const on = live.lit.has(this.c.lamps[l.index]!.sign);
      if (on !== l.on) l.el.classList.toggle('on', (l.on = on));
    }
    const due = (this.waited += dt) > FIGURES;
    if (due) this.waited = 0;
    for (const f of this.running) {
      if (f.text && !due) continue;
      const field = this.c.fields[f.index]!;
      const text = live.text(field);
      if (text === f.text) continue;
      f.text = text;
      drawField(f.g, field, text, this.night ? this.c.night.fields : undefined);
    }
  }
}

export function createDial(events: Events): HTMLElement {
  const number = h('b', { class: 'kmh' }, '0');
  const gear = h('span', { class: 'gear' }, '1');
  const reverse = h('span', { class: 'reverse' }, 'R');
  const brake = h('span', { class: 'handbrake' }, 'P');
  const el = h('div', { id: 'dial' }, h('div', { class: 'read' }, brake, reverse, gear, number, h('small', {}, 'km/h')));
  show(el, false);

  let real: VehicleGauge | null = null;
  let own: VehicleGauge | null = null;
  let panel: Shown | null = null;
  let of = '';
  let cluster: Cluster | null = null;
  let last = performance.now();
  let stale = false;
  // the numbers on the faces are drawn, so they must wait for their letters
  loadFace().then(() => (stale = true), () => {});

  const tell = (): void => {
    const gauge = own ?? real;
    show(el, gauge !== null && !gauge.dash);
    if (!gauge) return;
    const now = performance.now();
    const dt = Math.min(LONGEST, (now - last) / 1000);
    last = now;
    const id = (own ? null : gauge.id) ?? `scale ${gauge.scaleKmh}`;
    if (id !== of || !cluster) {
      of = id;
      cluster = (gauge.id && CLUSTERS[gauge.id]) || plainCluster(own || !gauge.id ? null : kindOf(gauge.id), gauge.scaleKmh);
      stale = true;
    }
    const g = gauge.heard ?? gearAt(gauge.kmh, gauge.scaleKmh);
    live.step(id, cluster, gauge, g, dt);
    if (gauge.dash) return; // the cabin shows it
    const night = lampOn(0.2) > 0.5;
    if (!panel || stale || panel.night !== night || panel.scale !== scaleNow()) {
      stale = false;
      const next = new Shown(cluster, scaleNow(), night);
      if (panel) panel.el.replaceWith(next.el);
      else el.prepend(next.el);
      panel = next;
      el.parentElement?.style.setProperty('--dial', `${Math.ceil(cluster.size[0] * panel.scale)}px`);
    }
    panel.update(dt);
    const shown = gauge.sign ?? (gauge.reversing ? 'R' : gauge.kmh < 1 ? 'N' : String(g.gear));
    if (gear.textContent !== shown) gear.textContent = shown;
    const text = String(Math.round(gauge.kmh));
    if (number.textContent !== text) number.textContent = text;
    reverse.classList.toggle('on', gauge.reversing);
    brake.classList.toggle('on', gauge.handbrake);
  };
  events.on('vehicle.gauge', ({ gauge }) => {
    real = gauge;
    if (!own) tell();
  });
  events.on('arcade.gauge', ({ gauge }) => {
    own = gauge;
    tell();
  });
  events.on('street.vehicle', (v) => (live.health = v.health ?? 1));
  return el;
}
