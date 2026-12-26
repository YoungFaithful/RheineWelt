// When the white lady of the castle tower shows herself, and where. Pure: the whole night follows from its number.

/** An opening of the tower: where it is seen from outside. */
export interface Opening {
  /** Compass-like angle round the tower, degrees: 0 east, 90 south. */
  deg: number;
  y: number;
  /** 'window' = a pale shape behind the panes, 'gallery' = she walks from arch to arch. */
  kind: 'window' | 'gallery';
}

export interface Glimpse {
  opening: Opening;
  /** 0..1, how clearly she is seen. */
  strength: number;
  /** Metres she has drifted to the left from the middle of the opening. */
  drift: number;
}

/** Seconds: she is there this long, and away this long. */
const STAYS = [7, 13] as const;
const AWAY = [9, 24] as const;
/** Fades in and out over this. */
const FADE = 2.4;
/** Whoever comes nearer to the tower than this sees her go. */
export const SHY = 14;
/** Metres per second along the gallery, and how far a window lets her sway. */
const WALKS = 0.34;
const SWAYS = 0.16;

const dice = (i: number, k: number): number => {
  const v = Math.sin(i * 57.3 + k * 113.9) * 43758.5453;
  return v - Math.floor(v);
};

/** Openings that can be seen from `from` (degrees round the tower): not more than `wide` degrees round the corner. */
export const facing = (all: readonly Opening[], from: number, wide = 62): Opening[] => all.filter((o) => Math.abs(((o.deg - from + 540) % 360) - 180) < wide);

export class Apparition {
  private time = 0;
  private turn = 0;
  private from = 0;
  private until: number;
  private at: Opening | null = null;
  private last: Opening | null = null;
  /** 1 = as she likes, falls to 0 when somebody comes close. */
  private calm = 1;

  constructor(private readonly all: readonly Opening[], private readonly night: number) {
    // the first time comes soon, for whoever has come to see her
    this.until = 5;
  }

  /** `from`: where the viewer stands round the tower, degrees; `away`: metres to the tower; `night`: she walks only when it is dark. */
  step(dt: number, from: number, away: number, dark: boolean): Glimpse | null {
    this.time += dt;
    this.calm = Math.min(1, Math.max(0, this.calm + (away < SHY || !dark ? -dt / 0.6 : dt / 3)));
    if (this.time >= this.until) this.change(from, dark && away >= SHY);
    const { at } = this;
    if (!at) return null;
    const t = this.time - this.from;
    const strength = Math.min(1, t / FADE, (this.until - this.time) / FADE) * this.calm;
    if (strength <= 0) return null;
    const way = dice(this.night, this.turn * 7 + 5) < 0.5 ? -1 : 1;
    const drift = at.kind === 'gallery' ? way * (t - (this.until - this.from) / 2) * WALKS : Math.sin(t * 0.7) * SWAYS;
    return { opening: at, strength, drift };
  }

  private change(from: number, may: boolean): void {
    this.turn++;
    const r = dice(this.night, this.turn);
    this.from = this.time;
    if (this.at || !may) {
      if (this.at) this.last = this.at;
      this.at = null;
      this.until = this.time + AWAY[0] + (AWAY[1] - AWAY[0]) * r;
      return;
    }
    // never twice at the same place, and only where he can see it
    const seen = facing(this.all, from);
    const other = seen.filter((o) => o !== this.last);
    const choice = other.length ? other : seen;
    this.at = choice.length ? choice[Math.floor(dice(this.night, this.turn + 400) * choice.length)]! : null;
    this.until = this.time + STAYS[0] + (STAYS[1] - STAYS[0]) * r;
  }
}
