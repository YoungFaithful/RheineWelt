// How far a thing stands off its proper place, turned and leaning. The place of a thing has a reason; the last bit of its pose
// comes from the people who use it. Every kind has limits, what a machine or a surveyor sets (kerbs, paint, lamps, rails,
// cabinets) has none and stays exact. All of it comes from the place of the thing, so it is the same on every visit. Pure.
import { hash } from '../geometry';

/** Radians and metres, each to both sides. */
export interface Slack {
  turn: number;
  lean: number;
  /** Share of those somebody ran into or used badly, and how far these lean and turn. */
  odd: number;
  oddLean: number;
  oddTurn: number;
}
const DEG = Math.PI / 180;
/** The first that fits counts. */
const SLACK: [RegExp, Slack][] = [
  [/^wheelie-/, { turn: 11 * DEG, lean: 1 * DEG, odd: 0, oddLean: 0, oddTurn: 0 }],
  // posts of signs stand upright; which few lean, and how little, says place-signs.ts
  [/^sign-mast/, { turn: 0, lean: 0, odd: 0.06, oddLean: 0, oddTurn: 14 * DEG }],
  [/^sign-street-post/, { turn: 0, lean: 0, odd: 0, oddLean: 0, oddTurn: 0 }],
  [/^bollard-/, { turn: 0, lean: 0.8 * DEG, odd: 0.07, oddLean: 9 * DEG, oddTurn: 0 }],
  [/^bike-stand/, { turn: 0.8 * DEG, lean: 0.6 * DEG, odd: 0.08, oddLean: 6 * DEG, oddTurn: 9 * DEG }],
  [/^(stop-sign|sign-|bin-green|hydrant-sign|guidepost)/, { turn: 2.5 * DEG, lean: 1.2 * DEG, odd: 0.05, oddLean: 4 * DEG, oddTurn: 12 * DEG }],
  [/^bench-/, { turn: 1.5 * DEG, lean: 0, odd: 0, oddLean: 0, oddTurn: 0 }],
  [/^recycling-/, { turn: 3 * DEG, lean: 0, odd: 0, oddLean: 0, oddTurn: 0 }],
];

export interface Pose {
  turn: number;
  pitch: number;
  roll: number;
}

/** What is added to the pose of a `model` at (x, z), or null for a kind that stands exact. */
export function poseOf(model: string, x: number, z: number): Pose | null {
  const s = SLACK.find(([k]) => k.test(model))?.[1];
  if (!s) return null;
  const j = (n: number): number => 2 * hash(x + n * 1.7, z - n * 2.3) - 1;
  if (hash(x - 4.1, z + 9.7) < s.odd) {
    // bent to one side by something that hit it
    const a = Math.PI * j(1);
    const lean = s.oddLean * (0.6 + 0.4 * Math.abs(j(2)));
    return { turn: s.oddTurn * j(3), pitch: lean * Math.cos(a), roll: lean * Math.sin(a) };
  }
  return { turn: s.turn * j(3), pitch: s.lean * j(1), roll: s.lean * j(2) };
}
