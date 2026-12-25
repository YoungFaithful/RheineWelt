// Marks that shine by themselves (arrows, beams, boards) in the dark. The picture is exposed longer then (look.ts), and
// the tone mapping turns a colour that gets too bright into a pastel one: so they are made darker by as much.
import * as THREE from 'three';
import { NIGHT_EXPOSURE, dark } from './dark';

/** `out` = `base` as it has to be drawn now. `richer`: how much stronger than by day the colour is at night, equally bright. */
export function unlit(out: THREE.Color, base: THREE.Color, richer = 1): void {
  out.copy(base);
  const k = dark.open;
  if (k <= 0) return;
  richer = 1 + (richer - 1) * k;
  const grey = 0.2126 * out.r + 0.7152 * out.g + 0.0722 * out.b;
  // a channel may end below zero: the picture is kept in half floats, and that is what makes a pure colour
  out.setRGB(grey + (out.r - grey) * richer, grey + (out.g - grey) * richer, grey + (out.b - grey) * richer, THREE.LinearSRGBColorSpace).multiplyScalar(1 / (1 + (NIGHT_EXPOSURE - 1) * k));
}
