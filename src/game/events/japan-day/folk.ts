// Who comes to the Japan day: what they wear, hold and do. The crowd itself is the shared one (../shared/crowd).
import * as THREE from 'three';
import { costume, type Costume } from '../shared/crowd/costumes';
import type { Move } from '../shared/crowd/moves';
import { ball, box, cone, drape, lathe, Sewing, type Paint } from '../shared/crowd/wear';

const s = (t: number, n = 1, off = 0): number => Math.sin((t * n + off) * 2 * Math.PI);
const both = (make: (k: 1 | -1, side: 'R' | 'L') => void): void => (make(1, 'R'), make(-1, 'L'));

/** One stroke of a drummer: the stick goes up, stops, comes down hard. `t` 0 = on the skin. */
const swing = (t: number): number => (t < 0.55 ? Math.sin((t / 0.55) * (Math.PI / 2)) : Math.max(0, 1 - ((t - 0.55) / 0.35) ** 2));

/**
 * Nobody among the visitors ever lifts a straight arm, forwards or upwards, not even on the way from one pose to the next: an arm that
 * comes up to the shoulder is bent at the elbow by more than a right angle, and both arms do the same. The elbow stays well below the
 * shoulder: with the elbow as high as the shoulder even a bent arm looks straight from behind. Kept by tests/unit/japan-day/poses.test.ts. Only the drummers on the stage (`stage`) raise their sticks high, as such drummers do.
 */
export const MOVES: Readonly<Record<string, Move>> = {
  /** Holds a telephone before the eyes with both hands, elbows low. */
  phone: { clip: 'idle', seconds: 1.5, there: true, arms: (aim, t) => both((k, side) => {
    aim(`${side}_UpperArm`, k * 0.3, -0.5 + 0.02 * s(t), -0.74);
    aim(`${side}_Forearm`, k * -0.32, 1, 0.03 * s(t, 2));
  }) },
  /** Camera with both hands before the face, elbows low. */
  camera: { clip: 'idle', seconds: 1.5, there: true, arms: (aim, t) => both((k, side) => {
    aim(`${side}_UpperArm`, k * 0.32, -0.56 + 0.02 * s(t), -0.7);
    aim(`${side}_Forearm`, k * -0.5, 0.95, -0.1);
  }) },
  /** Both hands before the mouth. */
  gasp: { clip: 'idle', seconds: 1.5, there: true, arms: (aim, t) => both((k, side) => {
    aim(`${side}_UpperArm`, k * 0.3, -0.55 + 0.04 * s(t), -0.75);
    aim(`${side}_Forearm`, k * -0.5, 0.8, -0.1);
  }) },
  /** Glad: both fists beside the chin, elbows low. */
  joy: { clip: 'idle', seconds: 1.6, arms: (aim, t) => both((k, side) => {
    aim(`${side}_UpperArm`, k * 0.66, -0.62 + 0.08 * s(t, 2), -0.32);
    aim(`${side}_Forearm`, k * -0.08, 1, -0.08 + 0.08 * s(t, 2, 0.1));
  }), up: (t) => 0.04 * Math.abs(s(t, 1)) },
  /** Something held upright before the chest: parasol, lantern, fan. */
  hold: { clip: 'idle', seconds: 1.5, there: true, arms: (aim, t) => {
    aim('R_UpperArm', 0.24, -0.92, -0.2);
    aim('R_Forearm', 0.02, 0.32 + 0.04 * s(t), -0.92);
  } },
  /** Cross-legged on a blanket. */
  floor: { clip: 'idle', seconds: 1.5, there: true, up: () => -0.8, arms: (aim, t) => both((k, side) => {
    aim(`${side}_Thigh`, k * 0.62, 0.02, -0.8);
    aim(`${side}_Calf`, k * -0.9, -0.12, -0.15);
    aim(`${side}_UpperArm`, k * 0.3, -0.85, k > 0 ? -0.45 : 0.35);
    aim(`${side}_Forearm`, k * 0.1, k > 0 ? -0.3 + 0.03 * s(t) : -0.9, k > 0 ? -0.9 : 0.3);
  }) },
  /** A child on somebody's shoulders, clapping. */
  riding: { clip: 'idle', seconds: 1.5, there: true, up: () => -0.92, arms: (aim, t) => both((k, side) => {
    aim(`${side}_Thigh`, k * 0.32, -0.25, -0.9);
    aim(`${side}_Calf`, k * 0.02, -1, -0.1);
    aim(`${side}_UpperArm`, k * 0.35, -0.8, -0.45);
    aim(`${side}_Forearm`, k * (0.2 * s(t, 5) - 0.3), 0.6, -0.7);
  }) },
  /** Holds the child's feet. */
  carries: { clip: 'idle', seconds: 1.5, there: true, arms: (aim) => both((k, side) => {
    aim(`${side}_UpperArm`, k * 0.45, -0.72, -0.5);
    aim(`${side}_Forearm`, k * -0.45, 0.72, -0.5);
  }) },
  /** At the big drum, first half the right stick, second half the left; the phase is set from outside, so that it falls on the beat. */
  taiko: { clip: 'idle', seconds: 2, stage: true, arms: (aim, t) => {
    // the hand that waits is at the ready, so that both arms work all the time
    const ready = 0.45;
    const [r, l] = t < 0.5 ? [swing(t * 2), ready] : [ready, swing(t * 2 - 1)];
    both((k, side) => {
      const up = k > 0 ? r : l;
      aim(`${side}_UpperArm`, k * (0.28 + 0.2 * up), -0.75 + 1.58 * up, -0.55 - 0.05 * up);
      aim(`${side}_Forearm`, k * (-0.1 + 0.05 * up), -0.03 + 1.05 * up, -1 + 0.8 * up);
    });
  } },
  /** Both sticks high over the head between two pieces. */
  sticksUp: { clip: 'idle', seconds: 0.5, there: true, stage: true, arms: (aim) => both((k, side) => {
    aim(`${side}_UpperArm`, k * 0.5, 0.8, -0.2);
    aim(`${side}_Forearm`, k * 0.1, 1, -0.1);
  }) },
};

/**
 * What the crowd learns. Its table has one row per moment, movement and figure, and a graphics chip takes no picture higher than 16384
 * rows: a higher one stays empty and nobody is seen. So what nobody does here is learnt with a single moment.
 */
const NOT_HERE = ['cheer', 'wave', 'beer', 'march', 'drum', 'horn', 'sitWave', 'throw', 'speak', 'shout'] as const;
export const LEARNT: Readonly<Record<string, Move>> = { ...MOVES, ...Object.fromEntries(NOT_HERE.map((m) => [m, { clip: 'idle', seconds: 0.05 }])) };

const DARK = '#1b1b20';
const WOOD = '#c89a5c';
/** Upright things in the hand are fastened a little before the fingers. */
const hand = (): Sewing => new Sewing('right');
const sleeves = (sew: Sewing, paint: Paint, long: number): Sewing => {
  for (const side of ['left', 'right'] as const) sew.on(side).add(new THREE.CylinderGeometry(0.05, 0.075 + long * 0.12, 0.12 + long * 0.35, 8, 1, true), paint, [0, 0.0 - long * 0.12, 0.1], [0.5, 0, 0], [0.7, 1, 1.25]);
  return sew;
};
const headband = (): Sewing => new Sewing('head').add(new THREE.TorusGeometry(0.108, 0.013, 5, 18), '#f3f0e8', [0, 0.165, 0.008], [Math.PI / 2 - 0.12, 0, 0], [0.96, 1.08, 1.5]).add(box(0.03, 0.09, 0.012), '#f3f0e8', [0.03, 0.12, 0.135], [0.35, 0, 0.35]).add(box(0.03, 0.09, 0.012), '#f3f0e8', [-0.02, 0.12, 0.135], [0.35, 0, -0.25]);
const parasol = (paint: Paint, rib: Paint): Sewing => {
  const sew = hand().add(new THREE.CylinderGeometry(0.011, 0.011, 0.95, 5), WOOD, [0, 0.4, 0]).add(new THREE.CylinderGeometry(0.02, 0.56, 0.2, 20, 1, true), paint, [0.02, 0.82, 0.02], [0.12, 0, 0.08]);
  return sew.add(new THREE.CylinderGeometry(0.3, 0.345, 0.018, 20, 1, true), rib, [0.02, 0.815, 0.02], [0.12, 0, 0.08]).add(ball(0.03, 6), DARK, [0.02, 0.93, 0.02]);
};

export const WEAR: Readonly<Record<string, () => Sewing>> = {
  /** Folding telephone of 2005: the lit screen faces its owner. */
  flip: () => hand().add(box(0.05, 0.09, 0.014), '#9aa2ac', [0, 0.01, 0], [0.1, 0, 0]).add(box(0.05, 0.09, 0.012), '#8a929e', [0, 0.1, 0.008], [-0.12, 0, 0]).add(box(0.038, 0.05, 0.003), 'glow #a9c8ff', [0, 0.102, 0.017], [-0.12, 0, 0]),
  /** Small silver digital camera with its screen at the back. */
  digicam: () => hand().add(box(0.1, 0.062, 0.028), '#b9bec6', [-0.05, 0.05, 0]).add(new THREE.CylinderGeometry(0.02, 0.022, 0.03, 10), '#6d727a', [-0.06, 0.05, -0.026], [Math.PI / 2, 0, 0]).add(box(0.052, 0.04, 0.003), 'glow #b9d2ff', [-0.055, 0.05, 0.016]),
  camcorder: () => hand().add(box(0.06, 0.075, 0.13), '#3a3d44', [0, 0.05, 0]).add(new THREE.CylinderGeometry(0.026, 0.028, 0.05, 10), DARK, [0, 0.055, -0.085], [Math.PI / 2, 0, 0]).add(box(0.075, 0.055, 0.004), 'glow #9cc0ff', [-0.075, 0.06, 0.03], [0, 0.3, 0]),
  /** Cotton kimono: the wrapped skirt, the sleeves, the collar and the broad belt with its bow. */
  yukata: () => sleeves(new Sewing('hip').add(drape([[0.165, 0.36, 0], [0.175, 0.2, 0], [0.175, 0.08, 0], [0.2, -0.12, 0], [0.205, -0.5, 0], [0.2, -0.84, 0.01]], 1, 0.03), 'A', [0, 0, 0], [0, 0, 0], [1, 1, 1.12]), 'A', 1)
    .on('hip').add(lathe([[0.183, 0.09], [0.189, 0.17], [0.18, 0.27]], 18), 'B', [0, 0, 0], [0, 0, 0], [1, 1, 0.82]).add(box(0.24, 0.13, 0.07), 'B', [0, 0.2, 0.17]).add(box(0.09, 0.2, 0.03), 'B', [0.04, 0.05, 0.175], [0.05, 0, 0.12])
    .on('chest').add(box(0.035, 0.3, 0.012), '#f3efe6', [0.045, 0.02, -0.142], [-0.12, 0, 0.36]).add(box(0.035, 0.3, 0.012), '#f3efe6', [-0.045, 0.02, -0.146], [-0.12, 0, -0.36]),
  /** Short festival coat with a sign on the back. */
  happi: () => sleeves(new Sewing('chest').add(drape([[0.15, 0.12, 0], [0.215, 0.03, 0], [0.215, -0.25, 0], [0.24, -0.52, 0]], 0.9, 0.04), 'A', [0, 0, 0], [0, 0, 0], [1, 1, 1.0]).add(new THREE.CylinderGeometry(0.085, 0.085, 0.006, 18), '#f3efe6', [0, -0.08, 0.163], [Math.PI / 2, 0, 0]).add(new THREE.CylinderGeometry(0.058, 0.058, 0.008, 18), 'B', [0, -0.08, 0.164], [Math.PI / 2, 0, 0]), 'A', 0.25)
    .on('chest').add(box(0.045, 0.56, 0.012), 'B', [0.075, -0.18, -0.165], [0.05, 0, 0.06]).add(box(0.045, 0.56, 0.012), 'B', [-0.075, -0.18, -0.165], [0.05, 0, -0.06]).on('hip').add(new THREE.TorusGeometry(0.19, 0.018, 5, 20), '#f3efe6', [0, 0.1, 0], [Math.PI / 2, 0, 0], [1, 0.84, 1]),
  headband,
  sticks: () => {
    const sew = new Sewing('right');
    for (const side of ['right', 'left'] as const) sew.on(side).add(new THREE.CylinderGeometry(0.015, 0.018, 0.4, 7), '#e4c48c', [0, 0.02, -0.17], [-Math.PI / 2 + 0.15, 0, 0]);
    return sew;
  },
  judo: () => new Sewing('hip').add(drape([[0.17, 0.34, 0], [0.18, 0.12, 0], [0.21, -0.2, 0]], 1, 0.05), '#f1eee6', [0, 0, 0], [0, 0, 0], [1, 1, 1.1]).add(new THREE.TorusGeometry(0.182, 0.02, 5, 20), 'B', [0, 0.1, 0], [Math.PI / 2, 0, 0], [1, 0.84, 1]).add(box(0.035, 0.2, 0.012), 'B', [0.05, -0.01, -0.165], [0.1, 0, 0.25]).add(box(0.035, 0.2, 0.012), 'B', [-0.05, -0.01, -0.165], [0.1, 0, -0.25]),
  parasolRed: () => parasol('#b3231d', '#f0e2c0'),
  parasolBlue: () => parasol('#2b3f7d', '#f0e2c0'),
  uchiwa: () => hand().add(new THREE.CylinderGeometry(0.006, 0.008, 0.16, 5), WOOD, [0, 0.03, 0]).add(new THREE.CylinderGeometry(0.115, 0.115, 0.006, 18), '#f4efe2', [0, 0.2, 0], [Math.PI / 2, 0, 0]).add(new THREE.CylinderGeometry(0.055, 0.055, 0.009, 16), '#c4211c', [0, 0.2, 0], [Math.PI / 2, 0, 0]),
  chochin: () => hand().add(new THREE.CylinderGeometry(0.008, 0.008, 0.45, 5), WOOD, [0, 0.05, -0.16], [-1.2, 0, 0]).add(ball(0.11, 12), 'glow #ff7a35', [0, -0.08, -0.38], [0, 0, 0], [1, 1.25, 1]).add(new THREE.CylinderGeometry(0.06, 0.06, 0.025, 12), DARK, [0, 0.06, -0.38]).add(new THREE.CylinderGeometry(0.06, 0.06, 0.025, 12), DARK, [0, -0.22, -0.38]),
  kasa: () => new Sewing('head').add(cone(0.27, 0.15, 20), '#c9a55e', [0, 0.255, 0.01]),
  /** Helmet of a suit of armour, with its crescent, and the plates at shoulder and hip. */
  kabuto: () => {
    const sew = new Sewing('head').add(new THREE.SphereGeometry(0.13, 14, 7, 0, 2 * Math.PI, 0, Math.PI / 2), DARK, [0, 0.15, 0.012], [0, 0, 0], [1, 1.05, 1.1]).add(drape([[0.13, 0.15, 0.02], [0.17, 0.05, 0.03], [0.2, -0.02, 0.04]], 0.66), 'B').add(box(0.17, 0.012, 0.09), DARK, [0, 0.165, -0.13], [0.25, 0, 0]);
    sew.add(new THREE.TorusGeometry(0.14, 0.013, 5, 16, Math.PI), '#d9a93a', [0, 0.34, -0.125], [0, 0, Math.PI], [1, 1, 0.5]);
    sew.on('chest').add(box(0.34, 0.36, 0.05), 'B', [0, -0.12, -0.15]).add(box(0.36, 0.36, 0.05), 'B', [0, -0.12, 0.14]);
    for (const k of [-1, 1]) sew.add(box(0.05, 0.24, 0.22), 'B', [k * 0.26, -0.02, 0], [0, 0, k * 0.3]).add(box(0.056, 0.02, 0.226), '#d9a93a', [k * 0.255, 0.05, 0], [0, 0, k * 0.3]);
    sew.on('hip');
    for (let i = 0; i < 7; i++) { const a = (i / 7) * 2 * Math.PI; sew.add(box(0.15, 0.27, 0.03), 'B', [Math.sin(a) * 0.23, -0.12, Math.cos(a) * 0.2], [0.18 * Math.cos(a), a, 0]); }
    return sew;
  },
  bow: () => new Sewing('head').add(cone(0.05, 0.12, 6), 'B', [0.07, 0.25, 0.03], [0, 0, 1.9]).add(cone(0.05, 0.12, 6), 'B', [-0.07, 0.25, 0.03], [0, 0, -1.9]).add(ball(0.025, 6), 'B', [0, 0.25, 0.03]),
};

const JEANS = [['#2f4058', '#000000'], ['#23262d', '#000000'], ['#4a5c78', '#000000'], ['#6b6458', '#000000'], ['#8a8172', '#000000'], ['#1d1f26', '#000000']] as const;
const SHIRTS = [['#e8e4da', '#000000'], ['#b8372e', '#000000'], ['#27486f', '#000000'], ['#2f5d45', '#000000'], ['#1f2026', '#000000'], ['#8f9aa6', '#000000'], ['#d98d9b', '#000000'], ['#c9b36a', '#000000'], ['#6d4c7d', '#000000'], ['#4f8fb0', '#000000'], ['#a8552f', '#000000'], ['#7d8a5a', '#000000'], ['#d9cdb4', '#000000'], ['#5b2f3a', '#000000']] as const;
const STRIPED = [['#e8e4da', '#27486f'], ['#8f9aa6', '#e8e4da'], ['#b8372e', '#e8e4da'], ['#1f2026', '#5b616c'], ['#2f5d45', '#d9cdb4'], ['#d9cdb4', '#a8552f']] as const;
const CHECKED = [['#8f3a34', '#e4d8c4'], ['#34547c', '#dfe3e6'], ['#4d6a4c', '#e2d9b8'], ['#6b5a4a', '#cbb894'], ['#39414f', '#8f9aa6']] as const;
const YUKATA = [['#233a72', '#e8c54a'], ['#f0ece2', '#b9302c'], ['#c9486a', '#f0ece2'], ['#5a3f86', '#e7c35a'], ['#2f7a78', '#e98b5a'], ['#dc8fa8', '#6a2f55'], ['#22242e', '#c4342c']] as const;
const HAPPI = [['#24479a', '#1b1b20'], ['#b3231d', '#1b1b20'], ['#1f2742', '#b3231d']] as const;

const day = (wear: readonly string[] = [], often = 1): Costume => costume(SHIRTS, 'plain', JEANS, 'plain', wear, { often });
export const COSTUMES: Readonly<Record<string, Costume>> = {
  visitor: day(),
  striped: costume(STRIPED, 'stripes', JEANS, 'plain', []),
  checked: costume(CHECKED, 'checks', JEANS, 'plain', []),
  /** In the figure's own clothes. */
  own: costume(['#000000', '#000000'], 'own', ['#000000', '#000000'], 'own', []),
  flip: day(['flip']), digicam: day(['digicam']), camcorder: day(['camcorder']),
  fan: day(['uchiwa']), kasa: day(['kasa']),
  yukata: costume(YUKATA, 'plain', YUKATA, 'plain', ['yukata']),
  yukataRed: costume(YUKATA, 'plain', YUKATA, 'plain', ['yukata', 'parasolRed']),
  yukataBlue: costume(YUKATA, 'plain', YUKATA, 'plain', ['yukata', 'parasolBlue']),
  yukataFan: costume(YUKATA, 'plain', YUKATA, 'plain', ['yukata', 'uchiwa', 'bow']),
  yukataLight: costume(YUKATA, 'plain', YUKATA, 'plain', ['yukata', 'chochin']),
  happi: costume(HAPPI, 'plain', [['#f0ece2', '#000000'], ['#22242e', '#000000']], 'plain', ['happi', 'headband']),
  drummer: costume(HAPPI[0], 'plain', ['#22242e', '#000000'], 'plain', ['happi', 'headband', 'sticks']),
  judo: costume(['#f1eee6', '#1b1b20'], 'plain', ['#f1eee6', '#000000'], 'plain', ['judo']),
  samurai: costume([['#22242e', '#8c1f1b'], ['#22242e', '#24407c'], ['#22242e', '#2d2f36']], 'plain', ['#22242e', '#000000'], 'plain', ['kabuto']),
};

/** Who stands in the crowd, with what he does: weight, costume, movements; `woman` = only she. */
type Lot = readonly [number, string, readonly string[], boolean?];
export const BY_DAY: readonly Lot[] = [
  [7, 'visitor', ['idle', 'idle', 'clap', 'joy']], [3.4, 'own', ['idle', 'idle', 'clap', 'joy']], [1.4, 'checked', ['idle', 'clap']], [1.2, 'striped', ['idle', 'clap']], [1.2, 'digicam', ['camera']], [0.5, 'camcorder', ['camera']], [0.8, 'flip', ['phone']], [0.8, 'fan', ['hold']], [0.4, 'kasa', ['idle']],
  [1.1, 'yukata', ['idle', 'clap'], true], [0.6, 'yukataRed', ['hold'], true], [0.4, 'yukataBlue', ['hold'], true], [0.6, 'yukataFan', ['hold'], true], [1, 'happi', ['idle', 'clap']], [0.4, 'judo', ['idle', 'clap']], [0.15, 'samurai', ['guard']],
];
export const BY_NIGHT: readonly Lot[] = [
  [6, 'visitor', ['idle', 'idle', 'idle', 'gasp', 'joy', 'clap']], [3, 'own', ['idle', 'idle', 'idle', 'gasp', 'joy', 'clap']], [1.1, 'checked', ['idle', 'gasp']], [0.9, 'striped', ['idle', 'idle', 'gasp']], [2.2, 'digicam', ['camera', 'phone']], [0.8, 'camcorder', ['camera']], [2.6, 'flip', ['phone']], [0.6, 'fan', ['hold']],
  [1.2, 'yukata', ['idle', 'gasp'], true], [0.5, 'yukataLight', ['hold'], true], [0.6, 'yukataFan', ['hold'], true], [0.8, 'happi', ['idle', 'joy']], [0.2, 'judo', ['idle']],
];
export const KINDS = ['man_jacket', 'man_denim', 'man_senior', 'man_sweater', 'man_argyle', 'teen_schulle', 'teen_mo', 'woman_leather', 'woman_dress', 'woman_senior', 'woman_pink', 'woman_blazer', 'woman_cardigan', 'woman_skirt'] as const;

/** What somebody wears who sits on the steps or on a blanket. */
export function clothes(random: () => number): string {
  const r = random();
  return r < 0.46 ? 'visitor' : r < 0.77 ? 'own' : r < 0.89 ? 'checked' : 'striped';
}

export function visitor(list: readonly Lot[], random: () => number): { kind: string; costume: string; move: string; size: number; pace: number; chance: number } {
  let r = random() * list.reduce((n, l) => n + l[0], 0);
  const lot = list.find((l) => (r -= l[0]) < 0) ?? list[0]!;
  const kinds = lot[3] ? KINDS.filter((k) => k.startsWith('woman')) : KINDS;
  return { kind: kinds[Math.floor(random() * kinds.length)]!, costume: lot[1], move: lot[2][Math.floor(random() * lot[2].length)]!, size: (lot[3] ? 0.92 : 0.95) + random() * 0.1, pace: 0.85 + random() * 0.3, chance: random() };
}
