// The signs' data: the picture with all faces (tools/signs/atlas.py), and what the open map knows
// about signs, town borders, directions and stops (tools/signs/facts.py). Pure types and one loader.
import { dataUrl } from '../../core/base';

/** Width and height in metres, then the place in its picture (u0, v0, u1, v1). */
export type SignCell = [w: number, h: number, u0: number, v0: number, u1: number, v1: number];
type Two = [number, number];

export interface SignFacts {
  picture: string;
  /** Map ids of ways. */
  zone30: string[];
  roundabout: string[];
  bikeBothWays: string[];
  overtaking: string[];
  /** Mapped signs. `go` = the way the traffic drives that a sign speaks to. */
  nodes: { id: string; x: number; z: number; go: Two; signs: string[] }[];
  /** Where only one direction is allowed. */
  turns: { x: number; z: number; go: Two; sign: string }[];
  halt: { way: string; side: 'left' | 'right'; sign: string }[];
  /** Ways with signs of their own; `line` = first two and last two points. */
  signed: Record<string, { signs: string[]; line: number[]; length: number; path: boolean }>;
  boards: { id: string; kind: 'town' | 'arrow' | 'table'; cell: string; back?: string; over?: true; x: number; z: number; go: Two }[];
  stops: { x: number; z: number; cell: string }[];
  /** Faces with words, on `picture`. */
  cells: Record<string, SignCell>;
}

/** Everything the placement needs. */
export interface SignBook {
  faces: Record<string, SignCell>;
  facts: SignFacts;
  /** Address of the picture with the words. */
  words: string;
}

const NO_FACTS: SignFacts = { picture: '', zone30: [], roundabout: [], bikeBothWays: [], overtaking: [], nodes: [], turns: [], halt: [], signed: {}, boards: [], stops: [], cells: {} };
export const SIGNS = dataUrl('/models/signs');

/** A world may bring facts of its own in `signs/`; the ones shipped with the game cover the southern 48 tiles. */
export async function loadSigns(base: string): Promise<SignBook> {
  const json = async <T>(url: string): Promise<T | null> => {
    const r = await fetch(url).catch(() => null);
    return r?.ok && !(r.headers.get('content-type') ?? '').includes('text/html') ? ((await r.json()) as T) : null;
  };
  const atlas = await json<{ faces: SignBook['faces'] }>(`${SIGNS}/signs.json`);
  if (!atlas) throw new Error(`${SIGNS}/signs.json: not found`);
  for (const dir of [`${base}/signs`, `${SIGNS}/south`]) {
    const facts = await json<SignFacts>(`${dir}/signs.json`);
    if (facts) return { faces: atlas.faces, facts, words: `${dir}/${facts.picture}` };
  }
  return { faces: atlas.faces, facts: NO_FACTS, words: '' };
}
