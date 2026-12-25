// Where a taxi shift begins: in the seat of any taxi, at once and without a plate, and at every rank, where one stands ready.
import type { Roads } from './addresses';
import type { JobKind, JobRow } from './kind';
import { RANKS } from './places';
import { Taxi, type Riders } from './taxi';
import { fareFrom, placesOf, type Place, type Sky } from './trips';

/** What the shift needs of the game (passengers/cabin.ts). */
export interface TaxiCab extends Riders {
  sky(): Sky;
  /** The taxi he sits in, another word each time he gets in; null = none. */
  taxi(): string | null;
  /** A taxi that waits at a rank stands open: whoever stands on foot beside one gets in. null = none in reach. */
  open(): (() => void) | null;
}
export interface TaxiHost {
  here(): { x: number; z: number };
  cabin: TaxiCab;
  /** Puts a taxi at this rank and him into it. */
  board(rank: string): boolean;
}

export function taxiJobs(world: Roads & { mapTiles?: readonly unknown[] }, { here, cabin, board }: TaxiHost): JobKind {
  let places: Place[] | null = null;
  const been: string[] = [];
  /** The taxi whose shift has begun already: given up in its seat, the next one begins only when he asks for it. */
  let done: string | null = null;
  const row = (rank: string | null): JobRow => ({
    id: 'start', label: 'Schicht anfangen', step: 1, detail: 'nach Strecke, Trinkgeld für schnell und sanft',
    make(out) {
      if (!cabin.taxi() && !(rank && board(rank))) return null;
      done = cabin.taxi();
      const next = (from: { x: number; z: number }) => {
        places ??= placesOf(world.mapTiles ?? []);
        const fare = fareFrom(world, from, Math.random, places, been.slice(-8), cabin.sky());
        if (fare) been.push(fare.id);
        return fare;
      };
      return new Taxi('Deine Schicht', next, here(), out, cabin);
    },
  });
  return {
    id: 'taxi', map: 'taxi', colour: 0xf3e3a4, word: 'Taxi', verb: 'Taxi fahren', onFoot: null, direct: true,
    none: 'Hier ist gerade kein Platz für ein Taxi.', again: 'Nächste Schicht',
    duty: ({ kind }) => kind === 'taxi',
    grab(e) {
      const run = cabin.open();
      return run && { hint: `${e} – Taxi fahren`, run };
    },
    places: RANKS.map((r) => ({ id: r.id, name: `Taxistand ${r.name}`, x: r.x, z: r.z })),
    vehicle: {
      is: (kind) => kind.includes('taxi'), place: { id: 'taxi', name: 'Dein Taxi', x: 0, z: 0 },
      carry: () => (done === cabin.taxi() ? null : row(null)),
    },
    offer: (place) => ({ note: '„Kannst du übernehmen?“', rows: [row(place.id === 'taxi' ? null : place.id)] }),
  };
}
