// The two pictures of all stations: one with everything that is written, painted or patterned, one with the paving. Both
// are drawn here and use the shader program of the Christmas markets. Plain lettering, no company's sign.
import * as THREE from 'three';
import { glowMaterial } from '../market/look';
import type { Rect } from '../market/shape';
import { STATIONS } from './plan';

const SIZE = 1024;
const rect = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / SIZE, 1 - (y + h - 1) / SIZE, (x + w - 1) / SIZE, 1 - (y + 1) / SIZE];
/** Height of one name in the picture; two columns. */
const ROW = 80;
export const PICTURE = {
  white: rect(0, 0, 32, 32),
  /** Ribs of the strip for the blind. */
  ribs: rect(40, 0, 88, 32),
  clock: rect(0, 40, 200, 200),
  departures: rect(210, 40, 180, 260),
  arrivals: rect(400, 40, 180, 260),
  /** Steps that go down into the dark. */
  stairs: rect(590, 40, 200, 260),
  name: (station: string): Rect => {
    const i = Math.max(0, STATIONS.findIndex((s) => s.name === station));
    return rect((i % 2) * 512, 320 + Math.floor(i / 2) * ROW, 512, ROW);
  },
};

function paint(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const p = c.getContext('2d')!;
  p.fillStyle = '#fff';
  p.fillRect(0, 0, SIZE, SIZE);
  for (let x = 40; x < 128; x += 11) {
    p.fillStyle = '#9a9a96';
    p.fillRect(x + 7, 0, 4, 32);
  }
  // face of the clock: strokes only
  p.save();
  p.translate(100, 140);
  p.fillStyle = '#1c1f22';
  for (let i = 0; i < 60; i++) {
    const [w, l] = i % 5 ? [3, 8] : [9, 26];
    p.fillRect(-w / 2, -92, w, l);
    p.rotate(Math.PI / 30);
  }
  p.restore();
  // timetables: yellow for departures, white for arrivals; the small print is only lines
  for (const [x, colour, title] of [[210, '#f0cf2e', 'Abfahrt'], [400, '#f4f3ee', 'Ankunft']] as const) {
    p.fillStyle = colour;
    p.fillRect(x, 40, 180, 260);
    p.fillStyle = '#16181a';
    p.font = "700 30px 'Arial Narrow', Arial, sans-serif";
    p.textBaseline = 'middle';
    p.fillText(title, x + 12, 62);
    for (let k = 0; k < 3; k++) for (let y = 86; y < 292; y += 6) {
      p.fillStyle = y % 48 < 6 ? '#16181a' : 'rgba(22,24,26,.5)';
      p.fillRect(x + 10 + k * 56, y, y % 48 < 6 ? 22 : 30 + ((y * 7 + k * 13) % 17), 2.4);
    }
  }
  for (let i = 0; i < 13; i++) {
    const light = Math.round(150 * (1 - i / 12) ** 1.5);
    p.fillStyle = `rgb(${light},${light},${light})`;
    p.fillRect(590, 40 + i * 20, 200, 14);
    p.fillStyle = `rgb(${light * 0.4},${light * 0.4},${light * 0.4})`;
    p.fillRect(590, 54 + i * 20, 200, 6);
  }
  // name boards
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  STATIONS.forEach((s, i) => {
    const [x, y] = [(i % 2) * 512, 320 + Math.floor(i / 2) * ROW];
    p.fillStyle = '#17317a';
    p.fillRect(x, y, 512, ROW);
    p.fillStyle = '#fff';
    p.font = "700 50px 'Helvetica Neue', Arial, sans-serif";
    p.fillText(s.name, x + 256, y + ROW / 2 + 2, 478);
  });
  return c;
}

/** Slabs of 50 cm, four by four. */
export const SLABS = 2;
function paving(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const p = c.getContext('2d')!;
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 196 + rnd() * 34;
    p.fillStyle = `rgb(${v},${v},${v - 4})`;
    p.fillRect(i * 128, j * 128, 128, 128);
    p.strokeStyle = 'rgba(40,40,38,.55)';
    p.lineWidth = 3;
    p.strokeRect(i * 128, j * 128, 128, 128);
  }
  for (let i = 0; i < 5200; i++) {
    p.fillStyle = `rgba(${rnd() < 0.5 ? '30,30,28' : '255,255,250'},${rnd() * 0.16})`;
    p.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  return c;
}

let shared: { kit: THREE.MeshStandardMaterial; ground: THREE.MeshStandardMaterial } | null = null;
/** `night` 0 = day … 1 = night, the world's own value. */
export function stationMaterials(night: { value: number }, anisotropy: number): { kit: THREE.MeshStandardMaterial; ground: THREE.MeshStandardMaterial } {
  if (shared) return shared;
  const texture = (c: HTMLCanvasElement): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    return t;
  };
  const floor = texture(paving());
  floor.wrapS = floor.wrapT = THREE.RepeatWrapping;
  return (shared = { kit: glowMaterial('station', texture(paint()), night), ground: glowMaterial('platform', floor, night) });
}
