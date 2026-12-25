// Deliveries as a kind of job: every kitchen of the list, with a round of its own for each step.
import { atStreet, roundFrom, seeded, type Roads } from './addresses';
import { bonusOf, Delivery, dropsOf, stepOf, STEPS, TIP, WARES, type Drop, type Step } from './delivery';
import type { JobKind } from './kind';
import { payFactor } from './pay';
import { kitchenName, KITCHENS, type Kitchen } from './places';
import { specialRow, TRUST } from './special';
import { clock } from './work';

export const km = (metres: number): string => `${(metres / 1000).toFixed(1).replace('.', ',')} km`;

/** `special`: those marked in the list offer the special delivery too, once they trust him. */
export function foodJobs(world: Roads, special = false): JobKind {
  const kitchens = new Map(KITCHENS.map((k) => [k.id, k]));
  const rounds = new Map<string, Drop[]>();
  const roundOf = (k: Kitchen, step: Step): Drop[] => {
    const key = `${k.id} ${step}`;
    // the same addresses on every level of the career, but not the same money
    const kept = `${key} ${payFactor()}`;
    let drops = rounds.get(kept);
    if (!drops) {
      const { orders, near, far } = STEPS[step];
      rounds.set(kept, (drops = dropsOf(roundFrom(world, atStreet(world, k), orders, near, far, seeded(key)), step)));
    }
    return drops;
  };
  return {
    id: 'delivery',
    map: 'delivery',
    word: 'Lieferung',
    verb: 'ausliefern',
    onFoot: '„Zu Fuß? Dann is dat kalt.“ Hol dir ein Fahrzeug.',
    none: '„Heute bestellt keiner.“',
    again: 'Nächste Tour',
    places: KITCHENS.map((k) => ({ id: k.id, name: kitchenName(k), x: k.x, z: k.z, ...(k.street && { street: k.street }) })),
    offer(place, { done, best }) {
      const kitchen = kitchens.get(place.id)!;
      const step = stepOf(done);
      const drops = roundOf(kitchen, step);
      if (!drops.length) return null;
      const pays = drops.map((d) => d.pay);
      const record = best[step];
      return {
        note: `„Fahrer is krank. Kannst du?“ Stufe ${step} von 3${record ? ` · Bestzeit ${clock(record)}` : ''}`,
        rows: [
          {
            id: 'start', label: `${WARES[kitchen.ware].goods} ausliefern`, step, pay: pays.reduce((a, b) => a + b, 0) + bonusOf(pays),
            detail: `${drops.length} ${drops.length === 1 ? 'Bestellung' : 'Bestellungen'}, ${km(drops.reduce((sum, d) => sum + d.address.metres, 0))} · bis zu ${Math.round(TIP * 100)} % Trinkgeld`,
            make: (out) => new Delivery(place.name, kitchen.ware, drops, out),
          },
          ...(special && kitchen.special && done >= TRUST ? [specialRow(world, place, step)] : []),
        ],
      };
    },
    grown: (before, after) => (stepOf(after) > stepOf(before) ? `Ab jetzt Stufe ${stepOf(after)}: längere Touren, mehr Geld` : null),
  };
}
