// The guests of the terraces: who sits at which table, by season, hour and weather. They come from the crowd that events
// share (docs/dev/event-crowd.md), in their own summer clothes.
import type * as THREE from 'three';
import { Crowds, type CrowdOptions, type Lot, type Reveller } from '../../game/events/shared/crowd';
import { costume, type Costume } from '../../game/events/shared/crowd/costumes';
import type { Move } from '../../game/events/shared/crowd/moves';
import type { FigureLibrary } from '../../people/library';
import type { Bank } from './bank';
import type { Seat } from './plan';
import { Strollers, strolling, type Stroll } from './strollers';

export const KINDS = ['man_office', 'man_red', 'man_argyle', 'man_sweater', 'man_vest', 'man_senior', 'woman_pink', 'woman_cardigan', 'woman_skirt', 'woman_sport', 'woman_dress', 'woman_senior'];
/** Fewer kinds under way: each is a drawing of its own at every distance. */
const WALKERS = ['man_office', 'man_red', 'man_senior', 'man_sweater', 'woman_pink', 'woman_cardigan', 'woman_skirt', 'woman_sport'];
/** Height of the hips over the figure's own ground in the sitting movement. */
const HIPS = 0.47;
/** How much further out the finer bodies go in a picture. */
const FINE = 5;
const TAU = 2 * Math.PI;

export const MOVES: Record<string, Move> = {
  /** Both hands at the table. */
  atTable: {
    clip: 'sit', seconds: 1.7, there: true,
    arms: (aim, t) => {
      for (const k of [-1, 1]) {
        const side = k < 0 ? 'L' : 'R';
        aim(`${side}_UpperArm`, k * 0.3, -0.8, -0.55);
        aim(`${side}_Forearm`, k * -0.45, 0.12 + 0.05 * Math.sin((t + k * 0.2) * TAU), -0.85);
      }
    },
  },
  /** Tells a story with one hand. */
  tells: {
    clip: 'sit', seconds: 2.6,
    arms: (aim, t) => {
      const wave = Math.sin(t * TAU);
      aim('R_UpperArm', 0.4, -0.78, -0.5);
      aim('R_Forearm', 0.15 + 0.35 * wave, 0.45 + 0.25 * Math.sin(2 * t * TAU), -0.8);
      aim('L_UpperArm', -0.25, -0.85, -0.45);
      aim('L_Forearm', 0.45, 0.1, -0.85);
    },
  },
  talks: {
    clip: 'idle', seconds: 2.8,
    arms: (aim, t) => {
      const wave = Math.sin(t * TAU);
      aim('R_UpperArm', 0.35, -0.85, -0.35);
      aim('R_Forearm', 0.1 + 0.3 * wave, 0.2 + 0.25 * Math.sin(2 * t * TAU), -0.85);
    },
  },
  /** Bends an arm with a full glass, writes the bill with the other. */
  serves: {
    clip: 'idle', seconds: 1.6, there: true,
    arms: (aim, t) => {
      aim('R_UpperArm', 0.35, -0.75, -0.55), aim('R_Forearm', 0.05, 0.35 + 0.06 * Math.sin(t * TAU), -0.9);
      aim('L_UpperArm', -0.25, -0.9, -0.3), aim('L_Forearm', 0.2, -0.05, -0.95);
    },
  },
  /** Arms crossed. */
  listens: {
    clip: 'idle', seconds: 1.5, there: true,
    arms: (aim) => {
      aim('R_UpperArm', 0.3, -0.9, -0.3), aim('R_Forearm', -0.85, 0.2, -0.5);
      aim('L_UpperArm', -0.3, -0.9, -0.3), aim('L_Forearm', 0.85, 0.05, -0.55);
    },
  },
  /** Both arms on the rail. */
  leans: {
    clip: 'idle', seconds: 1.5, there: true,
    arms: (aim) => {
      for (const k of [-1, 1]) aim(`${k < 0 ? 'L' : 'R'}_UpperArm`, k * 0.35, -0.72, -0.62), aim(`${k < 0 ? 'L' : 'R'}_Forearm`, k * -0.45, 0.08, -0.9);
    },
  },
  /** Lifts the glass now and then. */
  drinks: {
    clip: 'sit', seconds: 2.2, there: true,
    arms: (aim, t) => {
      const lift = Math.max(0, Math.sin(t * TAU)) ** 3;
      aim('R_UpperArm', 0.3, -0.75 + 0.2 * lift, -0.6);
      aim('R_Forearm', -0.25 - 0.1 * lift, 0.12 + 1.1 * lift, -0.9 + 0.35 * lift);
      aim('L_UpperArm', -0.25, -0.85, -0.45);
      aim('L_Forearm', 0.45, 0.1, -0.85);
    },
  },
};

const plain = (tops: [string, string][], legs: [string, string][], wear: string[] = []): Costume => costume(tops, 'plain', legs, 'plain', wear);
const TOPS: [string, string][] = [['#f1efe9', '#f1efe9'], ['#7fa3c7', '#ffffff'], ['#c9d3da', '#ffffff'], ['#a8322b', '#ffffff'], ['#30496b', '#ffffff'], ['#d9b45a', '#ffffff'], ['#6f8c62', '#ffffff'], ['#d98f9c', '#ffffff'], ['#33343a', '#ffffff']];
const LEGS: [string, string][] = [['#3d516e', '#ffffff'], ['#8a7a5e', '#ffffff'], ['#2a2b31', '#ffffff'], ['#5a6a7d', '#ffffff']];
const own = (wear: string[] = []): Costume => costume(['#000000', '#000000'], 'own', ['#000000', '#000000'], 'own', wear);
const COSTUMES = { waiter: plain([['#f4f3ee', '#ffffff']], [['#17181b', '#ffffff']], ['beerR']), own: own(), ownGlass: own(['beerR']), summer: plain(TOPS, LEGS), summerGlass: plain(TOPS, LEGS, ['beerR']) };

/** Month 1–12, hour 0–24. */
export interface Now {
  month: number;
  hour: number;
  rain: boolean;
}

/** Share of the seats that are taken: full on a summer evening, a few hardy ones in winter, nobody at night. */
export function taken(now: Now): number {
  const { month: m, hour: h } = now;
  const warm = m >= 5 && m <= 9 ? 1 : m === 4 || m === 10 ? 0.55 : 0.1;
  const day = h >= 11 && h < 17 ? 0.55 : h >= 17 && h < 24 ? 0.9 : h < 1 ? 0.45 : 0;
  return warm * day * (now.rain ? 0.35 : 1);
}

const dice = (i: number, k: number): number => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Who sits on these seats when `share` of them are taken; without `table` nothing is there to lean on. */
export function guests(b: Bank, seats: readonly Seat[], share: number, table = true): Reveller[] {
  const out: Reveller[] = [];
  seats.forEach((q, i) => {
    // whole tables rather than single people
    const group = Math.floor(q.s / 2.5) * 7 + Math.round(q.d);
    if (dice(group, 1) * 0.7 + dice(i, 2) * 0.3 > share) return;
    const p = b.at(q.s, q.d);
    const [tx, tz] = b.dir(q.s);
    // where he looks: cos along the wall, sin out to the river
    const [c, n] = [Math.cos(q.face), Math.sin(q.face)];
    const [x, z] = [tx * c - tz * n, tz * c + tx * n];
    const glass = dice(i, 3) < (table ? 0.35 : 0.2);
    const kind = KINDS[Math.floor(dice(i, 4) * KINDS.length)]!;
    const dyed = dice(i, 5) < 0.6;
    out.push({
      x: p.x, z: p.z, y: b.floor(q.s, q.d) + q.y - HIPS, heading: Math.atan2(-x, -z) + (dice(i, 6) - 0.5) * (table ? 0.5 : 0.9), kind,
      costume: `${dyed ? 'summer' : 'own'}${glass ? 'Glass' : ''}`, move: glass ? 'drinks' : (table ? ['atTable', 'tells', 'sit', 'atTable'] : ['sit', 'sit', 'tells', 'sit'])[Math.floor(dice(i, 7) * 4)]!,
      size: 0.95 + dice(i, 8) * 0.08, pace: 0.8 + dice(i, 9) * 0.4, chance: dice(i, 10),
    });
  });
  return out;
}

const somebody = (i: number, k: number): Pick<Reveller, 'kind' | 'costume' | 'size' | 'pace' | 'chance'> => ({
  kind: KINDS[Math.floor(dice(i, k) * KINDS.length)]!, costume: dice(i, k + 1) < 0.65 ? 'summer' : 'own', size: 0.94 + dice(i, k + 2) * 0.1, pace: 0.8 + dice(i, k + 3) * 0.4, chance: dice(i, k + 4),
});

/** Groups that stand and talk, turned to each other. */
export function inGroups(list: readonly (readonly [number, number, number])[], share: number, groundAt: (x: number, z: number) => number | null): Reveller[] {
  return list.flatMap(([x, z, n], g) => {
    if (dice(g, 21) > share * 1.1) return [];
    const r = n === 2 ? 0.42 : 0.34 + 0.14 * n;
    return Array.from({ length: n }, (_, k) => {
      const t = (k / n) * 2 * Math.PI + dice(g, 22) * 6 + (dice(g * 9 + k, 23) - 0.5) * 0.5;
      const [px, pz] = [x + Math.sin(t) * r, z + Math.cos(t) * r];
      // heading 0 looks to −z: from there to the middle
      return { ...somebody(g * 9 + k, 24), x: px, z: pz, y: groundAt(px, pz) ?? groundAt(x, z) ?? 0, heading: t + (dice(g * 9 + k, 30) - 0.5) * 0.4, move: (['talks', 'idle', 'listens'] as const)[(k + g) % 3]! };
    });
  });
}

/** Two waiters to a terrace, glasses in the hand, at the tables of the free ways. */
export function waiters(b: Bank, share: number): Reveller[] {
  if (share < 0.2) return [];
  return b.data.bars.filter((q) => q.to > 0).flatMap((q, i) => [0.24, 0.7].map((t, k) => {
    const [s, d] = [q.from + (q.to - q.from) * t, 5.1 + k * 3.1];
    const [p, [tx, tz]] = [b.at(s, d), b.dir(s)];
    return { ...somebody(i * 2 + k, 61), kind: ['man_red', 'woman_skirt', 'man_sweater', 'woman_pink'][(i + k) % 4]!, costume: 'waiter', move: 'serves', x: p.x, z: p.z, y: b.floor(s, d), heading: Math.atan2(-tx, -tz) + (k ? Math.PI : 0) + 0.6 };
  }));
}

/** People at the railing who look at the river, by twos and threes. */
export function atRail(b: Bank, share: number): Reveller[] {
  const out: Reveller[] = [];
  for (let i = 0, s = 3; s < b.length - 2; i++, s += 0.62 + dice(i, 41) * 0.25) {
    if (dice(Math.floor(i / 3), 42) > share * 0.6) continue;
    const [p, [tx, tz]] = [b.at(s, -0.72), b.dir(s)];
    out.push({ ...somebody(i, 43), x: p.x, z: p.z, y: b.deck(s, -0.72), heading: Math.atan2(tz, -tx) + (dice(i, 48) - 0.5) * 0.5, move: dice(i, 49) < 0.6 ? 'leans' : 'idle' });
  }
  return out;
}

/** A place with seats, or people who stand. */
export type Terrace = { id: string; make(share: number): Reveller[]; steps?: undefined; from?: undefined } | Seated;
interface Seated {
  id: string;
  bank: Bank;
  seats: readonly Seat[];
  make?: undefined;
  /** Open steps instead of tables: fewer people, and nobody after dark in the cold months. */
  steps?: boolean;
  /** Nobody lower than this. */
  from?: number;
}

/** Fills and empties the terraces. */
export class Guests {
  private crowds: Crowds | null = null;
  private lots = new Map<string, { lot: Lot | null; share: number; due: number }>();

  /** Only for pictures: see photo.ts. */
  private extra: { crowds: Crowds; lot: Lot } | null = null;

  private strollers: Strollers | null = null;
  private taken: ((x: number, z: number) => boolean) | null = null;

  /** `ways` = where people walk up and down, on `ground`. */
  constructor(private library: FigureLibrary, private scene: THREE.Object3D, ways: readonly Stroll[], ground: (x: number, z: number) => number | null) {
    void Crowds.make(library, { kinds: KINDS, only: ['idle', 'sit', 'walk'], moves: MOVES, costumes: COSTUMES }).then((c) => {
      this.crowds = c;
      this.strollers = new Strollers(c, ways, WALKERS, ground);
      this.strollers.keepOff(this.taken);
      scene.add(this.strollers.root);
    });
  }

  /** None of ours sits, stands or walks where `taken` says yes: an event has the place, with people of its own. */
  keepOff(taken: ((x: number, z: number) => boolean) | null): void {
    this.taken = taken;
    this.strollers?.keepOff(taken);
    for (const l of this.lots.values()) l.share = -1; // made anew with the next picture
  }

  /** `open` = the terraces that stand now. */
  update(dt: number, open: readonly Terrace[], now: Now, camera: THREE.PerspectiveCamera): void {
    if (!this.crowds) return;
    for (const [id, l] of this.lots) if (!open.some((t) => t.id === id)) {
      l.lot?.drop();
      this.lots.delete(id);
    }
    for (const t of open) {
      const share = taken(now) * (t.steps ? 0.62 : 1);
      let l = this.lots.get(t.id);
      if (!l) this.lots.set(t.id, (l = { lot: null, share: -1, due: 0 }));
      l.due -= dt;
      // tables fill and empty every half minute at most; at once when the place comes in
      if (share === l.share || (l.share >= 0 && l.share > 0 === share > 0 && (Math.abs(share - l.share) < 0.08 || l.due > 0))) continue;
      l.lot?.drop();
      const list = t.make ? t.make(share) : [...guests(t.bank, t.seats, share, !t.steps), ...(t.steps ? [] : waiters(t.bank, share))];
      const dry = list.filter((g) => (t.from === undefined || g.y > t.from) && !this.taken?.(g.x, g.z));
      Object.assign(l, { share, due: 30, lot: dry.length ? this.crowds.lot(`riverside ${t.id}`, dry) : null });
      if (l.lot) this.scene.add(l.lot.root);
    }
    this.strollers?.update(dt, strolling(now), camera.position);
    this.crowds.update(dt, camera);
    this.extra?.crowds.update(dt, camera);
  }

  /** More people for a picture, in a crowd of their own. */
  async more(own: CrowdOptions, make: (kinds: readonly string[]) => Reveller[]): Promise<void> {
    const crowds = await Crowds.make(this.library, { kinds: KINDS, only: ['idle', 'walk'], ...own });
    this.drop();
    // large pictures want finer bodies further out
    crowds.detail = FINE;
    if (this.crowds) this.crowds.detail = FINE;
    const lot = crowds.lot('riverside for pictures', make(KINDS));
    this.extra = { crowds, lot };
    this.scene.add(lot.root);
  }
  drop(): void {
    if (this.crowds) this.crowds.detail = 1;
    this.extra?.lot.drop();
    this.extra = null;
  }

  get count(): number {
    return (this.strollers?.count ?? 0) + [...this.lots.values()].reduce((n, l) => n + (l.lot?.list.length ?? 0), 0);
  }
}
