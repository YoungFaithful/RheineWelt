// What crashes cost: repair at Lutz's workshop, towing, tape for nothing, and trouble for breaking what
// belongs to others. Uses the game's own money, its Ärger and, when they are about, its police.
import type { Events } from '../core/events';
import { isOn } from '../core/switches';
import type { PlayerApi, PursuitApi } from '../core/types';
import type { Content } from '../core/content';
import { formatEuro, toCents } from '../core/money';
import type { MenuItem } from '../game/menu';
import type { Wallet } from '../game/wallet';
import { options } from './options';
import { CRASH, isDead, patched, repairEuros, totalOf } from './rules';

const SHOP = 'lackiererei';
const REACH = 6;

export interface Claims {
  /** Price in cents of making the vehicle whole; 0 = nothing to do. */
  price(): number;
  mend(): void;
  /** For the key E at the workshop, where the paint shop does not take it. */
  action(e: string): { hint: string; run: () => void } | null;
  bagRows(): MenuItem[];
  update(dt: number): void;
}

export function createClaims(c: {
  events: Events;
  content: Content;
  player: PlayerApi;
  wallet: Wallet;
  money(delta: number, label: string): void;
  commit(): void;
  /** null = the police are switched off. */
  police(): PursuitApi | null;
}): Claims | null {
  if (!isOn('crash')) return null;
  const { events, player, wallet, content } = c;
  const prices = content.balance.crash;
  let pause = 0;
  let finePause = 0;
  const damage = (): ReturnType<NonNullable<PlayerApi['vehicleDamage']>> => player.vehicleDamage?.() ?? null;
  const price = (): number => (options.repair ? toCents(repairEuros(damage(), prices)) : 0);

  const pay = (cents: number, label: string): boolean => {
    if (!wallet.pay(cents)) return false;
    c.money(-cents, label);
    return true;
  };
  const mend = (): void => {
    player.mendVehicle?.(null);
    c.commit();
  };

  events.on('vehicle.crash', ({ band, street, x, z }) => {
    if (!options.trouble || !street || pause > 0) return;
    pause = CRASH.aerger.pause;
    const police = c.police();
    if (!police) {
      if (wallet.add('aerger', CRASH.aerger[band])) c.commit();
      return;
    }
    if (band === 'bump') return;
    // the pursuit decides who noticed, and what stars and Ärger that brings
    events.emit('deed.done', { deed: 'blech', x, z });
    const fine = Math.min(toCents(prices.fine), wallet.get('money'));
    if (!police.seen() || finePause > 0 || !fine || !pay(fine, 'Bußgeld')) return;
    finePause = CRASH.aerger.finePause;
    events.emit('toast', { text: `Das haben die gesehen. ${formatEuro(fine)} weg.`, seconds: 4 });
    c.commit();
  });

  return {
    price,
    mend,
    action(e) {
      if (player.mode !== 'car' || !content.places.has(SHOP) || player.getSpeed() > 2) return null;
      const cents = price();
      const [p, at] = [content.place(SHOP), player.getPosition()];
      if (!cents || !wallet.canPay(cents) || Math.hypot(p.x - at.x, p.z - at.z) > REACH) return null;
      return {
        hint: `${e} – bei Lutz ausbeulen lassen (${formatEuro(cents)})`,
        run: () => {
          if (!pay(cents, 'Ausbeulen')) return;
          events.emit('screen.dip', {});
          mend();
          events.emit('toast', { text: 'Lutz: „Guck, wie neu. Fast.“', seconds: 3 });
        },
      };
    },
    bagRows() {
      const d = damage();
      if (!options.repair || !isDead(d)) return [];
      const cents = price() + toCents(prices.towing);
      return [
        {
          id: 'crash:tow', label: 'Lutz anrufen', detail: 'abschleppen und ausbeulen', price: cents, ...(wallet.canPay(cents) ? { enabled: true } : { enabled: false, reason: 'zu teuer' }),
          run: () => {
            if (!pay(cents, 'Abschleppen')) return;
            events.emit('screen.dip', {});
            mend();
            events.emit('toast', { text: 'Lutz: „Steht wieder. Fahr mal wie ein Mensch.“', seconds: 4 });
          },
        },
        {
          id: 'crash:tape', label: 'Panzertape drum', detail: 'läuft wieder, mehr schlecht als recht', enabled: true,
          run: () => {
            if (!d) return;
            player.mendVehicle?.(patched(d));
            c.commit();
            events.emit('toast', { text: `Läuft wieder. Frag nicht wie. Schaden: ${totalOf(patched(d))} %.`, seconds: 4 });
          },
        },
      ];
    },
    update(dt) {
      pause -= dt;
      finePause -= dt;
    },
  };
}
