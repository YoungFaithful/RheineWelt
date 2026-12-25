// Buying and handing in, without drawing: which rows a shop shows and what they do.
import type { MenuRow } from '../core/events';
import { formatEuro, toCents } from '../core/money';
import type { GoodDef, ShopDef } from '../core/types';
import type { Inventory } from './inventory';
import type { Wallet } from './wallet';

export interface ShopContext {
  item: (id: string) => GoodDef;
  wallet: Wallet;
  inventory: Inventory;
}

interface Bought {
  /** What is now in the inventory (a tin becomes its tries). */
  item: GoodDef;
  count: number;
  cents: number;
}

function priceOf(shop: ShopDef, item: string, ctx: Pick<ShopContext, 'item'>): number {
  return toCents(shop.sells.find((s) => s.item === item)?.price ?? ctx.item(item).price ?? 0);
}

/** Why it cannot be bought now, or null. */
export function whyNot(shop: ShopDef, item: string, ctx: ShopContext): string | null {
  if (!shop.sells.some((s) => s.item === item)) return 'Gibt es hier nicht';
  const got = received(ctx.item(item));
  if (ctx.inventory.room(got.item) < got.count) return ctx.inventory.limit(got.item) === 1 ? 'Hast du schon' : 'Mehr kannst du nicht tragen';
  const missing = priceOf(shop, item, ctx) - ctx.wallet.get('money');
  return missing > 0 ? `Dir fehlen ${formatEuro(missing)}` : null;
}

/** All or nothing: money and thing change together. */
export function buy(shop: ShopDef, item: string, ctx: ShopContext): Bought | null {
  if (whyNot(shop, item, ctx)) return null;
  const cents = priceOf(shop, item, ctx);
  if (!ctx.wallet.pay(cents)) return null;
  const got = received(ctx.item(item));
  ctx.inventory.add(got.item, got.count);
  return { item: ctx.item(got.item), count: got.count, cents };
}

/** Empties this shop takes, and what they bring. */
export function empties(shop: ShopDef, ctx: ShopContext): { count: number; cents: number; items: [string, number][] } {
  const items = ctx.inventory
    .list()
    .filter(({ def }) => def.kind === 'empties' && (shop.buys?.includes(def.id) || shop.buys?.includes('kind:empties')))
    .map(({ def, count }): [string, number] => [def.id, count]);
  return { count: items.reduce((n, [, c]) => n + c, 0), cents: items.reduce((n, [id, c]) => n + c * toCents(ctx.item(id).sellPrice ?? 0), 0), items };
}

/** Hands in all empties at once. */
export function handIn(shop: ShopDef, ctx: ShopContext): { count: number; cents: number } | null {
  const e = empties(shop, ctx);
  if (!e.count) return null;
  for (const [id, n] of e.items) ctx.inventory.take(id, n);
  ctx.wallet.add('money', e.cents);
  return { count: e.count, cents: e.cents };
}

export function goodsRows(shop: ShopDef, ctx: ShopContext): MenuRow[] {
  return shop.sells.map(({ item }) => {
    const d = ctx.item(item);
    const reason = whyNot(shop, item, ctx);
    return {
      id: `buy:${item}`,
      label: d.name,
      detail: d.info,
      price: priceOf(shop, item, ctx),
      owned: ctx.inventory.count(received(d).item),
      enabled: reason === null,
      ...(reason ? { reason } : {}),
    };
  });
}

function received(d: GoodDef): { item: string; count: number } {
  return d.gives ?? { item: d.id, count: 1 };
}
