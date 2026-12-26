// Pieces the panels have in common, so that a model's file only says what is its own.
import type { Dial, Disc, Lamp, Needle, Sign } from '../format';

export const [RED, GREEN, BLUE, AMBER] = ['#ff3b2a', '#3fd46a', '#4a8cff', '#ffb02a'];
const COLOURS: Record<Sign, string> = {
  left: GREEN, right: GREEN, beam: BLUE, lights: GREEN, brake: RED, pads: AMBER, oil: RED, battery: RED, engine: AMBER, fuel: AMBER, water: RED, glow: AMBER, abs: AMBER, airbag: RED, belt: RED, fogRear: AMBER, stability: AMBER, washer: AMBER,
};
export const lamp = (sign: Sign, x: number, y: number, size = 0.007): Lamp => ({ sign, x, y, size, colour: COLOURS[sign] });
/** Lamps in a row from the left, `gap` apart. */
export const row = (signs: readonly Sign[], x: number, y: number, gap: number, size?: number): Lamp[] => signs.map((s, i) => lamp(s, x + i * gap, y, size));

export const disc = (x: number, y: number, r: number, face: string, rim: Disc['rim'] = null, sunk = 0.006): Disc => ({ x, y, r, face, rim, sunk });
export const needle = (colour: string, more: Partial<Needle> = {}): Needle => ({ colour, long: 0.9, tail: 0, wide: 0.05, tip: 0.03, cap: 0.13, capColour: '#141516', ...more });

type Must = 'shows' | 'x' | 'y' | 'r' | 'from' | 'to' | 'most' | 'step' | 'needle';
export const dial = (d: Pick<Dial, Must> & Partial<Dial>): Dial => ({ least: 0, fine: 2, figures: '#f2f2ee', ticks: '#f2f2ee', size: 0.13, out: 0.72, long: 0.86, short: 0.91, edge: 0.98, ...d });
