// A ground plan (plan.ts) as one file, written at join time by tools/plan.mjs and read by the picture worker
// (docs/contracts/world.md, "Baked ground plans"). The same packing as a bundle: gzip of a header and the parts.
// Only the pictures of the ground and the drives, which the first sight of a tile waits for. The mended streets are
// ten times as large and not needed until the streets are built: the worker makes them then.
import type { Drive } from '../drives/plan';
import { openBundle } from '../bundles';
import type { Plan } from './plan';

/** Goes up whenever the same map would give another plan: a file of another version is left aside. */
export const BAKED_VERSION = 1;

/** What the plan is made with; a game that asks for something else works it out itself. */
export const BAKED_SWITCHES = { tidy: true, drives: true } as const;

/** The entry `baked` of the manifest. */
export interface BakedSpec {
  path: string;
  version: number;
  /** Made with the paving of the switches `pavedCrossings` and `knownPaving` (`--paving`). */
  paving?: true;
  /** Tile id → file. */
  tiles: Record<string, string>;
}

/** Were the plans made with what this game asks for? Of the two kinds of paving a file knows both or none. */
export function bakedFits(b: Pick<BakedSpec, 'version' | 'paving'>, on: { tidy: boolean; drives: boolean; crossings: boolean; known: boolean }): boolean {
  const paving = !!b.paving;
  return b.version === BAKED_VERSION && on.tidy === BAKED_SWITCHES.tidy && on.drives === BAKED_SWITCHES.drives && on.crossings === paving && on.known === paving;
}

const LAYERS = ['classes', 'drawn', 'angle', 'distance'] as const;

/** The parts of a plan by name, not yet packed. */
export function planParts({ ground, drives }: Pick<Plan, 'ground' | 'drives'>): [string, Uint8Array][] {
  const parts: [string, Uint8Array][] = [['plan.json', new TextEncoder().encode(JSON.stringify({ version: BAKED_VERSION, drives }))]];
  for (const k of LAYERS) {
    const a = ground[k];
    if (a) parts.push([k, a]);
  }
  return parts;
}

/** Header length, header and parts; still to be gzipped. */
export function joinParts(parts: readonly [string, Uint8Array][]): Uint8Array {
  const files: Record<string, [number, number]> = {};
  let at = 0;
  for (const [name, data] of parts) {
    files[name] = [at, data.length];
    at += data.length;
  }
  const head = new TextEncoder().encode(JSON.stringify({ files }));
  const out = new Uint8Array(4 + head.length + at);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  let to = 4 + head.length;
  for (const [, data] of parts) {
    out.set(data, to);
    to += data.length;
  }
  return out;
}

/** Throws where the file is not a plan of this version. */
export async function openPlan(packed: Response): Promise<Plan> {
  const files = await openBundle(packed);
  const head = files.get('plan.json');
  const { version, drives } = (head ? JSON.parse(new TextDecoder().decode(head)) : {}) as { version?: number; drives?: Drive[] };
  if (version !== BAKED_VERSION) throw new Error(`plan of version ${version}, not ${BAKED_VERSION}`);
  const ground = Object.fromEntries(LAYERS.flatMap((k) => (files.has(k) ? [[k, files.get(k)!]] : []))) as Plan['ground'];
  return { ground, drives: drives ?? [], streets: null, baked: true };
}
