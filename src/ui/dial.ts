// The speed at the bottom right, for anything the player rides or drives: a large number under a
// ladder of slanted bars and beside a gear. The ladder is a rev band that climbs and drops back on a
// shift. It only listens to `vehicle.gauge`, so a new kind of vehicle needs nothing here. The event
// carries the gear one hears (`heard`); without it both are worked out from the speed, FOR SHOW ONLY (`gearAt`) — the
// cars have no gearbox, nothing drives differently for it. A mini-game can put its own number in its place (`arcade.gauge`).
import type { Events } from '../core/events';
import type { VehicleGauge } from '../core/types';
import { h, show } from './dom';

const BARS = 24;
/** From here on the ladder is orange: close to what the vehicle can do. */
const HOT = 0.8;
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

export function createDial(events: Events): HTMLElement {
  const bars = Array.from({ length: BARS }, (_, i) => {
    const bar = h('i', { class: (i + 1) / BARS > HOT ? 'hot' : '' });
    bar.style.height = `${Math.round(26 + 74 * (i / (BARS - 1)) ** 1.4)}%`;
    return bar;
  });
  const number = h('b', { class: 'kmh' }, '0');
  const gear = h('span', { class: 'gear' }, '1');
  const reverse = h('span', { class: 'reverse' }, 'R');
  const brake = h('span', { class: 'handbrake' }, 'P');
  const el = h('div', { id: 'dial' }, h('div', { class: 'ladder' }, ...bars), h('div', { class: 'read' }, reverse, brake, gear, number, h('small', {}, 'km/h')));
  show(el, false);

  let lit = 0;
  let real: VehicleGauge | null = null;
  let own: VehicleGauge | null = null;
  const tell = (): void => {
    const gauge = own ?? real;
    show(el, gauge !== null && !gauge.dash);
    if (!gauge) return;
    const g = gauge.heard ?? gearAt(gauge.kmh, gauge.scaleKmh);
    const n = Math.min(BARS, Math.round((gauge.sign === undefined ? g.rev : gauge.kmh / gauge.scaleKmh) * BARS));
    const shown = gauge.sign ?? (gauge.reversing ? 'R' : gauge.kmh < 1 ? 'N' : String(g.gear));
    if (gear.textContent !== shown) gear.textContent = shown;
    for (; lit < n; lit++) bars[lit]!.classList.add('on');
    for (; lit > n; lit--) bars[lit - 1]!.classList.remove('on');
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
  return el;
}
