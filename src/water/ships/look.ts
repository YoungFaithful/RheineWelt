// The one picture and the one material of all ships and stages. The picture is painted here: container walls, coal and
// gravel, windows, planks, and in its right half the names of the ships in plain lettering. The material is the one of
// the Christmas markets and stations (same shader program); what shines, shines by itself, there are no lamps here.
import * as THREE from 'three';
import { glowMaterial } from '../../world/market/look';
import type { Rect } from '../../world/market/shape';

const [W, H] = [2048, 1024];
const rect = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / W, 1 - (y + h - 1) / H, (x + w - 1) / W, 1 - (y + 1) / H];
const [ROW, COLUMN] = [32, 256];

export const PICTURE = {
  white: rect(0, 0, 32, 32),
  /** A container's long wall and its door end. */
  corrugated: rect(0, 40, 512, 120),
  doors: rect(520, 40, 120, 120),
  coal: rect(0, 170, 256, 256),
  gravel: rect(260, 170, 256, 256),
  /** Six windows of a deckhouse with curtains, in a white wall. */
  cabins: rect(0, 440, 512, 100),
  /** A saloon's row of large panes. */
  saloon: rect(0, 550, 512, 100),
  /** Panes of a wheelhouse, leaning. */
  bridge: rect(0, 660, 256, 90),
  planks: rect(520, 170, 256, 256),
  /** Plates of a steel hull with seams, streaks and rubbed places. */
  hull: rect(0, 760, 512, 130),
  /** Rolled steel lids over a hold. */
  lids: rect(520, 440, 256, 100),
  blueBoard: rect(520, 550, 64, 64),
  lifebuoy: rect(600, 550, 64, 64),
  flag: rect(680, 550, 96, 64),
  tarpaulin: rect(520, 660, 256, 90),
  /** A word written for this ship, by its number; black on white, white on blue, white on black. */
  word: (i: number): Rect => rect(1024 + (i % 4) * COLUMN, Math.floor(i / 4) * ROW, COLUMN, ROW),
};

export interface Word {
  text: string;
  on: 'white' | 'blue' | 'black';
}
export const WORDS_MOST = 128;

function paint(words: readonly Word[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  [c.width, c.height] = [W, H];
  const p = c.getContext('2d')!;
  let seed = 23;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grey = (v: number, a = 1): string => `rgba(${v},${v},${v},${a})`;
  p.fillStyle = '#fff';
  p.fillRect(0, 0, W, H);

  // corrugated steel: light from above left, dirt and rust from the lower edge
  for (let x = 0; x < 512; x += 12) {
    const g = p.createLinearGradient(x, 0, x + 12, 0);
    g.addColorStop(0, grey(250));
    g.addColorStop(0.45, grey(225));
    g.addColorStop(0.6, grey(140));
    g.addColorStop(1, grey(200));
    p.fillStyle = g;
    p.fillRect(x, 40, 12, 120);
  }
  p.fillStyle = grey(150);
  for (const [x, y, w, h] of [[0, 40, 512, 5], [0, 154, 512, 6], [0, 40, 6, 120], [506, 40, 6, 120]] as const) p.fillRect(x, y, w, h);
  for (let i = 0; i < 40; i++) {
    p.fillStyle = `rgba(95,55,30,${rnd() * 0.3})`;
    p.fillRect(rnd() * 505, 40 + rnd() * 100, 2 + rnd() * 5, 8 + rnd() * 24);
  }
  p.fillStyle = grey(215);
  p.fillRect(520, 40, 120, 120);
  p.fillStyle = grey(90);
  for (const x of [520, 578, 636]) p.fillRect(x, 40, 4, 120);
  p.fillStyle = grey(245);
  for (const x of [538, 562, 598, 622]) p.fillRect(x, 44, 4, 112);

  // heaps
  for (const [x0, dark, light, n] of [[0, 12, 70, 5200], [260, 120, 235, 5200]] as const) {
    p.fillStyle = grey((dark + light) / 2);
    p.fillRect(x0, 170, 256, 256);
    for (let i = 0; i < n; i++) {
      p.fillStyle = grey(dark + rnd() * (light - dark), 0.75);
      const r = 1 + rnd() * 3.2;
      p.fillRect(x0 + rnd() * (256 - r), 170 + rnd() * (256 - r), r, r * (0.6 + rnd() * 0.6));
    }
  }

  // windows: a pane mirrors the sky above and the dark bank below
  const pane = (x: number, y: number, w: number, h: number, curtain = false): void => {
    const g = p.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#8fa6b4');
    g.addColorStop(0.45, '#5d7482');
    g.addColorStop(0.55, '#2c3a42');
    g.addColorStop(1, '#3d4c54');
    p.fillStyle = g;
    p.fillRect(x, y, w, h);
    if (curtain) {
      p.fillStyle = 'rgba(232,226,210,.75)';
      p.fillRect(x, y, w * (0.18 + rnd() * 0.14), h);
      p.fillRect(x + w * 0.8, y, w * 0.2, h);
    }
    p.strokeStyle = '#2b3033';
    p.lineWidth = 2;
    p.strokeRect(x, y, w, h);
  };
  p.fillStyle = grey(246);
  p.fillRect(0, 440, 512, 100);
  p.fillRect(0, 550, 512, 100);
  p.fillRect(0, 660, 256, 90);
  for (let i = 0; i < 6; i++) pane(14 + i * 85, 462, 58, 42, true);
  for (let i = 0; i < 6; i++) {
    p.fillStyle = 'rgba(120,90,60,.18)'; // rust under a window's corner
    p.fillRect(16 + i * 85, 506, 3, 10 + rnd() * 22);
  }
  // a saloon is one dark band of glass; behind it, lit at night, the wall opposite, lamps on the tables and people who sit there
  p.fillStyle = '#2c363c';
  p.fillRect(0, 550, 512, 100);
  for (let i = 0; i < 8; i++) {
    const x = 2 + i * 64;
    const g = p.createLinearGradient(0, 552, 0, 648);
    g.addColorStop(0, '#56666f');
    g.addColorStop(0.3, '#5f6a6e');
    g.addColorStop(0.75, '#6b6f6c');
    g.addColorStop(1, '#41474a');
    p.fillStyle = g;
    p.fillRect(x, 554, 60, 94);
    p.fillStyle = '#c9c2ae';
    if (i % 2) p.fillRect(x + 27, 596, 6, 8);
    p.fillStyle = '#343a3d';
    for (const k of [0.24, 0.76]) {
      if (rnd() < 0.4) continue;
      const [cx, high] = [x + 60 * k + (rnd() - 0.5) * 9, rnd() * 12 - 4];
      p.beginPath();
      p.arc(cx, 598 - high, 5.5, 0, 7);
      p.fill();
      p.beginPath();
      p.ellipse(cx, 628 - high, 12.5, 22, 0, 0, 7);
      p.fill();
      p.fillRect(cx - 12.5, 626 - high, 25, 24 + high);
    }
  }
  for (let i = 0; i < 4; i++) pane(4 + i * 63, 668, 58, 66);

  // planks
  for (let i = 0; i < 16; i++) {
    const v = 190 + rnd() * 50;
    p.fillStyle = `rgb(${v},${v * 0.93},${v * 0.82})`;
    p.fillRect(520, 170 + i * 16, 256, 15);
    p.fillStyle = 'rgba(50,40,30,.7)';
    p.fillRect(520, 185 + i * 16, 256, 1);
    p.fillRect(520 + rnd() * 250, 170 + i * 16, 1, 15);
  }

  // hull plates: nearly white, so that the paint's own colour stays
  p.fillStyle = grey(236);
  p.fillRect(0, 760, 512, 130);
  for (let x = 0; x <= 512; x += 64) {
    p.fillStyle = grey(150, 0.6);
    p.fillRect(x, 760, 1.5, 130);
  }
  p.fillRect(0, 822, 512, 1.5);
  for (let i = 0; i < 90; i++) {
    const rust = rnd() < 0.35;
    p.fillStyle = rust ? `rgba(150,84,44,${rnd() * 0.35})` : grey(rnd() < 0.5 ? 90 : 255, rnd() * 0.22);
    p.fillRect(rnd() * 500, 760 + rnd() * 100, rust ? 2 + rnd() * 3 : 6 + rnd() * 46, rust ? 14 + rnd() * 40 : 2 + rnd() * 4);
  }

  // lids of the hold
  for (let i = 0; i < 4; i++) {
    const g = p.createLinearGradient(520 + i * 64, 0, 584 + i * 64, 0);
    g.addColorStop(0, grey(120));
    g.addColorStop(0.08, grey(235));
    g.addColorStop(0.9, grey(205));
    g.addColorStop(1, grey(110));
    p.fillStyle = g;
    p.fillRect(520 + i * 64, 440, 64, 100);
    p.fillStyle = grey(170);
    p.fillRect(550 + i * 64, 440, 3, 100);
  }

  p.fillStyle = '#fff';
  p.fillRect(520, 550, 64, 64);
  p.fillStyle = '#1550a8';
  p.fillRect(525, 555, 54, 54);
  p.fillStyle = '#fff';
  p.beginPath();
  p.arc(552, 582, 6, 0, 7);
  p.fill();
  p.fillStyle = '#e9e9e4';
  p.fillRect(600, 550, 64, 64);
  for (let i = 0; i < 8; i++) {
    p.strokeStyle = i % 2 ? '#fff' : '#d8421c';
    p.lineWidth = 12;
    p.beginPath();
    p.arc(632, 582, 22, (i * Math.PI) / 4, ((i + 1) * Math.PI) / 4);
    p.stroke();
  }
  ['#111', '#c4161c', '#e8b70c'].forEach((colour, i) => {
    p.fillStyle = colour;
    p.fillRect(680, 550 + i * 21.4, 96, 21.4);
  });
  for (let i = 0; i < 8; i++) {
    p.fillStyle = grey(i % 2 ? 250 : 228);
    p.fillRect(520 + i * 32, 660, 32, 90);
    p.fillStyle = grey(120, 0.5);
    p.fillRect(520 + i * 32, 660, 1, 90);
  }

  p.textBaseline = 'middle';
  p.textAlign = 'center';
  words.slice(0, WORDS_MOST).forEach((w, i) => {
    const [x, y] = [1024 + (i % 4) * COLUMN, Math.floor(i / 4) * ROW];
    p.fillStyle = { white: '#f4f4f0', blue: '#1b3f7d', black: '#17191b' }[w.on];
    p.fillRect(x, y, COLUMN, ROW);
    p.fillStyle = w.on === 'white' ? '#15181c' : '#f4f4f0';
    p.font = "700 25px 'Helvetica Neue', Arial, sans-serif";
    p.fillText(w.text, x + COLUMN / 2, y + ROW / 2 + 1.5, COLUMN - 10);
  });
  return c;
}

/** `night` 0 = day … 1 = night, the world's own value. Made once, at the start. */
export function shipMaterial(words: readonly Word[], night: { value: number }, anisotropy: number): THREE.MeshStandardMaterial {
  const map = new THREE.CanvasTexture(paint(words));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  return glowMaterial('ships', map, night);
}
