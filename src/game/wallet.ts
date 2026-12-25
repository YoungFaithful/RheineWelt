// The player's named values: whole numbers that are saved, never negative. Only
// `money` (cents) is spent; `ruf` and `aerger` are counted.

import { isNumber } from '../core/check';

const VALUE_LIMITS = {
  money: Number.MAX_SAFE_INTEGER,
  ruf: Number.MAX_SAFE_INTEGER,
  aerger: 100,
} as const;
type ValueName = keyof typeof VALUE_LIMITS;

export class Wallet {
  private values: Record<ValueName, number> = { money: 0, ruf: 0, aerger: 0 };

  get(name: ValueName): number {
    return this.values[name];
  }

  set(name: ValueName, value: unknown): void {
    this.values[name] = isNumber(value) ? Math.min(VALUE_LIMITS[name], Math.max(0, Math.round(value))) : 0;
  }

  /** Returns what was really added after the limits. */
  add(name: ValueName, delta: number): number {
    const before = this.values[name];
    this.set(name, before + delta);
    return this.values[name] - before;
  }

  canPay(cents: number): boolean {
    return this.values.money >= cents;
  }

  /** Takes the money, or takes nothing and returns false. */
  pay(cents: number): boolean {
    if (cents < 0 || !Number.isInteger(cents) || !this.canPay(cents)) return false;
    this.values.money -= cents;
    return true;
  }
}
