// Where the ambulance is driven from (the hospitals) and where its patients wait.
import { addressFrom, kerb, type Roads } from './addresses';
import { Ambulance, SHIFTS, shiftOf, type Call } from './ambulance';
import type { JobKind } from './kind';
import { HOSPITALS, hospitalName } from './places';

/** The patients of one shift, each with the way back to `start`, the ambulance's own place; shorter when the town gives no more. */
export function callsFrom(world: Roads, start: { x: number; z: number }, name: string, shift: 1 | 2 | 3, random: () => number): Call[] {
  const { patients, near, far } = SHIFTS[shift];
  const door = world.nearestRoad(start.x, start.z, { for: 'car', maxDistance: 40 });
  const calls: Call[] = [];
  for (let tries = 0; door && calls.length < patients && tries < patients * 6; tries++) {
    const pick = addressFrom(world, start, near, far, random, calls.map((c) => c.pick.street));
    const bay = pick && kerb(world, pick, door, name);
    if (pick && bay) calls.push({ pick, bay });
  }
  return calls;
}

export interface Fleet {
  /** Where the mark of this place stands. */
  at(id: string): { x: number; z: number } | null;
  /** Puts the ambulance beside the place of this id and him into it. False = no room. */
  board(id: string): boolean;
  /** He sits in it. */
  inside(): boolean;
}

export function ambulanceJobs(world: Roads, fleet: Fleet): JobKind {
  return {
    id: 'ambulance',
    map: 'ambulance',
    colour: 0xff6a5e,
    word: 'Rettungswagen',
    verb: 'Einsatz fahren',
    onFoot: null, // the ambulance stands there
    none: '„Gerade kein Notruf. Kaffee?“',
    again: 'Nächster Einsatz',
    excuses: ['auffaellig'],
    places: HOSPITALS.map((h) => ({ id: h.id, name: hospitalName(h), x: h.x, z: h.z, ...(h.street && { street: h.street }) })),
    vehicle: { is: (kind) => /ambulan|rettung/.test(kind), place: { id: 'ambulance', name: 'Leitstelle', x: 0, z: 0 } },
    offer(place, { done, best }) {
      const shift = shiftOf(done);
      const n = SHIFTS[shift].patients;
      return {
        note: `„Der Kollege steckt im Stau. Kannst du fahren?“ Stufe ${shift} von 3${best[shift] ? ` · Bester Zustand: ${best[shift]} %` : ''}`,
        rows: [
          {
            id: 'start', label: 'Einsatz übernehmen', step: shift, detail: `${n === 1 ? 'ein Patient' : `${n} Patienten nacheinander`} · mehr Geld, je besser es ihm geht`,
            make(out) {
              const calls = callsFrom(world, fleet.at(place.id) ?? place, place.name, shift, Math.random);
              if (!calls.length || !fleet.board(place.id)) return null;
              return new Ambulance(place.name, calls, shift, out, fleet.inside);
            },
          },
        ],
      };
    },
    grown: (before, after) => (shiftOf(after) > shiftOf(before) ? `Ab jetzt Stufe ${shiftOf(after)}: ${SHIFTS[shiftOf(after)].patients} Patienten, mehr Geld` : null),
  };
}
