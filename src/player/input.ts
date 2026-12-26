// Keyboard and mouse. Tests and the debug hook can set "virtual" keys instead,
// so nothing depends on the mouse being captured.
import type { ActionName } from '../core/actions';
import type { InputDevice, PadAction, PadContext, RawBinding } from '../core/controller';
import type { Events } from '../core/events';
import type { DriveInput } from '../core/types';
import { readController } from '../core/settings';
import { GamepadPort, type InjectedPad, type PadInfo } from './gamepad';
import { LookOwner, PAD, PadCapture, PadReader, type PadFrame, type PadState } from './pad';

/** Who gets a key press: the open world, an arcade, or a dialogue / list (input frozen). */
export type InputContext = 'world' | 'arcade' | 'menu';

interface Binding {
  /** KeyboardEvent.code, or Mouse0 / Mouse2 for the mouse buttons. */
  keys: string[];
  /** Where a press counts; default everywhere. */
  in?: InputContext[];
}

/**
 * The one table of keys (their names on screen: KEY_LABELS in src/core/actions.ts; the controller's
 * buttons: PAD_BINDINGS in src/core/controller.ts). Everything new reads actions, never key codes.
 * The radio still reads its keys itself (src/audio/radio.ts); its actions come from the pad.
 * No handler yet: vehicle (E does it through `interact`), aim, tools,
 * menuLeft/Right. Walking and driving still read their keys in controls().
 */
export const ACTIONS: Record<ActionName, Binding> = {
  move: { keys: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'], in: ['world'] },
  look: { keys: [] },
  sprint: { keys: ['ShiftLeft', 'ShiftRight'], in: ['world'] },
  jump: { keys: ['Space'], in: ['world'] },
  interact: { keys: ['KeyE'], in: ['world'] },
  decline: { keys: ['KeyQ'], in: ['world', 'arcade'] },
  vehicle: { keys: [], in: ['world'] },
  accelerate: { keys: ['KeyW', 'ArrowUp'], in: ['world'] },
  brake: { keys: ['KeyS', 'ArrowDown'], in: ['world'] },
  steer: { keys: ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'], in: ['world'] },
  handbrake: { keys: ['Space'], in: ['world'] },
  lookBehind: { keys: ['KeyC'], in: ['world'] },
  aim: { keys: ['Mouse2'], in: ['world', 'arcade'] },
  fire: { keys: ['Mouse0', 'Space'], in: ['arcade'] },
  holdBreath: { keys: ['ShiftLeft', 'ShiftRight'], in: ['arcade'] },
  toolNext: { keys: [] },
  toolPrev: { keys: [] },
  radioNext: { keys: [] },
  radioPrev: { keys: [] },
  map: { keys: ['KeyM'], in: ['world'] },
  bag: { keys: ['Tab'] },
  pause: { keys: ['Escape', 'KeyP'] }, // read by the Interface
  menuUp: { keys: ['KeyW', 'ArrowUp'], in: ['menu'] },
  menuDown: { keys: ['KeyS', 'ArrowDown'], in: ['menu'] },
  menuLeft: { keys: ['KeyA', 'ArrowLeft'], in: ['menu'] },
  menuRight: { keys: ['KeyD', 'ArrowRight'], in: ['menu'] },
  menuConfirm: { keys: ['KeyE', 'Enter'], in: ['menu'] },
  menuBack: { keys: ['KeyQ'], in: ['menu'] },
  recover: { keys: ['KeyR'], in: ['world'] },
  camera: { keys: ['KeyV'], in: ['world'] },
  horn: { keys: ['KeyH'], in: ['world'] },
  mapSize: { keys: [] },
  mapJump: { keys: [] }, // J: read by the map screen
  radioTape: { keys: [] },
  radioPower: { keys: [] },
  volumeUp: { keys: [] },
  volumeDown: { keys: [] },
  lift: { keys: ['Space'], in: ['world'] },
  sink: { keys: ['ShiftLeft', 'ShiftRight'], in: ['world'] },
  phone: { keys: ['KeyX'], in: ['world', 'menu'] }, // in a list: puts it away again
  again: { keys: ['KeyG'], in: ['world', 'menu'] }, // stunt jumps, races; in a list: the plate of a race that is over
  tabPrev: { keys: [] }, // L1 / R1 in a menu
  tabNext: { keys: [] },
  lookLeft: { keys: ['Comma'], in: ['world'] }, // from the driver's seat, held
  lookRight: { keys: ['Period'], in: ['world'] },
  rimLeft: { keys: ['KeyD'], in: ['arcade'] }, // drums and firing desk of the Japan day
  drumLeft: { keys: ['KeyF'], in: ['arcade'] },
  drumRight: { keys: ['KeyJ'], in: ['arcade'] },
  rimRight: { keys: ['KeyK'], in: ['arcade'] },
};

const NAMES = Object.keys(ACTIONS) as ActionName[];
/** Keys the browser must not act on itself. Pause stays with the Interface. */
const GAME_KEYS = new Set(NAMES.filter((n) => n !== 'pause').flatMap((n) => ACTIONS[n].keys));

export interface Controls {
  /** −1 (S) .. 1 (W) */
  forward: number;
  /** −1 (A) .. 1 (D) */
  right: number;
  /** `right` comes from a stick, not from keys. */
  stick?: boolean;
  run: boolean;
  jump: boolean;
  handbrake: boolean;
  /** Helicopter, and the nose of the plane, −1 (down) .. 1 (up). */
  rise: number;
}

export type VirtualControls = Partial<Controls>;

export class Input {
  private keys = new Set<string>();
  private virtual: VirtualControls | null = null;
  private lookX = 0;
  private lookY = 0;
  private dragging = false;
  locked = false;
  /** Set by the Player: only capture the mouse while the game runs. */
  wantsLock: () => boolean = () => false;
  /** Set by the Player: keys belong to the game (not to a menu of the Interface). */
  takesKeys: () => boolean = () => true;
  /** Set by the Player: who gets the presses right now. */
  context: () => InputContext = () => 'world';
  private handlers = new Map<ActionName, Set<() => void>>();
  private virtualDown = new Set<ActionName>();

  // ---- controller (src/player/pad.ts, gamepad.ts)
  /** Used last; prompts, camera centring and aim assist follow it. */
  device: InputDevice = 'keyboard';
  /** Set by the Player: which part of the pad's layout counts right now. */
  padContext: () => PadContext = () => 'menu';
  settings = readController();
  /** Sees every reading of the pad in standard order first and may hold buttons back (button combinations of the cheats). */
  padFilter: ((s: PadState, context: PadContext) => PadState) | null = null;
  private port = new GamepadPort();
  private reader = new PadReader();
  private frame: PadFrame = this.reader.update(null, 'menu', 0);
  private info: PadInfo | null = null;
  private lookOwner = new LookOwner();
  private mouseTravel = 0;
  private unknownDown = false;
  private capture: { hand: PadCapture; taken: RawBinding[] } | null = null;

  constructor(
    private dom: HTMLElement,
    private events: Events,
  ) {
    this.listenForDevices();
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!GAME_KEYS.has(e.code)) return;
      if (isTyping(e.target) || !this.takesKeys()) return; // start screen and pause menu keep Tab, Enter and Space
      e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    dom.addEventListener('mousedown', (e) => {
      if (this.locked) {
        if (e.button === 0) this.keys.add('Mouse0'); // held: only the fire button; the right one would sink a flying figure
        this.pressed(`Mouse${e.button}`); // the click that captures the mouse is not a shot
      }
      if (e.button !== 0) return;
      if (this.wantsLock() && !this.locked) this.requestLock();
      this.dragging = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.keys.delete('Mouse0');
      this.dragging = false;
    });
    window.addEventListener('mousemove', (e) => {
      // captured mouse: always look; otherwise look while the button is held
      if (this.locked || this.dragging) {
        this.lookX += e.movementX;
        this.lookY += e.movementY;
        this.lookOwner.mouse(e.movementX, e.movementY, this.frame.look);
      }
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      this.events.emit('input.pointer_lock', { locked: this.locked });
    });
    document.addEventListener('pointerlockerror', () => {
      this.locked = false;
    });
  }

  /** Calls the handler whenever the action is triggered. Returns a function that unsubscribes. */
  onAction(name: ActionName, handler: () => void): () => void {
    let set = this.handlers.get(name);
    if (!set) this.handlers.set(name, (set = new Set()));
    set.add(handler);
    return () => set.delete(handler);
  }

  /** Is the action held down? Only in the contexts it belongs to. */
  actionDown(name: ActionName): boolean {
    return this.virtualDown.has(name) || (this.frame.held as Set<ActionName>).has(name) || (this.counts(name) && ACTIONS[name].keys.some((k) => this.keys.has(k)));
  }

  /** Raises an action as if its key had been pressed (debug hook, pad). */
  trigger(name: ActionName): void {
    for (const h of [...(this.handlers.get(name) ?? [])]) h();
  }

  /** Debug hook: holds an action down or lets it go. */
  setVirtualAction(name: ActionName, down: boolean): void {
    if (down) this.virtualDown.add(name);
    else this.virtualDown.delete(name);
  }

  private counts(name: ActionName): boolean {
    const where = ACTIONS[name].in;
    return !where || where.includes(this.context());
  }

  private pressed(code: string): void {
    // decided before the first handler runs: a handler may open a menu, and the same press must not act in it
    for (const n of NAMES.filter((a) => ACTIONS[a].keys.includes(code) && this.counts(a))) this.trigger(n);
  }

  requestLock(): void {
    try {
      const p = this.dom.requestPointerLock() as unknown;
      if (p instanceof Promise) p.catch(() => {});
    } catch {
      /* not allowed right now (no user gesture): looking still works by dragging */
    }
  }

  releaseLock(): void {
    if (document.pointerLockElement === this.dom) document.exitPointerLock();
  }

  private keyboard(): Controls {
    const k = this.keys;
    return {
      forward: (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0),
      right: (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
      run: k.has('ShiftLeft') || k.has('ShiftRight'),
      jump: k.has('Space'),
      handbrake: k.has('Space'),
      rise: (k.has('Space') ? 1 : 0) - (k.has('ShiftLeft') || k.has('ShiftRight') ? 1 : 0),
    };
  }

  /** Pedals and wheel in the layout of the car, whatever has the input: for mini-games with a car. */
  drive(): DriveInput {
    const { frame: f, virtual: v } = this;
    const k = this.keyboard();
    const throttle = v?.forward ?? (k.forward || f.throttle);
    return { throttle, brake: Math.max(0, -throttle), steer: 0 - (v?.right ?? (k.right || f.steer)), handbrake: v?.handbrake ?? (k.handbrake || f.handbrake) };
  }

  /** On a bicycle with the pad: how far the left stick is pushed ahead, −1 .. 1; null while keys are used. */
  weight(): number | null {
    return this.device === 'pad' && this.padContext() === 'cycle' ? 0 - this.frame.move.y : null;
  }

  controls(): Controls {
    const real = this.keyboard();
    const f = this.frame;
    const where = this.padContext();
    if (where === 'car' || where === 'cycle') {
      real.forward ||= f.throttle;
      if (!real.right && f.steer) real.stick = true; // the wheel comes from the pad's stick: every position between straight and full counts
      real.right ||= f.steer;
    } else if (where === 'foot' || where === 'arcade' || where === 'air') {
      real.forward ||= -f.move.y;
      real.right ||= f.move.x;
    }
    if (where === 'air') real.rise ||= f.throttle;
    if (where === 'plane') {
      real.forward ||= f.throttle;
      real.right ||= f.move.x;
      // the stick pulled back lifts the nose, as in a real one
      real.rise ||= Number(f.held.has('lift')) - Number(f.held.has('sink')) || f.move.y;
    }
    real.run ||= f.held.has('sprint');
    real.jump ||= f.held.has('jump');
    real.handbrake ||= f.held.has('handbrake');
    const v = this.virtual;
    if (!v) return real;
    return {
      forward: v.forward ?? real.forward,
      right: v.right ?? real.right,
      run: v.run ?? real.run,
      jump: v.jump ?? real.jump,
      handbrake: v.handbrake ?? real.handbrake,
      rise: v.rise ?? real.rise,
    };
  }

  // ---------------------------------------------------------------- controller
  /** Reads the pad and raises its actions. Called by main.ts once per frame, also in menus. */
  pollPad(dt: number, speed01 = 0): void {
    const raw = this.port.raw();
    if (this.capture) {
      const binding = this.capture.hand.update(raw, this.capture.taken);
      this.frame = this.reader.update(null, 'menu', dt);
      if (binding) this.events.emit('controller.captured', { binding });
    }
    const got = this.port.read(raw, this.settings);
    this.notePad(got?.info ?? null);
    if (this.capture) return;
    const lost = raw !== null && !got?.state && this.padContext() === 'menu' && raw.buttons.some((b) => b > 0.5);
    if (lost && !this.unknownDown) this.events.emit('controller.unknown', { id: raw.id });
    this.unknownDown = lost;
    const context = this.padContext();
    const state = got?.state ?? null;
    const seen = state && this.padFilter ? this.padFilter(state, context) : state;
    this.frame = this.reader.update(seen, context, dt, speed01);
    if (this.frame.fresh || seen !== state) this.setDevice('pad');
    else if (this.frame.active && this.device === 'pad') this.mouseTravel = 0; // a bumped table adds nothing up while the pad is in use
    const { move, look, throttle } = this.frame;
    if (context === 'menu' && (move.x || move.y || look.x || look.y || throttle)) this.events.emit('input.menu_sticks', { left: move, right: look, triggers: throttle, dt });
    for (const a of this.frame.pressed) this.raise(a);
  }

  padHeld(action: PadAction): boolean {
    return this.frame.held.has(action);
  }

  /** Camera movement by the stick in radians for this frame; nothing while the mouse has the camera. */
  padLook(dt: number): { right: number; down: number } {
    const l = this.lookOwner.pad(this.frame.look);
    const k = this.settings.sensitivity * dt;
    return { right: l.x * PAD.yawRate * k, down: l.y * PAD.pitchRate * k * (this.settings.invertY ? -1 : 1) };
  }

  /** The stick itself, −1..1, for a head that turns as far as the stick is pushed; null while the mouse has the camera. */
  padStick(): { x: number; y: number } | null {
    const l = this.lookOwner.pad(this.frame.look);
    return this.lookOwner.owner === 'pad' ? { x: l.x, y: l.y * (this.settings.invertY ? -1 : 1) } : null;
  }

  /** 0..1 for tools that aim: how much they may help. Always 0 with keyboard and mouse. */
  aimAssist(): number {
    return this.device === 'pad' ? this.settings.aimAssist : 0;
  }

  shake(s: Parameters<GamepadPort['shake']>[0] | null, quiet = false): void {
    if (s && this.settings.rumble && this.device === 'pad') this.port.shake(s, quiet);
  }

  /** Debug hook / tests: a simulated pad instead of a real one; null takes it away again. */
  injectPad(p: InjectedPad | null): void {
    this.port.injected = p;
  }

  private raise(a: PadAction): void {
    if (a !== 'map') this.trigger(a); // the Interface opens and closes the map from the event
    this.events.emit('input.action', { action: a });
  }

  private setDevice(d: InputDevice): void {
    if (d === 'pad') this.mouseTravel = 0;
    if (d === this.device) return;
    this.device = d;
    if (d === 'keyboard') this.reader.settle(); // what is still held on the pad does not take the hints back
    this.events.emit('input.device', { device: d });
  }

  private notePad(now: PadInfo | null): void {
    const was = this.info;
    if (was?.id === now?.id && was?.usable === now?.usable) return;
    this.info = now;
    if (was && was.id !== now?.id) this.events.emit('input.pad', { connected: false, ...was });
    if (now) this.events.emit('input.pad', { connected: true, ...now });
  }

  private listenForDevices(): void {
    window.addEventListener('keydown', (e) => !e.repeat && this.setDevice('keyboard'), { capture: true }); // also keys the open map keeps for itself
    window.addEventListener('mousedown', () => this.setDevice('keyboard'));
    window.addEventListener('mousemove', (e) => {
      this.mouseTravel += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (this.mouseTravel > 20) this.setDevice('keyboard'); // more than a bumped table
    });
    this.events.on('controller.changed', ({ settings }) => (this.settings = settings));
    this.events.on('controller.capture', ({ active, taken }) => (this.capture = active ? { hand: this.capture?.hand ?? new PadCapture(), taken } : null));
  }

  /** Mouse movement in pixels since the last call. */
  consumeLook(): { dx: number; dy: number } {
    const r = { dx: this.lookX, dy: this.lookY };
    this.lookX = this.lookY = 0;
    return r;
  }

  /** Debug hook / tests: override some or all controls; null gives the keyboard back. */
  setVirtual(v: VirtualControls | null): void {
    this.virtual = v;
  }
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
