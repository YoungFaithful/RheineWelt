// The controller as both Player (reads it) and Interface (draws and sets it) know it: names of
// the buttons, the one table "which button does what", the settings and how a pad without the
// standard layout is described. No browser access here. docs/contracts/runtime.md, "Controller".
import { isNumber, recordOf } from './check';

/** Actions a pad can raise (names: src/core/actions.ts). */
export type PadAction =
  | 'sprint' | 'jump' | 'interact' | 'decline' | 'accelerate' | 'brake' | 'handbrake' | 'lookBehind' | 'aim' | 'fire' | 'holdBreath'
  | 'toolNext' | 'toolPrev' | 'radioNext' | 'radioPrev' | 'map' | 'bag' | 'pause'
  | 'menuUp' | 'menuDown' | 'menuLeft' | 'menuRight' | 'menuConfirm' | 'menuBack' | 'recover' | 'camera'
  | 'horn' | 'mapSize' | 'mapJump' | 'radioTape' | 'radioPower' | 'volumeUp' | 'volumeDown' | 'lift' | 'sink' | 'phone' | 'again' | 'tabPrev' | 'tabNext' | 'drumLeft';

export type InputDevice = 'keyboard' | 'pad';

/** Buttons in the order of the browser's "standard" layout: the index is the button number. */
export const PAD_BUTTONS = [
  'cross', 'circle', 'square', 'triangle', 'L1', 'R1', 'L2', 'R2', 'share', 'options', 'L3', 'R3', 'up', 'down', 'left', 'right', 'home', 'touch',
] as const;
export type PadButton = (typeof PAD_BUTTONS)[number];
/** What can be drawn as a symbol: the buttons and the two sticks. */
export type PadSymbol = PadButton | 'LS' | 'RS';

/** Who gets the presses: start screen and pause menu, a dialogue or list (input frozen), on foot, in the car, in what has one more button (two wheels, boats, the tipper), in the helicopter, in the plane, an arcade. */
export type PadContext = 'menu' | 'dialogue' | 'foot' | 'car' | 'cycle' | 'air' | 'plane' | 'arcade';

export interface PadBinding {
  action: PadAction;
  buttons: PadButton[];
  /** press (default): at once. tap: on letting go, unless it was held long enough for a `hold` action of the same button. */
  how?: 'press' | 'tap' | 'hold';
  /** Seconds, for `hold`. */
  after?: number;
  /** press: raised again and again while held, like a direction in a menu. */
  repeat?: boolean;
}

const SHARED: PadBinding[] = [
  { action: 'map', buttons: ['touch', 'share'], how: 'tap' },
  { action: 'recover', buttons: ['touch', 'share'], how: 'hold', after: 0.8 },
  { action: 'camera', buttons: ['L3'], how: 'hold', after: 0.4 },
  { action: 'phone', buttons: ['L3'], how: 'tap' },
  { action: 'pause', buttons: ['options'] },
];

const DRIVE: PadBinding[] = [
  { action: 'interact', buttons: ['triangle'], how: 'tap' },
  { action: 'again', buttons: ['triangle'], how: 'hold', after: 0.45 },
  { action: 'accelerate', buttons: ['R2'] },
  { action: 'brake', buttons: ['L2'] },
  { action: 'handbrake', buttons: ['square', 'R1'] },
  { action: 'sprint', buttons: ['cross'] }, // the nitro; on two wheels the sprint
  { action: 'lookBehind', buttons: ['R3'] },
  { action: 'horn', buttons: ['L1'] },
  { action: 'bag', buttons: ['circle'] },
];

/** The one table of the layout. Menu directions also come from the left stick, with a repeat. */
export const PAD_BINDINGS: Record<PadContext, PadBinding[]> = {
  foot: [
    { action: 'interact', buttons: ['triangle'] },
    { action: 'decline', buttons: ['circle'] },
    { action: 'sprint', buttons: ['cross'] },
    { action: 'jump', buttons: ['square'] },
    { action: 'aim', buttons: ['L2'] },
    { action: 'fire', buttons: ['R2'] },
    { action: 'toolNext', buttons: ['L1'], how: 'tap' },
    { action: 'toolPrev', buttons: ['R1'] },
    { action: 'lookBehind', buttons: ['R3'] },
    { action: 'bag', buttons: ['up'] },
    { action: 'mapSize', buttons: ['down'] },
    ...SHARED,
  ],
  car: [
    ...DRIVE,
    { action: 'radioNext', buttons: ['right'], how: 'tap' },
    { action: 'radioPrev', buttons: ['left'], how: 'tap' },
    { action: 'radioTape', buttons: ['right'], how: 'hold', after: 0.5 },
    { action: 'radioPower', buttons: ['left'], how: 'hold', after: 0.5 },
    { action: 'volumeUp', buttons: ['up'], repeat: true },
    { action: 'volumeDown', buttons: ['down'], repeat: true },
    ...SHARED,
  ],
  cycle: [...DRIVE, ...SHARED],
  air: [
    { action: 'interact', buttons: ['triangle'] },
    { action: 'lift', buttons: ['R2'] },
    { action: 'sink', buttons: ['L2'] },
    { action: 'lookBehind', buttons: ['R3'] },
    { action: 'bag', buttons: ['circle'] },
    ...SHARED,
  ],
  plane: [
    { action: 'interact', buttons: ['triangle'] },
    { action: 'accelerate', buttons: ['R2'] },
    { action: 'brake', buttons: ['L2'] },
    { action: 'lift', buttons: ['cross'] }, // the stick does it too: back = nose up
    { action: 'sink', buttons: ['square'] },
    { action: 'lookBehind', buttons: ['R3'] },
    { action: 'bag', buttons: ['circle'] },
    ...SHARED,
  ],
  arcade: [
    { action: 'fire', buttons: ['R2', 'cross'] },
    { action: 'handbrake', buttons: ['square', 'R1'] }, // mini-games with a car
    { action: 'holdBreath', buttons: ['L2'] },
    { action: 'drumLeft', buttons: ['L1'] }, // drums and firing desk; their other three are L2, R1 and R2 as above
    { action: 'decline', buttons: ['circle'] },
    { action: 'bag', buttons: ['up'] },
    { action: 'pause', buttons: ['options'] },
  ],
  dialogue: [
    { action: 'interact', buttons: ['cross', 'triangle'] },
    { action: 'decline', buttons: ['circle'] },
    { action: 'pause', buttons: ['options'] },
  ],
  menu: [
    { action: 'mapJump', buttons: ['square'] }, // on the map screen
    { action: 'menuConfirm', buttons: ['cross'] },
    { action: 'menuBack', buttons: ['circle'] },
    { action: 'tabPrev', buttons: ['L1'] },
    { action: 'tabNext', buttons: ['R1'] },
    { action: 'map', buttons: ['touch', 'share'], how: 'tap' }, // closes it again
    { action: 'pause', buttons: ['options'] },
  ],
};

/** First button for an action, for prompts; null = the pad has none there. */
export function padButtonFor(action: PadAction, context: PadContext): PadButton | null {
  return PAD_BINDINGS[context].find((b) => b.action === action)?.buttons[0] ?? null;
}

// ------------------------------------------------------------------ pads without the standard layout
/** One control of an unknown pad: a button number, or an axis with its value at rest and fully used. */
export type RawBinding = { button: number } | { axis: number; rest: number; value: number };
export type StickAxis = 'LX' | 'LY' | 'RX' | 'RY';
type MapTarget = PadButton | StickAxis;
export type PadMapping = Partial<Record<MapTarget, RawBinding>>;

/** The questions of the remap screen, in order. Sticks are asked for right and down (the positive ends). */
export const REMAP_STEPS: { target: MapTarget; symbol: PadSymbol; text: string }[] = [
  { target: 'cross', symbol: 'cross', text: 'Bestätigen, Rennen, Nitro' },
  { target: 'circle', symbol: 'circle', text: 'Zurück und Tasche' },
  { target: 'square', symbol: 'square', text: 'Springen und Handbremse' },
  { target: 'triangle', symbol: 'triangle', text: 'Sprechen, Einsteigen' },
  { target: 'LX', symbol: 'LS', text: 'Gehen und Lenken: linken Stick nach rechts drücken' },
  { target: 'LY', symbol: 'LS', text: 'Gehen: linken Stick nach unten drücken' },
  { target: 'RX', symbol: 'RS', text: 'Umsehen: rechten Stick nach rechts drücken' },
  { target: 'RY', symbol: 'RS', text: 'Umsehen: rechten Stick nach unten drücken' },
  { target: 'R2', symbol: 'R2', text: 'Gas geben' },
  { target: 'L2', symbol: 'L2', text: 'Bremsen und Rückwärts' },
  { target: 'R1', symbol: 'R1', text: 'Handbremse (zweite Taste)' },
  { target: 'L1', symbol: 'L1', text: 'Hupe' },
  { target: 'options', symbol: 'options', text: 'Pause' },
  { target: 'share', symbol: 'share', text: 'Karte und Zurücksetzen' },
  { target: 'L3', symbol: 'L3', text: 'Handy und Ansicht (linken Stick eindrücken)' },
  { target: 'R3', symbol: 'R3', text: 'Nach hinten sehen (rechten Stick eindrücken)' },
  { target: 'up', symbol: 'up', text: 'Steuerkreuz nach oben' },
  { target: 'down', symbol: 'down', text: 'Steuerkreuz nach unten' },
  { target: 'left', symbol: 'left', text: 'Steuerkreuz nach links' },
  { target: 'right', symbol: 'right', text: 'Steuerkreuz nach rechts' },
];

export function sameBinding(a: RawBinding, b: RawBinding): boolean {
  if ('button' in a || 'button' in b) return 'button' in a && 'button' in b && a.button === b.button;
  return a.axis === b.axis && Math.abs(a.value - b.value) < 0.25;
}

// ------------------------------------------------------------------ settings
export interface ControllerSettings {
  /** Factor on the turning speed of the camera. */
  sensitivity: number;
  invertY: boolean;
  rumble: boolean;
  labels: 'playstation' | 'letters';
  /** 0..1, how much later tools may help aiming with the pad. Keyboard and mouse: always 0. */
  aimAssist: number;
  /** Layouts of pads without the standard mapping, by the pad's name. */
  mappings: Record<string, PadMapping>;
}

export const DEFAULT_CONTROLLER: ControllerSettings = { sensitivity: 1, invertY: false, rumble: true, labels: 'playstation', aimAssist: 0.35, mappings: {} };

/** Fills gaps and drops nonsense, so an old or damaged entry never breaks the controls. */
export function cleanController(raw: unknown): ControllerSettings {
  const r = recordOf(raw) as Partial<Record<keyof ControllerSettings, unknown>>;
  const d = DEFAULT_CONTROLLER;
  const num = (v: unknown, lo: number, hi: number, def: number): number => (isNumber(v) ? Math.min(hi, Math.max(lo, v)) : def);
  return {
    sensitivity: num(r.sensitivity, 0.2, 4, d.sensitivity),
    invertY: typeof r.invertY === 'boolean' ? r.invertY : d.invertY,
    rumble: typeof r.rumble === 'boolean' ? r.rumble : d.rumble,
    labels: r.labels === 'letters' ? 'letters' : 'playstation',
    aimAssist: num(r.aimAssist, 0, 1, d.aimAssist),
    mappings: { ...(recordOf(r.mappings) as Record<string, PadMapping>) },
  };
}
