// What a kind of job hands to the host (index.ts, `register`): the places it is offered at, what the plate
// there says, and the `Work` that runs once it is accepted. The host does the rest: marks, keys, the way,
// the panel, the money, the plate at the end, best results and the save. It never takes a fine: those come
// from the police rules alone.
import type { GameEvents } from '../../../core/events';
import type { Out, Work } from './work';

export interface JobPlace {
  /** Unique over all kinds; the save knows a place by it. */
  id: string;
  name: string;
  x: number;
  z: number;
  /** The street its mark belongs to; without it (or none of that name near) the nearest named street. */
  street?: string;
}

/** What is kept of a place. */
export interface Done {
  /** Good rounds. */
  done: number;
  /** Best round, by step: seconds, or points where more is better. */
  best: Record<string, number>;
}

/** One line of the plate. */
export interface JobRow {
  id: string;
  label: string;
  detail: string;
  /** Cents to be earned, shown at the right. */
  pay?: number;
  /** Under which the best result is kept. */
  step: number;
  /** Kept under this name instead of that of the place: a line has one best result, wherever it was begun. */
  keep?: string;
  /** Called when the row is taken; null = nothing to do right now. */
  make(out: Out): Work | null;
}

export interface JobKind {
  id: string;
  /** Its symbol on the maps (src/ui/map/symbols.ts); null = not on the maps. */
  map: GameEvents['map.marks']['marks'][number]['kind'] | null;
  /** Colour of the mark in the world; default: that of the jobs. */
  colour?: number;
  /** Before the name on the panel and the map: "Lieferung". */
  word: string;
  /** Places outside the loaded world, or far from any road, are left out by the host. */
  places: readonly JobPlace[];
  /** After the key: "<name>: ausliefern". */
  verb: string;
  /** What somebody without a vehicle hears there; null = it can be taken on foot too. */
  onFoot: string | null;
  /** Sitting in such a vehicle offers it too, wherever that is: the plate opens once, when one has got in. `kind` as in src/player/profiles.ts. */
  vehicle?: { is(kind: string): boolean; /** For one that is no car: he is at its controls. */ sits?(): boolean; place: JobPlace;
    /** It is on a line already: that is driven on at once, without a plate. null = it is on none. */
    carry?(): JobRow | null;
    /** After the last stop of that: the way back, if one begins there. */
    back?(work: Work): JobRow | null;
  };
  /** No plate at its places: the key begins the first row at once. */
  direct?: boolean;
  /** Something of this kind stands beside him on foot, away from any mark: what the key does. */
  grab?(e: string): { hint: string; run: () => void } | null;
  /** The plate at a place; null = nothing to do there now, and `none` is said. */
  offer(place: JobPlace, done: Done, best: (id: string) => Record<string, number>): { note: string; rows: JobRow[] } | null;
  none: string;
  /** Deeds (src/game/blaulicht/rules.ts) nobody minds while it runs: an ambulance on a call may speed. */
  excuses?: readonly string[];
  /** Somebody else's vehicle of this sort may be taken for this job: no theft while the job runs in it, nor for a short way or a minute without (duty.ts). */
  duty?(vehicle: { kind: string; line?: string }): boolean;
  /** The row that offers the next round on the plate at the end. */
  again: string;
  /** A sentence for that plate when these good rounds have opened something. */
  grown?(before: number, after: number): string | null;
}
