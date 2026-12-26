// The controller's logic without a browser: src/player/pad.ts, src/core/controller.ts,
// src/core/settings.ts, src/ui/navigate.ts, and the device switch in src/player/input.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONTROLLER, PAD_BINDINGS, PAD_BUTTONS, REMAP_STEPS, cleanController, padButtonFor, type PadButton, type PadContext, type PadMapping } from '../../src/core/controller';
import { createEvents, type Events } from '../../src/core/events';
import { SETTINGS_KEY, readController, readSettings, writeController, writeSettings } from '../../src/core/settings';
import { Input } from '../../src/player/input';
import { LookOwner, MenuRepeat, PAD, PadCapture, PadReader, applyMapping, crashShake, engineShake, landingShake, steering, stick, throttle, trigger, type PadState } from '../../src/player/pad';
import { nextBox } from '../../src/ui/navigate';

const DT = 1 / 60;
function pad(down: Partial<Record<PadButton, number>> = {}, axes = [0, 0, 0, 0]): PadState {
  return { axes, buttons: PAD_BUTTONS.map((b) => down[b] ?? 0) };
}
/** Presses once and lets go; returns everything raised. */
function tap(b: PadButton, context: PadContext, seconds = 0.1) {
  const r = new PadReader();
  r.update(pad(), context, DT);
  const out = [...r.update(pad({ [b]: 1 }), context, DT).pressed];
  for (let t = 0; t < seconds; t += DT) out.push(...r.update(pad({ [b]: 1 }), context, DT).pressed);
  out.push(...r.update(pad(), context, DT).pressed);
  return out;
}

describe('sticks and triggers', () => {
  it('tells on a bicycle how far the stick is pushed, beside pedals and handlebars; in a car it does not', () => {
    const f = new PadReader().update(pad({ R2: 1 }, [0, 0.9, 0, 0]), 'cycle', DT);
    expect([f.throttle, f.steer]).toEqual([1, 0]);
    expect(f.move.y).toBeGreaterThan(0.8);
    expect(new PadReader().update(pad({}, [0, 0.9, 0, 0]), 'car', DT).move.y).toBe(0);
  });
  it('ignores a small push, reaches full before the rim and keeps the direction', () => {
    expect(stick(0.08, 0.08)).toEqual({ x: 0, y: 0 });
    const full = stick(0.7, 0.7);
    expect(Math.hypot(full.x, full.y)).toBeCloseTo(1, 6);
    const s = stick(0.3, 0.4, 1.8);
    expect(s.y / s.x).toBeCloseTo(4 / 3, 6);
    expect(Math.hypot(s.x, s.y)).toBeCloseTo(((0.5 - PAD.inner) / (PAD.outer - PAD.inner)) ** 1.8, 6);
  });
  it('starts at zero at the edge of the dead zone and never falls', () => {
    let last = 0;
    for (let r = 0; r <= 1; r += 0.01) {
      const v = stick(r, 0, PAD.lookCurve).x;
      expect(v).toBeGreaterThanOrEqual(last - 1e-9);
      expect(v - last).toBeLessThan(0.05);
      last = v;
    }
  });
  it('turns the triggers into −1..1', () => {
    expect(trigger(0.05)).toBe(0);
    expect(throttle(1, 0)).toBe(1);
    expect(throttle(0, 1)).toBe(-1);
    expect(throttle(0.53, 0)).toBeCloseTo(0.5, 2);
    expect(throttle(1, 1)).toBe(0);
  });
  it('steers less at speed', () => {
    expect(steering(1, 0)).toBeCloseTo(1);
    expect(steering(-1, 1)).toBeCloseTo(-PAD.steerAtSpeed);
    expect(steering(0.1, 0)).toBe(0);
  });
});

describe('buttons to actions', () => {
  it.each([
    ['triangle', 'foot', 'interact'], ['square', 'foot', 'jump'], ['cross', 'foot', 'sprint'], ['circle', 'foot', 'decline'],
    ['L2', 'foot', 'aim'], ['R2', 'foot', 'fire'], ['L1', 'foot', 'toolNext'], ['R1', 'foot', 'toolPrev'], ['R3', 'foot', 'lookBehind'],
    ['up', 'foot', 'bag'], ['down', 'foot', 'mapSize'], ['touch', 'foot', 'map'], ['share', 'car', 'map'], ['options', 'foot', 'pause'],
    ['triangle', 'car', 'interact'], ['R1', 'car', 'handbrake'], ['square', 'car', 'handbrake'], ['cross', 'car', 'sprint'], ['L1', 'car', 'horn'], ['R3', 'car', 'lookBehind'],
    ['right', 'car', 'radioNext'], ['left', 'car', 'radioPrev'], ['up', 'car', 'volumeUp'], ['down', 'car', 'volumeDown'], ['circle', 'car', 'bag'], ['L1', 'menu', 'tabPrev'], ['R1', 'menu', 'tabNext'],
    ['R2', 'arcade', 'fire'], ['L2', 'arcade', 'holdBreath'], ['options', 'menu', 'pause'], ['cross', 'menu', 'menuConfirm'],
    ['circle', 'menu', 'menuBack'], ['down', 'menu', 'menuDown'], ['cross', 'dialogue', 'interact'], ['circle', 'dialogue', 'decline'],
  ] as [PadButton, PadContext, string][])('%s %s raises %s once', (b, context, action) => {
    expect(tap(b, context)).toEqual([action]);
  });
  it('tells a tap from a hold on the same button', () => {
    expect(tap('share', 'car', 1.2)).toEqual(['recover']);
    expect(tap('L3', 'foot', 0.1)).toEqual(['phone']);
    expect(tap('L3', 'foot', 0.6)).toEqual(['camera']);
    expect(tap('right', 'car', 0.7)).toEqual(['radioTape']);
    expect(tap('left', 'car', 0.7)).toEqual(['radioPower']);
  });
  it('repeats the volume while held, and nothing else', () => {
    expect(tap('up', 'car', PAD.menuDelay + PAD.menuRepeat * 2.5)).toEqual(['volumeUp', 'volumeUp', 'volumeUp', 'volumeUp']);
    expect(tap('circle', 'car', 1.5)).toEqual(['bag']);
  });
  it('uses no button twice for the same moment', () => {
    for (const list of Object.values(PAD_BINDINGS)) {
      const used = list.flatMap((b) => b.buttons.map((x) => `${x}/${b.how ?? 'press'}`));
      expect(new Set(used).size).toBe(used.length);
    }
  });
  it('feeds walking and driving from the right controls', () => {
    const r = new PadReader();
    const s = pad({ R2: 1 }, [0.5, -1, 0, 0]);
    const foot = r.update(s, 'foot', DT);
    expect(foot.move.y).toBeLessThan(-0.8);
    expect(foot.throttle).toBe(0);
    const car = r.update(s, 'car', DT);
    expect(car.throttle).toBe(1);
    expect(car.steer).toBeGreaterThan(0.2);
    expect(car.move).toEqual({ x: 0, y: 0 });
  });
  it('does not carry a held button into the next situation', () => {
    const r = new PadReader();
    r.update(pad({ cross: 1 }), 'menu', DT); // "Weiter"
    expect(r.update(pad({ cross: 1 }), 'car', DT).held.has('sprint')).toBe(false);
    r.update(pad(), 'car', DT);
    expect(r.update(pad({ cross: 1 }), 'car', DT).held.has('sprint')).toBe(true);
  });
  it('lets everything go when the pad disappears', () => {
    const r = new PadReader();
    r.update(pad({ R1: 1 }), 'car', DT);
    expect(r.update(null, 'car', DT)).toMatchObject({ active: false, throttle: 0, steer: 0 });
  });
  it('knows the button for a prompt', () => {
    expect(padButtonFor('interact', 'foot')).toBe('triangle');
    expect(padButtonFor('interact', 'dialogue')).toBe('cross');
    expect(padButtonFor('horn', 'foot')).toBeNull();
  });
});

describe('menu', () => {
  it('moves once, waits, then repeats', () => {
    const m = new MenuRepeat();
    m.update(null, DT);
    let steps = 0;
    const run = (s: number) => {
      for (let t = 0; t < s; t += DT) if (m.update('menuDown', DT)) steps++;
    };
    run(PAD.menuDelay - 0.05);
    expect(steps).toBe(1);
    run(0.1 + PAD.menuRepeat * 3);
    expect(steps).toBeGreaterThanOrEqual(4);
    expect(steps).toBeLessThanOrEqual(5);
  });
  it('waits for a stick that was still pushed when the menu opened', () => {
    const r = new PadReader();
    r.update(pad({}, [0, 1, 0, 0]), 'foot', DT);
    expect(r.update(pad({}, [0, 1, 0, 0]), 'menu', DT).pressed).toEqual([]);
    r.update(pad(), 'menu', DT);
    expect(r.update(pad({}, [0, 1, 0, 0]), 'menu', DT).pressed).toEqual(['menuDown']);
  });
  it('finds the next button in rows', () => {
    //  [0]            wide
    //  [1][2][3]      a row
    //       [4]
    const b = [{ x: 100, y: 0, w: 100, h: 30 }, { x: 0, y: 50, w: 90, h: 30 }, { x: 105, y: 50, w: 90, h: 30 }, { x: 210, y: 50, w: 90, h: 30 }, { x: 110, y: 100, w: 90, h: 30 }];
    expect(nextBox(b, 0, 'down')).toBe(2);
    expect(nextBox(b, 2, 'left')).toBe(1);
    expect(nextBox(b, 2, 'right')).toBe(3);
    expect(nextBox(b, 1, 'left')).toBe(1);
    expect(nextBox(b, 3, 'down')).toBe(4);
    expect(nextBox(b, 4, 'up')).toBe(2);
    expect(nextBox(b, -1, 'down')).toBe(0);
  });
});

describe('a pad without the standard layout', () => {
  const REST = { axes: [0, 0, 0, -1, -1, 0, 1.2857], buttons: new Array<number>(8).fill(0) };
  const with_ = (axes: Record<number, number>, button?: number): PadState => ({
    axes: REST.axes.map((v, i) => axes[i] ?? v),
    buttons: REST.buttons.map((v, i) => (i === button ? 1 : v)),
  });

  it('learns buttons, sticks, analogue triggers and a d-pad on one axis', () => {
    const answers: Partial<Record<string, PadState>> = {
      cross: with_({}, 1), circle: with_({}, 2), square: with_({}, 0), triangle: with_({}, 3), LX: with_({ 0: 1 }), LY: with_({ 1: 0.9 }),
      RX: with_({ 2: 1 }), RY: with_({ 5: 1 }), R2: with_({ 4: 1 }), L2: with_({ 3: 1 }), up: with_({ 6: -1 }), right: with_({ 6: -0.4286 }), down: with_({ 6: 0.1429 }), left: with_({ 6: 0.7143 }),
    };
    const m: PadMapping = {};
    const cap = new PadCapture();
    for (const { target } of REMAP_STEPS) {
      const a = answers[target];
      if (!a) continue; // skipped: this pad does not have it
      expect(cap.update(REST)).toBeNull();
      const got = cap.update(a, Object.values(m));
      expect(got, target).not.toBeNull();
      expect(cap.update(a, Object.values(m)), 'held: not twice').toBeNull();
      m[target] = got!;
    }
    expect(applyMapping(REST, m)).toEqual(pad());
    const at = (s: PadState, b: PadButton) => applyMapping(s, m).buttons[PAD_BUTTONS.indexOf(b)];
    expect(at(with_({}, 1), 'cross')).toBe(1);
    expect(at(with_({ 4: 0 }), 'R2'), 'half pressed').toBeCloseTo(0.5);
    expect(applyMapping(with_({ 0: -1, 5: 0.5 }), m).axes).toEqual([-1, 0, 0, 0.5]);
    for (const b of ['up', 'right', 'down', 'left'] as const) expect(at(answers[b]!, b)).toBe(1);
    expect([at(with_({ 6: -0.7143 }), 'up'), at(with_({ 6: -0.7143 }), 'right'), at(with_({ 6: -0.7143 }), 'down')], 'diagonal').toEqual([1, 1, 0]);
    expect([at(with_({ 6: 1 }), 'up'), at(with_({ 6: 1 }), 'left')], 'diagonal over the end').toEqual([1, 1]);
  });
  it('does not accept the same control for two things', () => {
    const cap = new PadCapture();
    cap.update(REST);
    expect(cap.update(with_({}, 1), [{ button: 1 }])).toBeNull();
  });
  it('can still learn the button that opened the screen', () => {
    const cap = new PadCapture();
    expect(cap.update(with_({}, 1))).toBeNull();
    cap.update(REST);
    expect(cap.update(with_({}, 1))).toEqual({ button: 1 });
  });
});

describe('settings', () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('keeps the controller next to the picture quality', () => {
    const s = store();
    writeSettings({ quality: 'low' }, s);
    writeController({ ...DEFAULT_CONTROLLER, invertY: true, mappings: { 'old pad': { cross: { button: 3 } } } }, s);
    expect(readSettings(s).quality).toBe('low');
    writeSettings({ quality: undefined }, s); // "Automatisch"
    expect(readSettings(s)).not.toHaveProperty('quality');
    expect(readController(s)).toEqual({ ...DEFAULT_CONTROLLER, invertY: true, mappings: { 'old pad': { cross: { button: 3 } } } });
  });
  it('survives a damaged entry', () => {
    const s = store();
    s.setItem(SETTINGS_KEY, '{nonsense');
    expect(readController(s)).toEqual(DEFAULT_CONTROLLER);
    expect(cleanController({ sensitivity: 'fast', labels: 7, mappings: [] })).toEqual(DEFAULT_CONTROLLER);
  });
});

describe('mouse or stick', () => {
  it('gives the camera to whichever moved last', () => {
    const o = new LookOwner();
    const held = { x: 0.8, y: 0 };
    expect(o.pad(held)).toEqual(held);
    o.mouse(10, 0, held);
    expect(o.pad(held), 'a stick merely held loses').toEqual({ x: 0, y: 0 });
    expect(o.pad({ x: 0.4, y: 0 }), 'moved again: wins').toEqual({ x: 0.4, y: 0 });
  });
});

describe('rumble', () => {
  it('stays quiet for normal driving and jumping, grows with the bang', () => {
    expect(crashShake(CAR_BRAKES_PER_STEP)).toBeNull();
    expect(crashShake(6)!.strong).toBeGreaterThan(crashShake(1.5)!.strong);
    expect(landingShake(1.1)).toBeNull();
    expect(landingShake(3)).not.toBeNull();
    expect(engineShake(1, 0.4)).toBeNull();
    expect(engineShake(1, 1)!.weak).toBeLessThan(0.15);
  });
});
const CAR_BRAKES_PER_STEP = 0.25;

describe('Input: keyboard and pad side by side', () => {
  let win: EventTarget;
  let events: Events;
  let input: Input;
  let devices: string[];
  const key = (type: string, code: string) => win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }));
  const mouse = (x: number) => win.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: x, movementY: 0 }));

  beforeEach(() => {
    win = new EventTarget();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', new EventTarget());
    events = createEvents();
    devices = [];
    events.on('input.device', (e) => devices.push(e.device));
    input = new Input(new EventTarget() as HTMLElement, events);
    input.padContext = () => 'foot';
  });
  afterEach(() => vi.unstubAllGlobals());

  it('switches the device by use, not by a bumped table', () => {
    input.injectPad({});
    input.pollPad(DT);
    expect(input.device, 'plugged in but untouched').toBe('keyboard');
    expect(input.aimAssist()).toBe(0);
    input.injectPad({ buttons: { 2: 1 } });
    input.pollPad(DT);
    expect(input.device).toBe('pad');
    expect(input.controls().jump).toBe(true);
    expect(input.aimAssist()).toBeGreaterThan(0);
    input.injectPad({});
    input.pollPad(DT);
    mouse(3);
    expect(input.device).toBe('pad');
    mouse(40);
    expect(input.device).toBe('keyboard');
    input.injectPad({ axes: [0, -1, 0, 0] });
    input.pollPad(DT);
    key('keydown', 'KeyD');
    expect(devices).toEqual(['pad', 'keyboard', 'pad', 'keyboard']);
  });
  it('reads a half pressed trigger of a real pad as half, though the browser calls it pressed', () => {
    const button = (value: number) => ({ value, pressed: value > 0.1, touched: value > 0 });
    const real = { id: 'p', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: PAD_BUTTONS.map((b) => button(b === 'R2' ? 0.53 : 0)) };
    vi.stubGlobal('navigator', { getGamepads: () => [real] });
    input.padContext = () => 'car';
    input.pollPad(DT);
    expect(input.controls().forward).toBeCloseTo(0.5, 2);
  });
  it('does not flicker while a stick or a key is merely held', () => {
    input.injectPad({ axes: [0.9, 0, 0, 0], buttons: { 7: 1 } });
    input.pollPad(DT);
    key('keydown', 'KeyW');
    for (let i = 0; i < 5; i++) input.pollPad(DT);
    expect(devices, 'held stick and trigger').toEqual(['pad', 'keyboard']);
    input.injectPad({ axes: [-0.9, 0, 0, 0], buttons: { 7: 1 } });
    input.pollPad(DT);
    win.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW', repeat: true }));
    expect(devices, 'pushed anew; the held key repeats').toEqual(['pad', 'keyboard', 'pad']);
  });
  it('drives in a mini-game with the layout of the car', () => {
    input.padContext = () => 'arcade';
    input.context = () => 'arcade';
    expect(input.drive()).toEqual({ throttle: 0, brake: 0, steer: 0, handbrake: false });
    input.injectPad({ axes: [1, 0, 0, 0], buttons: { 7: 1 } }); // stick right, R2
    input.pollPad(DT);
    expect(input.drive()).toEqual({ throttle: 1, brake: 0, steer: -1, handbrake: false });
    input.injectPad({ buttons: { 6: 1, 5: 1 } }); // L2, R1
    input.pollPad(DT);
    expect(input.drive()).toMatchObject({ throttle: -1, brake: 1, handbrake: true });
    input.injectPad({ buttons: { 0: 1, 2: 1 } });
    input.pollPad(DT);
    expect(input.drive().handbrake, 'square as well, as in the car').toBe(true);
    expect(input.actionDown('fire'), 'and it stays the fire button').toBe(true);
    input.injectPad(null);
    input.pollPad(DT);
    for (const k of ['KeyS', 'KeyA', 'Space']) key('keydown', k);
    expect(input.drive()).toEqual({ throttle: -1, brake: 1, steer: 1, handbrake: true });
    expect(input.actionDown('fire')).toBe(true);
    key('keyup', 'Space');
    expect(input.actionDown('fire')).toBe(false);
  });
  it('knows that the captured mouse holds its button down', () => {
    input.context = () => 'arcade';
    const dom = (input as unknown as { dom: EventTarget }).dom;
    const button = (to: EventTarget, type: string) => to.dispatchEvent(Object.assign(new Event(type), { button: 0 }));
    button(dom, 'mousedown');
    expect(input.actionDown('fire'), 'the click that captures it is no shot').toBe(false);
    button(win, 'mouseup');
    input.locked = true;
    button(dom, 'mousedown');
    expect(input.actionDown('fire')).toBe(true);
    button(win, 'mouseup');
    expect(input.actionDown('fire')).toBe(false);
  });
  it('walks at half speed with half the stick, and keys still give full input', () => {
    input.injectPad({ axes: [0, -0.5, 0, 0] });
    input.pollPad(DT);
    expect(input.controls().forward).toBeGreaterThan(0.2);
    expect(input.controls().forward).toBeLessThan(0.6);
    key('keydown', 'KeyW');
    expect(input.controls().forward).toBe(1);
  });
  it('turns the camera, faster with more sensitivity, the other way round when inverted', () => {
    input.injectPad({ axes: [0, 0, 1, 1] });
    input.pollPad(DT);
    const a = input.padLook(1);
    expect(a.right).toBeGreaterThan(1);
    events.emit('controller.changed', { settings: { ...DEFAULT_CONTROLLER, sensitivity: 2, invertY: true } });
    const b = input.padLook(1);
    expect(b.right).toBeCloseTo(a.right * 2);
    expect(b.down).toBeCloseTo(-a.down * 2);
  });
  it('reports plugging in, unplugging and an unknown layout', () => {
    const seen: unknown[] = [];
    events.on('input.pad', (p) => seen.push([p.connected, p.usable]));
    events.on('controller.unknown', (p) => seen.push(p.id));
    input.padContext = () => 'menu';
    input.injectPad({ id: 'old', mapping: '', buttons: { 0: 1 } });
    input.pollPad(DT);
    input.pollPad(DT);
    events.emit('controller.changed', { settings: { ...DEFAULT_CONTROLLER, mappings: { old: { cross: { button: 0 } } } } });
    input.pollPad(DT);
    input.injectPad(null);
    input.pollPad(DT);
    expect(seen).toEqual([[true, false], 'old', [true, true], [false, true]]);
  });
});
