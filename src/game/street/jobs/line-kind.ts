// Where a line is offered: at the first stop of every bus line, where a bus stands ready, and in the seat of
// any bus or tram near its line. One taken out of the traffic is on a line already: that is driven on, without a plate.
import { BUSES, busOf, type BusStop, type BusTurn, type RoadBus } from './bus';
import type { JobKind, JobPlace, JobRow } from './kind';
import { isLong, LineJob, lineName, type LineTurn, type LineVehicle } from './line';

/** Stops of the short turn. */
export const SHORT = 6;
const slug = (word: string): string => word.toLowerCase().replace(/[^a-zäöüß]+/g, '-');
/** Under which the best result of a line and direction is kept. */
export const keepOf = (t: Pick<LineTurn, 'mode' | 'ref' | 'to'>): string => `linie-${t.mode}-${t.ref}-${slug(t.to)}`;

function rowsOf(turn: LineTurn, best: (id: string) => Record<string, number>, make: (turn: LineTurn) => JobRow['make']): JobRow[] {
  const keep = keepOf(turn);
  const row = (t: LineTurn, step: number, word: string): JobRow => {
    const old = best(keep)[step];
    const km = (t.stops[t.stops.length - 1]!.s - t.stops[0]!.s) / 1000;
    return {
      id: `${keep}-${step}`, keep, step, label: lineName(t),
      detail: `${word}, ab ${t.stops[0]!.name}: ${t.stops.length} Haltestellen, ${km.toFixed(1).replace('.', ',')} km${isLong(t) ? ' · lang, mehr Geld' : ''}${old ? ` · bisher ${old} Punkte` : ''}`,
      make: make(t),
    };
  };
  return [...(turn.stops.length > SHORT ? [row({ ...turn, stops: turn.stops.slice(0, SHORT) }, 1, 'kurz')] : []), row(turn, 2, 'ganze Linie')];
}

/** The line a vehicle is on, driven on from where one got in, and the way back at its end. */
function onward(vehicle: LineVehicle): Pick<NonNullable<JobKind['vehicle']>, 'carry' | 'back'> {
  // `anew`: started again, it goes on from where it is then
  const row = (turn: LineTurn, anew: () => LineTurn | null | undefined): JobRow => ({
    id: `${keepOf(turn)}-weiter`, keep: keepOf(turn), step: 3, label: lineName(turn), detail: '',
    make: (out) => {
      const t = anew();
      return t ? new LineJob(t, vehicle, out, Math.random, true) : null;
    },
  });
  return {
    carry() {
      const turn = vehicle.onward?.();
      return turn ? row(turn, () => vehicle.onward?.()) : null;
    },
    back(work) {
      const turn = work instanceof LineJob ? vehicle.back?.(work.turn) : null;
      return turn ? row(turn, () => turn) : null;
    },
  };
}

const WORDS = { verb: 'Linie fahren', none: '„Hier fährt gerade keine Linie.“', again: 'Nächste Fahrt', onFoot: null, colour: 0x8fd17a };

/** The first stops, one place for those side by side, with the turns that begin there. */
export function termini(turns: readonly BusTurn[]): (JobPlace & { turns: BusTurn[] })[] {
  const list: (JobPlace & { turns: BusTurn[] })[] = [];
  for (const t of turns) {
    const s = t.stops[0]!;
    const same = list.find((p) => Math.hypot(p.x - s.x, p.z - s.z) < 150);
    if (same) same.turns.push(t);
    else list.push({ id: `bus-${slug(s.name)}`, name: `Haltestelle ${s.name}`, x: s.x, z: s.z, turns: [t] });
  }
  return list;
}

/** `board`: puts a bus of this kind with its nose at this stop and him into it; false = no room. */
export function busJobs(turns: readonly BusTurn[], vehicle: RoadBus, board: (stop: BusStop, kind: 'bus' | 'bus_12m') => boolean): JobKind {
  const places = termini(turns);
  return {
    ...WORDS,
    id: 'bus', map: 'line', word: 'Bus', places,
    duty: ({ kind, line }) => kind in BUSES && line !== undefined,
    vehicle: { is: (kind) => kind in BUSES, place: { id: 'bus', name: 'Dein Bus', x: 0, z: 0 }, ...onward(vehicle) },
    offer(place, _done, best) {
      const own = places.find((p) => p.id === place.id);
      const list = own ? own.turns.map((t) => ({ ...t, length: vehicle.length(t.ref) })) : vehicle.turns().slice(0, 3);
      if (!list.length) return null;
      return {
        note: own ? '„Der Fahrer ist krank. Der Bus steht da, der Schlüssel steckt.“' : '„Wenn du schon drinsitzt: Die Leute warten.“',
        rows: list.flatMap((t) => rowsOf(t, best, (turn) => (out) => (own && !board(t.stops[0]!, busOf(t.ref)) ? null : new LineJob(turn, vehicle, out)))),
      };
    },
  };
}

/** Another vehicle on a line, the tram: offered at its controls. */
export function lineJobs(mode: 'bus' | 'tram', vehicle: LineVehicle): JobKind {
  return {
    ...WORDS,
    // a tram always has a line: without a stop ahead it is at the last one
    ...(mode === 'tram' && { none: 'Endstation, hier ist Schluss. Nimm eine Bahn in die Gegenrichtung.' }),
    id: `line-${mode}`, map: null, word: mode === 'tram' ? 'Bahn' : 'Bus', places: [],
    vehicle: { is: () => false, sits: () => vehicle.driven(), place: { id: `line-${mode}`, name: mode === 'tram' ? 'Deine Bahn' : 'Dein Bus', x: 0, z: 0 }, ...onward(vehicle) },
    offer(_place, _done, best) {
      const list = vehicle.turns().slice(0, 3);
      return list.length ? { note: '„Kannst du übernehmen?“', rows: list.flatMap((t) => rowsOf(t, best, (turn) => (out) => new LineJob(turn, vehicle, out))) } : null;
    },
  };
}
