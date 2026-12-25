// Nobody drowns and no car is lost: they are fished out, a few euros poorer.
import type { Events } from '../core/events';
import { formatEuro, toCents } from '../core/money';
import type { Wallet } from '../game/wallet';

const PRICE = { swimmer: toCents(8), car: toCents(35) };
const WORDS = {
  swimmer: ['Angespült. Nass, müde, und im Portemonnaie schwimmt nichts mehr mit.', 'Der Rhein gibt dich zurück. Er wollte dich nicht.', 'Ein Angler zieht dich raus. „Zu klein“, sagt er.'],
  car: ['Abgesoffen und rausgezogen. „Dat is kein Amphibienfahrzeug“, sagt der Mann mit der Winde.', 'Wieder an Land. Im Handschuhfach wohnt jetzt ein Stichling.'],
};

export function createWaterBill(c: { events: Events; wallet: Wallet; money(delta: number, label: string): void; commit(): void }): void {
  const turn = { swimmer: 0, car: 0 };
  c.events.on('player.washed_ashore', ({ what }) => {
    const words = WORDS[what][turn[what]++ % WORDS[what].length]!;
    const taken = -c.wallet.add('money', -PRICE[what]);
    if (taken > 0) {
      c.money(-taken, what === 'car' ? 'Bergung' : 'Nasses Geld');
      c.commit();
    }
    c.events.emit('toast', { text: taken > 0 ? `${words} ${formatEuro(-taken)}` : words, seconds: 5 });
  });
}
