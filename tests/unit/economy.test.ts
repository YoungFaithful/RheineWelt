// Money, things, shops, bottles and saves with the real content files.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildContent } from '../../src/core/content';
import type { ShopDef } from '../../src/core/types';
import { formatDelta, formatEuro, toCents } from '../../src/core/money';
import { Inventory } from '../../src/game/inventory';
import { PickupField } from '../../src/game/pickups';
import { readSave } from '../../src/game/progress';
import { buy, empties, goodsRows, handIn, whyNot, type ShopContext } from '../../src/game/shops';
import { Wallet } from '../../src/game/wallet';
import { WALKER } from '../../src/player/walker';
import { readContent } from './content-helper';

const content = buildContent(readContent());
/** A shop of the test: no shop of the region sells all of these or takes empties. */
const kiosk: ShopDef = { id: 'kiosk', name: 'Kiosk', keeper: 'frau-aydin', sells: ['kaffee', 'limo', 'diabolos', 'turnschuhe'].map((item) => ({ item })), buys: ['pfandflasche'] };
const bakery = content.shops.get('backstube-morgenrot')!;

let wallet: Wallet;
let inv: Inventory;
let shop: ShopContext;
beforeEach(() => {
  wallet = new Wallet();
  inv = new Inventory(content.item, content.balance);
  shop = { item: content.item, wallet, inventory: inv };
});

describe('money', () => {
  it('counts in whole cents', () => {
    expect(toCents(2.2)).toBe(220);
    expect(toCents(1.95)).toBe(195);
    expect(toCents(0.29)).toBe(29);
    for (let i = 0; i < 1000; i++) wallet.add('money', toCents(0.1));
    expect(wallet.get('money')).toBe(10000);
    expect(wallet.pay(10001)).toBe(false);
    expect(wallet.pay(-5)).toBe(false);
    expect(wallet.pay(0.5)).toBe(false);
    expect(wallet.get('money')).toBe(10000);
    expect(wallet.pay(10000)).toBe(true);
    expect(wallet.get('money')).toBe(0);
  });

  it('is written the German way', () => {
    expect(formatEuro(123450)).toBe('1.234,50 €');
    expect(formatEuro(5)).toBe('0,05 €');
    expect(formatEuro(123456789)).toBe('1.234.567,89 €');
    expect(formatDelta(2500)).toBe('+25,00 €');
    expect(formatDelta(-680)).toBe('−6,80 €');
  });

  it('keeps ruf and aerger as values with limits', () => {
    expect(wallet.add('aerger', 250)).toBe(100);
    expect(wallet.add('aerger', -300)).toBe(-100);
    wallet.add('ruf', 15);
    expect([wallet.get('ruf'), wallet.get('aerger')]).toEqual([15, 0]);
    wallet.set('money', 'kaputt');
    expect(wallet.get('money')).toBe(0);
  });
});

describe('inventory', () => {
  it('stacks up to the limits', () => {
    expect(inv.add('kaffee', 12)).toBe(9);
    expect(inv.add('kaffee')).toBe(0);
    expect(inv.add('umhaengetasche', 2)).toBe(1);
    expect(inv.take('kaffee', 10)).toBe(false);
    expect(inv.count('kaffee')).toBe(9);
    expect(inv.take('kaffee', 9)).toBe(true);
    expect(inv.has('kaffee', 1)).toBe(false);
  });

  it('refuses the 11th bottle without the bag, the 26th with it', () => {
    expect(inv.add('pfandflasche', 11)).toBe(10);
    expect(inv.room('pfandflasche')).toBe(0);
    inv.add('umhaengetasche');
    expect(inv.add('pfandflasche', 20)).toBe(15);
    expect(inv.count('pfandflasche')).toBe(25);
  });

  it('lemonade leaves one empty', () => {
    inv.add('limo');
    expect(inv.use('limo', 0)?.leaves).toBe('pfandflasche');
    expect(inv.count('pfandflasche')).toBe(1);
    expect(inv.count('limo')).toBe(0);
    expect(inv.use('limo', 0)).toBeNull();
  });

  it('coffee lasts 90 seconds, only the newest effect counts, everything together is capped', () => {
    inv.add('kaffee');
    inv.add('limo');
    inv.use('kaffee', 100);
    expect(inv.runFactor()).toBeCloseTo(1.15);
    expect(inv.expire(189.9)).toBe(false);
    expect(inv.expire(190)).toBe(true);
    expect(inv.runFactor()).toBe(1);
    inv.add('kaffee');
    inv.use('kaffee', 200);
    inv.use('limo', 210);
    expect(inv.runFactor()).toBeCloseTo(1.1);
    const strong = new Inventory(content.item, { ...content.balance, maxRunFactor: 1.2 });
    strong.add('turnschuhe');
    strong.add('kaffee');
    strong.use('kaffee', 0);
    expect(strong.runFactor()).toBe(1.2);
  });

  it('with sneakers 100 m take an eighth less time (12 % faster)', () => {
    const plain = 100 / (WALKER.runSpeed * inv.runFactor());
    inv.add('turnschuhe');
    const shoes = 100 / (WALKER.runSpeed * inv.runFactor());
    expect(plain / shoes).toBeCloseTo(15.4 / 13.7, 1); // the ratio of the design; its times were for a top speed of 6.5 m/s
    expect(plain / shoes).toBeCloseTo(1.12, 6);
  });

  it('restores saved things and drops what no longer exists', () => {
    inv.restore({ pfandflasche: 20, umhaengetasche: 1, weg: 3, kaffee: -1, limo: 1.5 }, { item: 'weg', until: 5 }, content.items);
    expect(inv.toJSON()).toEqual({ umhaengetasche: 1, pfandflasche: 20 });
    expect(inv.effect).toBeNull();
  });
});

describe('shops', () => {
  it('two pieces of cake cost 5.60', () => {
    wallet.set('money', 2000);
    buy(bakery, 'streuselkuchen', shop);
    buy(bakery, 'streuselkuchen', shop);
    expect(wallet.get('money')).toBe(1440);
    expect(inv.count('streuselkuchen')).toBe(2);
  });

  it('does not sell without enough money and says what is missing', () => {
    wallet.set('money', 50);
    expect(buy(kiosk, 'kaffee', shop)).toBeNull();
    expect(wallet.get('money')).toBe(50);
    expect(inv.count('kaffee')).toBe(0);
    const row = goodsRows(kiosk, shop).find((r) => r.id === 'buy:kaffee')!;
    expect(row).toMatchObject({ enabled: false, price: 220, reason: 'Dir fehlen 1,70 €' });
  });

  it('a tin becomes three tries, and only fits when all three fit', () => {
    wallet.set('money', 5000);
    expect(buy(kiosk, 'diabolos', shop)).toMatchObject({ count: 3, cents: 400 });
    expect(inv.count('diabolos')).toBe(0);
    expect(inv.count('diabolos-schuss')).toBe(3);
    inv.add('diabolos-schuss', 4);
    expect(whyNot(kiosk, 'diabolos', shop)).toMatch(/nicht tragen/);
    expect(buy(kiosk, 'diabolos', shop)).toBeNull();
    expect(wallet.get('money')).toBe(4600);
  });

  it('sells shoes once, and at the price of the shop', () => {
    wallet.set('money', 10000);
    expect(buy(kiosk, 'turnschuhe', shop)).not.toBeNull();
    expect(whyNot(kiosk, 'turnschuhe', shop)).toBe('Hast du schon');
    const cheaper = { ...kiosk, sells: [{ item: 'kaffee', price: 1 }] };
    expect(buy(cheaper, 'kaffee', shop)?.cents).toBe(100);
  });

  it('takes empties at exactly 0.25 each', () => {
    expect(handIn(kiosk, shop)).toBeNull();
    inv.add('pfandflasche', 1);
    expect(empties(bakery, shop).count).toBe(0);
    expect(handIn(kiosk, shop)).toEqual({ count: 1, cents: 25 });
    inv.add('pfandflasche', 7);
    handIn(kiosk, shop);
    expect(wallet.get('money')).toBe(200);
    expect(inv.count('pfandflasche')).toBe(0);
  });
});

describe('bottles', () => {
  const def = content.pickups[0]!;
  const far = { x: 1e5, z: 1e5 };

  it('has 24 spots, 12 filled, and refills one per 90 s far from the player', () => {
    const f = new PickupField(def);
    expect(f.spots).toHaveLength(24);
    expect(f.active()).toHaveLength(12);
    const i = f.active()[0]!;
    expect(f.inReach(f.spots[i]!)).toBe(i);
    expect(f.take(i)).toBe(true);
    expect(f.take(i)).toBe(false);
    for (let t = 0; t < 89; t++) expect(f.update(1, far)).toBe(false);
    expect(f.update(1, far)).toBe(true);
    expect(f.active()).toHaveLength(12);
    expect(f.update(1000, far)).toBe(false);
  });

  it('never fills a spot the player could see being filled', () => {
    const near = new PickupField({ ...def, spots: def.spots.slice(0, 1), maxActive: 1 });
    near.take(0);
    expect(near.update(500, near.spots[0]!)).toBe(false);
    expect(near.update(1, far)).toBe(true);
  });

  it('restores exactly what was left', () => {
    const f = new PickupField(def);
    f.restore([0, 4, 7, 99]);
    expect(f.active()).toEqual([0, 4, 7]);
    f.restore([]);
    expect(f.active()).toEqual([]);
    f.restore(undefined);
    expect(f.active()).toHaveLength(12);
  });
});

describe('saves', () => {
  // written by the game before money existed, see the note in the file
  const v1 = JSON.parse(readFileSync(new URL('../fixtures/save-v1.json', import.meta.url), 'utf8')) as Record<'middle' | 'done', { game: unknown }>;

  it('a new game starts with 20.00', () => {
    expect(readSave(null, content)).toMatchObject({ v: 2, money: 2000, items: {} });
  });

  it('version 1 gets 20.00, whatever it had done', () => {
    for (const old of [v1.middle, v1.done]) expect(readSave(old.game, content)).toEqual(readSave(null, content));
  });

  it('version 2 keeps its money and things; what the missions of older versions wrote is dropped', () => {
    const own = { ...readSave(null, content), money: 123, ruf: 7, items: { kaffee: 2 }, pickups: { 'pfand-schlossviertel': [0, 4] }, playedSeconds: 431.8 };
    const missions = {
      done: ['picknickkorb'], active: { mission: 'kaffeeklatsch', step: 0 }, carried: [], offered: ['picknickkorb'],
      job: { id: 'broetchentour', choice: 3, step: 0, startedAt: 412.5 }, jobOffers: {}, jobRuns: { broetchentour: [120.4] },
      arcades: { laterne: { best: 3, medal: 'silver', tries: 4 } },
    };
    expect(readSave(JSON.parse(JSON.stringify({ ...own, ...missions })), content)).toEqual(own);
  });

  it('survives nonsense', () => {
    for (const bad of ['x', 3, [], { v: 2, money: 'viel', items: 7, done: 'alles', stats: null }]) expect({ ...readSave(bad, content), money: 0 }).toEqual({ ...readSave(null, content), money: 0 });
  });
});
