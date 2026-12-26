// The picture of the signs beside the tracks: figures and two plates. It uses the shader program of the Christmas markets.
import * as THREE from 'three';
import { glowMaterial } from '../market/look';
import type { Rect } from '../market/shape';

const SIZE = 512;
const rect = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / SIZE, 1 - (y + h - 1) / SIZE, (x + w - 1) / SIZE, 1 - (y + 1) / SIZE];
export const PICTURE = {
  white: rect(0, 480, 32, 32),
  figure: (n: number): Rect => rect((n % 5) * 100, Math.floor(n / 5) * 150, 100, 150),
  /** Announces a signal: two black points that meet. */
  announce: rect(0, 310, 100, 160),
  /** White, red, white: pass at danger only by order. */
  mast: rect(110, 310, 40, 160),
};

function paint(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const p = c.getContext('2d')!;
  p.fillStyle = '#fff';
  p.fillRect(0, 0, SIZE, SIZE);
  p.fillStyle = '#15171a';
  p.font = "700 150px 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif";
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  for (let n = 0; n < 10; n++) p.fillText(String(n), (n % 5) * 100 + 50, Math.floor(n / 5) * 150 + 82, 88);
  for (const [y, tip] of [[318, 386], [462, 394]] as const) {
    p.beginPath();
    p.moveTo(10, y);
    p.lineTo(90, y);
    p.lineTo(50, tip);
    p.fill();
  }
  p.fillStyle = '#b3241c';
  p.fillRect(110, 362, 40, 56);
  return c;
}

let shared: THREE.MeshStandardMaterial | null = null;
export function tracksideMaterial(night: { value: number }, anisotropy: number): THREE.MeshStandardMaterial {
  if (shared) return shared;
  const map = new THREE.CanvasTexture(paint());
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  return (shared = glowMaterial('trackside', map, night));
}
