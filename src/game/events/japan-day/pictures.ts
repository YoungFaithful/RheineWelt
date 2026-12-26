// The pictures a shell can write into the sky, as rows of points round the middle (x to the right, y up, within −1..1). Pure.
import type { Picture } from './sky';

type P = readonly [number, number];
/** `n` points along a closed or open line, evenly spaced. */
function along(line: readonly P[], n: number): P[] {
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  const total = far[far.length - 1]!;
  return Array.from({ length: n }, (_, k) => {
    const d = (k / Math.max(1, n - 1)) * total;
    const i = Math.max(1, far.findIndex((f) => f >= d - 1e-9));
    const f = (d - far[i - 1]!) / Math.max(1e-9, far[i]! - far[i - 1]!);
    return [line[i - 1]![0] + (line[i]![0] - line[i - 1]![0]) * f, line[i - 1]![1] + (line[i]![1] - line[i - 1]![1]) * f] as const;
  });
}
const curve = (f: (t: number) => P, steps = 200): P[] => Array.from({ length: steps + 1 }, (_, i) => f(i / steps));
const TAU = Math.PI * 2;
const round = (x: number, y: number, r: number, from = 0, to = 1): P[] => curve((t) => [x + Math.cos((from + (to - from) * t) * TAU) * r, y + Math.sin((from + (to - from) * t) * TAU) * r], 60);

const heart = along(curve((t) => [Math.sin(t * TAU) ** 3 * 0.95, (13 * Math.cos(t * TAU) - 5 * Math.cos(2 * t * TAU) - 2 * Math.cos(3 * t * TAU) - Math.cos(4 * t * TAU)) / 17 + 0.12]), 120);
/** Five petals, each with its notch, and the stamens. */
const blossom = [
  ...along(curve((t) => {
    const a = t * TAU;
    const p = ((t * 5) % 1) * 2 - 1;
    const r = 0.36 + 0.6 * Math.sqrt(1 - Math.abs(p) ** 2.6) - 0.16 * Math.exp(-((p / 0.16) ** 2));
    return [Math.sin(a) * r, Math.cos(a) * r];
  }, 400), 130),
  ...Array.from({ length: 5 }, (_, i) => along([[0, 0], [Math.sin((i / 5) * TAU + TAU / 10) * 0.32, Math.cos((i / 5) * TAU + TAU / 10) * 0.32]], 5)).flat(),
];
const smile = [...along(round(0, 0, 0.95), 80), ...along(round(-0.34, 0.28, 0.1), 8), ...along(round(0.34, 0.28, 0.1), 8), ...along(round(0, 0.02, 0.56, 0.56, 0.94), 26)];
/** An open fan with its ribs. */
const fan = [
  ...along(round(0, -0.6, 1.35, 1 / 12, 5 / 12), 44), ...along(round(0, -0.6, 0.55, 1 / 12, 5 / 12), 18),
  ...Array.from({ length: 7 }, (_, i) => TAU * (1 / 12 + (i / 6) * (1 / 3))).flatMap((a) => along([[0, -0.6], [Math.cos(a) * 1.35, -0.6 + Math.sin(a) * 1.35]], 13)),
];

export const PICTURES: Readonly<Record<string, Picture>> = { heart, blossom, smile, fan };
export const PICTURE_NAMES = Object.keys(PICTURES);
