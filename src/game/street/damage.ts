// How vehicles wear out: every hard knock takes health, a sick engine smokes and pulls less, a dead one
// does not pull at all. Then the vehicle is fetched anew from the garage or mended at a dealer. Pure.

export const DAMAGE = {
  /** A loss of speed below this (m/s within one moment) is a nudge, not a crash. */
  minDrop: 3.5,
  /** Health lost per m/s above that: 50 km/h into a wall costs a third. */
  perMs: 1 / 40,
  /** As hard as brakes can ever slow a car, m/s²: anything gentler is braking, not a crash. */
  minDecel: 30,
  /** Below this health white smoke, below `dark` black smoke and less pull. */
  /** No single knock costs more than this, and after one the vehicle is spared for a moment: a pile-up is not one long crash. */
  most: 0.3,
  spare: 0.6,
  smoke: 0.5,
  dark: 0.22,
} as const;

/** Health (0..1) a loss of `drop` m/s within `dt` seconds costs; 0 for braking and nudges. */
export function impactLoss(drop: number, dt: number): number {
  if (drop < DAMAGE.minDrop || dt <= 0 || dt > 0.12 || drop / dt < DAMAGE.minDecel) return 0;
  return Math.min(DAMAGE.most, (drop - DAMAGE.minDrop + 1) * DAMAGE.perMs);
}

/** Share of the engine's pull at this health. */
export function powerAt(health: number): number {
  if (health <= 0) return 0;
  return health >= DAMAGE.dark ? 1 : 0.45 + (0.55 * health) / DAMAGE.dark;
}

export type Smoke = 'none' | 'white' | 'black' | 'dead';
export const smokeAt = (health: number): Smoke => (health <= 0 ? 'dead' : health < DAMAGE.dark ? 'black' : health < DAMAGE.smoke ? 'white' : 'none');

/** Health per vehicle id; a vehicle nobody has hit is sound. */
export class Health {
  private left = new Map<string, number>();

  get(id: string): number {
    return this.left.get(id) ?? 1;
  }

  /** Returns the health after the knock. */
  hit(id: string, loss: number): number {
    const now = Math.max(0, this.get(id) - Math.max(0, loss));
    this.left.set(id, now < 0.02 ? 0 : now);
    return this.get(id);
  }

  mend(id: string): void {
    this.left.delete(id);
  }

  toJSON(): Record<string, number> {
    return Object.fromEntries([...this.left].map(([id, h]) => [id, Math.round(h * 1000) / 1000]));
  }

  restore(raw: unknown): void {
    this.left.clear();
    if (!raw || typeof raw !== 'object') return;
    for (const [id, h] of Object.entries(raw)) if (typeof h === 'number' && h >= 0 && h < 1) this.left.set(id, h);
  }
}
