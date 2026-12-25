// The state of vehicles that are not in the world just now, by their ids: a garage may put one away and
// bring another out under the same id. The player keeps it (src/player/player.ts) and saves it.
import { type Damage, noDamage, readDamage } from './rules';

/** Ids the game made up for a vehicle of the moment; the next one of that number is another vehicle. */
const NAMELESS = /^auto-extra-/;

export class Stored {
  /** null = known, and sound. */
  private known = new Map<string, Damage | null>();

  has(id: string): boolean {
    return this.known.has(id);
  }

  get(id: string): Damage | null {
    return this.known.get(id) ?? null;
  }

  /** It leaves the world. */
  put(id: string, damage: Damage | null): void {
    if (!NAMELESS.test(id)) this.known.set(id, damage);
  }

  /** It comes into the world, in this state. */
  take(id: string): Damage | null {
    const d = this.get(id);
    this.known.delete(id);
    return d;
  }

  save(): Record<string, Damage> | undefined {
    return this.known.size ? Object.fromEntries([...this.known].map(([id, d]) => [id, d ?? noDamage()])) : undefined;
  }

  /** From the save: those put away, and those in the world, which take theirs when they are made. */
  load(saved: { stored?: unknown; vehicles?: Record<string, { damage?: unknown }> } | null): void {
    this.known.clear();
    const away = saved?.stored;
    if (away && typeof away === 'object') for (const [id, d] of Object.entries(away)) this.known.set(id, readDamage(d));
    for (const [id, v] of Object.entries(saved?.vehicles ?? {})) this.known.set(id, readDamage(v.damage));
  }
}
