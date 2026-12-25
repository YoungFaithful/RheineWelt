// What the player owns: counts per item with limits, and the effects of shoes, bags and
// coffee. Pure logic.
import { isNumber, recordOf } from '../core/check';
import type { BalanceDef, GoodDef } from '../core/types';

const STACKS = new Set(['consumable', 'empties', 'gift']);

export interface RunningEffect {
  item: string;
  /** In played seconds. */
  until: number;
}

export class Inventory {
  private counts = new Map<string, number>();
  effect: RunningEffect | null = null;

  constructor(
    private def: (id: string) => GoodDef,
    private balance: BalanceDef,
  ) {}

  count(id: string): number {
    return this.counts.get(id) ?? 0;
  }

  has(id: string, n: number): boolean {
    return this.count(id) >= n;
  }

  limit(id: string): number {
    const kind = this.def(id).kind;
    if (kind === 'empties') return this.emptiesLimit();
    return STACKS.has(kind) ? this.balance.stackLimit : 1;
  }

  /** How many more fit. Empties of all sorts share one limit. */
  room(id: string): number {
    const held = this.def(id).kind === 'empties' ? this.total('empties') : this.count(id);
    return Math.max(0, this.limit(id) - held);
  }

  /** Adds as many as fit and returns how many that were. */
  add(id: string, n = 1): number {
    const put = Math.min(n, this.room(id));
    if (put > 0) this.counts.set(id, this.count(id) + put);
    return put;
  }

  /** Takes exactly n, or nothing. */
  take(id: string, n = 1): boolean {
    const have = this.count(id);
    if (have < n) return false;
    if (have === n) this.counts.delete(id);
    else this.counts.set(id, have - n);
    return true;
  }

  /** Everything owned, in the order it was first got. */
  list(): { def: GoodDef; count: number }[] {
    return [...this.counts].map(([id, count]) => ({ def: this.def(id), count }));
  }

  canUse(id: string): boolean {
    const d = this.def(id);
    return d.kind === 'consumable' && !!d.effect?.seconds && this.has(id, 1);
  }

  /** Uses one up. Only the newest effect counts. Returns what is left over, if there is room for it. */
  use(id: string, now: number): { leaves: string | null } | null {
    if (!this.canUse(id)) return null;
    const d = this.def(id);
    this.take(id);
    this.effect = { item: id, until: now + d.effect!.seconds! };
    return { leaves: d.leaves && this.add(d.leaves) ? d.leaves : null };
  }

  /** Ends the effect when its time is over; true when something changed. */
  expire(now: number): boolean {
    if (!this.effect || now < this.effect.until) return false;
    this.effect = null;
    return true;
  }

  runFactor(): number {
    let f = this.effect ? (this.def(this.effect.item).effect?.runFactor ?? 1) : 1;
    for (const { def } of this.worn()) f *= def.effect?.runFactor ?? 1;
    return Math.min(this.balance.maxRunFactor, f);
  }

  // ---------------------------------------------------------------- saving
  toJSON(): Record<string, number> {
    return Object.fromEntries(this.counts);
  }

  /** Unknown items are dropped, too large counts cut. Gear first: the bag decides how many bottles fit. */
  restore(items: unknown, effect: unknown, known: { has(id: string): boolean }): void {
    this.counts.clear();
    const entries = Object.entries(recordOf(items)).filter(([id, n]) => known.has(id) && Number.isInteger(n) && (n as number) > 0) as [string, number][];
    for (const gear of [true, false]) for (const [id, n] of entries) if ((this.def(id).kind === 'gear') === gear) this.add(id, n);
    const e = effect as Partial<RunningEffect> | null;
    this.effect = e && typeof e.item === 'string' && known.has(e.item) && isNumber(e.until) ? { item: e.item, until: e.until } : null;
  }

  // ---------------------------------------------------------------- helpers
  private worn(): { def: GoodDef; count: number }[] {
    return this.list().filter(({ def }) => def.kind === 'gear' || def.kind === 'clothing');
  }

  private emptiesLimit(): number {
    return Math.max(this.balance.emptiesLimit, ...this.worn().map(({ def }) => def.effect?.emptiesLimit ?? 0));
  }

  private total(kind: string): number {
    return this.list().reduce((n, i) => n + (i.def.kind === kind ? i.count : 0), 0);
  }
}
