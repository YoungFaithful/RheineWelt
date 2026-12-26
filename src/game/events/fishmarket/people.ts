// Who is at the fish market: people who sell, buy, eat and look, and the crier on his trailer. Movements over the clips of the people pack.
import { costume } from '../shared/crowd/costumes';
import type { Reveller } from '../shared/crowd';
import { ball, box, lathe, Sewing, tube } from '../shared/crowd/wear';
import type { Move } from '../shared/crowd/moves';
import { MOVES as BANK } from '../../../world/riverside/guests';
import type { Stall } from './stalls';

export const KINDS = ['man_office', 'man_red', 'man_senior', 'man_sweater', 'man_vest', 'woman_pink', 'woman_cardigan', 'woman_skirt', 'woman_sport', 'woman_senior'];
const TAU = 2 * Math.PI;
const TOPS: [string, string][] = [['#f1efe9', '#ffffff'], ['#5d87b5', '#ffffff'], ['#a8322b', '#ffffff'], ['#dfc37a', '#ffffff'], ['#6f8c62', '#ffffff'], ['#33343a', '#ffffff'], ['#c9793f', '#ffffff'], ['#30496b', '#ffffff']];
const LEGS: [string, string][] = [['#3f5676', '#ffffff'], ['#8a7a5e', '#ffffff'], ['#2a2b31', '#ffffff']];
/** What people carry home, in the left hand. */
export const CARRIED = {
  shopper: () => new Sewing('left').add(box(0.09, 0.3, 0.26), '#f2f1ec', [0, -0.27, 0]).add(box(0.094, 0.05, 0.264), '#2a5fa8', [0, -0.22, 0]).add(tube([[0, -0.12, -0.07], [0, -0.01, 0], [0, -0.12, 0.07]], 0.008, 6, 4), '#f2f1ec'),
  basket: () => new Sewing('left').add(lathe([[0.02, -0.38], [0.13, -0.36], [0.17, -0.2], [0.155, -0.2], [0.1, -0.3]], 14), '#b98a4e', [0, 0, 0], [0, 0, 0], [0.8, 1, 1.15]).add(tube([[0, -0.2, -0.18], [0, 0, 0], [0, -0.2, 0.18]], 0.012, 8, 5), '#9a6f3a').add(ball(0.09, 8), '#5b8a3a', [0, -0.2, 0.05], [0, 0, 0], [0.9, 0.7, 1]),
  apron: () => new Sewing('hip').add(lathe([[0.2, -0.42], [0.185, -0.1], [0.165, 0.1]], 16), '#2a5fa8', [0, 0, 0], [0, 0, 0], [1, 1, 0.86]),
};
export const COSTUMES = {
  shopping: costume(TOPS, 'plain', LEGS, 'plain', ['shopper'], { perhaps: ['straw'] }), basket: costume(TOPS, 'plain', LEGS, 'plain', ['basket']),
  summer: costume(TOPS, 'plain', LEGS, 'plain', []), own: costume(['#000000', '#000000'], 'own', ['#000000', '#000000'], 'own', []), beer: costume(TOPS, 'plain', LEGS, 'plain', ['beerR']),
  seller: costume([['#f4f3ee', '#2a5fa8'], ['#2a5fa8', '#ffffff'], ['#f4f3ee', '#b5191d']], 'plain', [['#26303f', '#ffffff']], 'plain', ['apron']), crier: costume([['#c8271e', '#ffffff']], 'plain', [['#26303f', '#ffffff']], 'plain', ['apron']),
};

export const MOVES: Record<string, Move> = {
  talks: BANK.talks!,
  /** Behind the counter: weighs, wraps, hands over. */
  sells: {
    clip: 'idle', seconds: 2.6,
    arms: (aim, t) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.3, -0.8, -0.5);
        aim(`${side}_Forearm`, k * (-0.2 + 0.3 * Math.sin((t + (k + 1) * 0.2) * TAU)), 0.05 + 0.2 * Math.sin((2 * t + k * 0.1) * TAU), -0.85);
      }
    },
  },
  /** A roll in both hands, a bite now and then. */
  eats: {
    clip: 'idle', seconds: 2.4,
    arms: (aim, t) => {
      const bite = Math.max(0, Math.sin(t * TAU)) ** 4;
      for (const k of [-1, 1]) aim(`${k < 0 ? 'L' : 'R'}_UpperArm`, k * 0.3, -0.85, -0.4 - 0.1 * bite), aim(`${k < 0 ? 'L' : 'R'}_Forearm`, k * -0.5, 0.3 + 0.75 * bite, -0.75 + 0.2 * bite);
    },
  },
  /** The crier praises what he holds, elbows bent. */
  cries: {
    clip: 'idle', seconds: 1.8,
    arms: (aim, t) => {
      aim('R_UpperArm', 0.5, -0.65, -0.5), aim('R_Forearm', 0.2 + 0.35 * Math.sin(t * TAU), 0.75, -0.45);
      aim('L_UpperArm', -0.4, -0.8, -0.35), aim('L_Forearm', 0.25, 0.25 + 0.15 * Math.sin(2 * t * TAU), -0.85);
    },
  },
};

const dice = (i: number, k: number): number => {
  const v = Math.sin(i * 73.1 + k * 191.3) * 43758.5453;
  return v - Math.floor(v);
};
const somebody = (i: number): Pick<Reveller, 'kind' | 'size' | 'pace' | 'chance'> => ({ kind: KINDS[Math.floor(dice(i, 1) * KINDS.length)]!, size: 0.94 + dice(i, 2) * 0.1, pace: 0.8 + dice(i, 3) * 0.4, chance: dice(i, 4) });

/** Sellers behind each counter and customers before it. */
export function atStalls(stalls: readonly Stall[], ground: (x: number, z: number) => number): Reveller[] {
  return stalls.flatMap((q, i) => {
    const [c, s] = [Math.cos(q.heading), Math.sin(q.heading)];
    // u along the counter, w out to the customers
    const at = (u: number, w: number): { x: number; z: number; y: number } => {
      const [x, z] = [q.x - u * c - w * s, q.z + u * s - w * c];
      return { x, z, y: ground(x, z) };
    };
    const out: Reveller[] = [];
    for (let k = 0; k < 2; k++) out.push({ ...somebody(i * 20 + k), ...at(-0.9 + k * 1.7, -0.55), y: at(0, 0).y + (q.kind === 'van' ? 0.5 : 0), heading: q.heading, costume: 'seller', move: 'sells' });
    const many = 2 + Math.floor(dice(i, 9) * 4);
    for (let k = 0; k < many; k++) {
      const n = i * 20 + 4 + k;
      const row = k > 2 ? 1 : 0;
      out.push({ ...somebody(n), ...at(-1.5 + (k % 3) * 1.4 + dice(n, 6) * 0.4, 1.55 + row * 0.75 + dice(n, 7) * 0.25), heading: q.heading + Math.PI + (dice(n, 8) - 0.5) * 0.9, costume: dice(n, 5) < 0.2 ? 'summer' : dice(n, 5) < 0.4 ? 'shopping' : dice(n, 5) < 0.52 ? 'basket' : 'own', move: q.kind === 'van' && dice(n, 10) < 0.5 ? 'eats' : dice(n, 11) < 0.3 ? 'talks' : 'idle' });
    }
    return out;
  });
}

/** Those who watch the crier, in loose rows before the trailer; the middle stays free for the player. */
export function audience(x: number, z: number, ground: (x: number, z: number) => number): Reveller[] {
  const out: Reveller[] = [];
  for (let row = 0; row < 3; row++) for (let k = -4; k <= 4; k++) {
    if (Math.abs(k) < 2) continue;
    const n = 900 + row * 10 + k;
    const [px, pz] = [x + k * 0.85 + dice(n, 1) * 0.3, z - 0.6 - row * 0.95 - dice(n, 2) * 0.3];
    out.push({ ...somebody(n), x: px, z: pz, y: ground(px, pz), heading: Math.PI + k * 0.09, costume: dice(n, 5) < 0.6 ? 'summer' : 'own', move: dice(n, 6) < 0.3 ? 'clap' : dice(n, 6) < 0.6 ? 'eats' : 'idle' });
  }
  return out;
}
