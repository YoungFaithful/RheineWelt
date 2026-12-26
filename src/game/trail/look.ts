// The one picture and the one material of the trail: earth, boards, marker tape, the painted board at the start and the two
// cloths. The shader is the one of the wooden stalls (src/world/market/look.ts), so the trail brings no program of its own.
import * as THREE from 'three';
import { glowMaterial } from '../../world/market/look';
import type { Rect } from '../../world/market/shape';

const SIZE = 1024;
const rect = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / SIZE, 1 - (y + h - 1) / SIZE, (x + w - 1) / SIZE, 1 - (y + 1) / SIZE];

export const PICTURE = {
  white: rect(0, 0, 48, 48),
  /** Trodden earth, `TILE` metres long, its ends fit together. */
  earth: rect(0, 64, 512, 448),
  /** Boards laid across the way, just as long. */
  boards: rect(512, 64, 512, 448),
  /** Loose earth under leaves, as long: the sides of the heaps. */
  litter: rect(640, 576, 384, 320),
  /** One leaf on the ground, and bark. */
  leaf: rect(64, 4, 36, 36),
  bark: rect(110, 0, 160, 48),
  tape: rect(0, 520, 512, 40),
  board: rect(0, 576, 640, 320),
  start: rect(0, 904, 512, 112),
  finish: rect(512, 904, 512, 112),
} as const;
/** Metres of trail on one height of the picture. */
export const TILE = 4;

export interface BoardText {
  title: string;
  lines: readonly string[];
  small: string;
}

function paint(text: BoardText): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const p = c.getContext('2d')!;
  let seed = 11;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // brown all round: from afar the graphics card mixes in what lies beside a part of the picture
  p.fillStyle = '#66513b';
  p.fillRect(0, 0, SIZE, SIZE);
  p.fillStyle = '#fff';
  p.fillRect(0, 0, 48, 48);
  // earth: spots that run over the upper edge come in again at the lower one
  const box = (x: number, y: number, w: number, h: number, draw: () => void): void => {
    p.save();
    p.beginPath();
    p.rect(x, y, w, h);
    p.clip();
    draw();
    p.restore();
  };
  box(0, 64, 512, 448, () => {
    p.fillStyle = '#66513b';
    p.fillRect(0, 64, 512, 448);
    const spot = (x: number, y: number, rx: number, ry: number, colour: string): void => {
      p.fillStyle = colour;
      for (const d of [-448, 0, 448]) {
        p.beginPath();
        p.ellipse(x, 64 + y + d, rx, ry, 0, 0, 7);
        p.fill();
      }
    };
    for (let i = 0; i < 420; i++) spot(rnd() * 512, rnd() * 448, 10 + rnd() * 46, 8 + rnd() * 40, `rgba(${rnd() < 0.5 ? '58,38,24' : '150,116,84'},${0.04 + rnd() * 0.07})`);
    // darker and damp to the sides, trodden pale in the middle, with two or three ruts that wander
    for (let i = 0; i < 90; i++) spot(256 + (rnd() - 0.5) * 190, rnd() * 448, 16 + rnd() * 26, 40 + rnd() * 80, 'rgba(170,144,112,.06)');
    for (let r = 0; r < 4; r++) {
      const [x0, swing, turn, faint] = [208 + r * 32, 3 + rnd() * 7, rnd() * 6, rnd() * 6];
      for (let y = 0; y < 448; y += 5) {
        const x = x0 + Math.sin((y / 448) * 2 * Math.PI + turn) * swing + Math.sin((y / 448) * 6 * Math.PI + turn) * 4;
        const deep = 0.15 + 0.85 * Math.max(0, Math.sin((y / 448) * 2 * Math.PI + faint)); // washed out in places
        spot(x, y, 6.5, 6, `rgba(40,27,17,${0.13 * deep})`);
        spot(x + 9, y, 3, 5, `rgba(190,164,130,${0.08 * deep})`);
        if (y % 10 === 0) spot(x, y, 5, 1.6, `rgba(28,18,11,${0.22 * deep})`); // the tread
      }
    }
    // to its edges the track gets the colour of the heap below, in clumps
    for (let i = 0; i < 700; i++) {
      const d = rnd() ** 2 * 80;
      spot(rnd() < 0.5 ? d : 512 - d, rnd() * 448, 6 + rnd() * 14, 5 + rnd() * 12, 'rgba(84,67,48,.3)');
    }
    // grit and pebbles
    for (let i = 0; i < 3400; i++) spot(rnd() * 512, rnd() * 448, 0.5 + rnd() * 1.4, 0.5 + rnd() * 1.1, `rgba(${rnd() < 0.6 ? '40,28,19' : '172,152,126'},${0.2 + rnd() * 0.35})`);
    for (let i = 0; i < 60; i++) {
      const [x, y, r] = [rnd() * 512, rnd() * 448, 2 + rnd() * 3.5];
      spot(x + 1, y + 1.5, r, r * 0.7, 'rgba(24,16,10,.5)');
      spot(x, y, r, r * 0.7, 'rgb(128,118,104)');
    }
    for (let i = 0; i < 170; i++) {
      const side = rnd() < 0.5 ? rnd() * 90 : 512 - rnd() * 90;
      leaf(p, rnd() < 0.9 ? side : rnd() * 512, 70 + rnd() * 436, 2.5 + rnd() * 3, rnd);
    }
  });
  box(512, 64, 512, 448, () => {
    for (let i = 0; i < 32; i++) {
      const y = 64 + i * 14;
      const v = 0.8 + rnd() * 0.28;
      p.fillStyle = `rgb(${168 * v},${132 * v},${92 * v})`;
      p.fillRect(512, y, 512, 14);
      for (let k = 0; k < 9; k++) {
        p.fillStyle = `rgba(60,40,22,${0.06 + rnd() * 0.14})`;
        p.fillRect(512 + rnd() * 400, y + 1 + rnd() * 11, 60 + rnd() * 220, 1);
      }
      p.fillStyle = 'rgba(24,15,8,.85)';
      p.fillRect(512, y, 512, 1.8);
      for (const x of [540, 996]) p.fillRect(x, y + 6, 3, 3);
    }
  });
  box(640, 576, 384, 320, () => {
    p.fillStyle = '#5a4834';
    p.fillRect(640, 576, 384, 320);
    for (let i = 0; i < 500; i++) {
      p.fillStyle = `rgba(${['38,27,18', '120,98,72', '74,78,44'][Math.floor(rnd() * 3)]},${0.06 + rnd() * 0.12})`;
      p.beginPath();
      p.ellipse(640 + rnd() * 384, 576 + rnd() * 320, 5 + rnd() * 20, 4 + rnd() * 16, rnd() * 3, 0, 7);
      p.fill();
    }
    for (let i = 0; i < 900; i++) {
      p.fillStyle = `rgba(${rnd() < 0.6 ? '30,21,14' : '160,140,112'},.35)`;
      p.fillRect(640 + rnd() * 384, 576 + rnd() * 320, 1 + rnd() * 2, 1 + rnd() * 1.6);
    }
    for (let i = 0; i < 850; i++) leaf(p, 646 + rnd() * 372, 582 + rnd() * 308, 2.8 + rnd() * 3.4, rnd);
    p.lineWidth = 1.4;
    for (let i = 0; i < 90; i++) {
      p.strokeStyle = 'rgba(44,32,22,.7)';
      const [x, y, t] = [640 + rnd() * 384, 576 + rnd() * 320, rnd() * 6];
      p.beginPath();
      p.moveTo(x, y);
      p.lineTo(x + Math.cos(t) * 16, y + Math.sin(t) * 16);
      p.stroke();
    }
  });
  // a leaf alone fills its square: the corners are cut off by its shape in build.ts
  p.fillStyle = '#c9c2b4';
  p.fillRect(60, 0, 44, 44);
  p.strokeStyle = 'rgba(70,45,25,.6)';
  p.lineWidth = 2;
  for (const [x0, y0, x1, y1] of [[64, 40, 100, 4], [76, 28, 74, 12], [84, 20, 98, 22]] as const) {
    p.beginPath();
    p.moveTo(x0, y0);
    p.lineTo(x1, y1);
    p.stroke();
  }
  box(110, 0, 160, 48, () => {
    p.fillStyle = '#b8a48a';
    p.fillRect(110, 0, 160, 48);
    for (let i = 0; i < 130; i++) {
      p.fillStyle = `rgba(${rnd() < 0.7 ? '58,42,28' : '222,206,180'},${0.15 + rnd() * 0.3})`;
      p.fillRect(110 + rnd() * 160, rnd() * 48, 14 + rnd() * 46, 1 + rnd() * 2);
    }
  });
  for (let i = 0; i < 16; i++) {
    p.fillStyle = i % 2 ? '#f4f1ea' : '#c8281e';
    p.beginPath();
    p.moveTo(i * 32, 520);
    p.lineTo(i * 32 + 32, 520);
    p.lineTo(i * 32 + 20, 560);
    p.lineTo(i * 32 - 12, 560);
    p.fill();
  }
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  const by = (hand: string, size: number): string => `${size}px "Marker Felt", "Comic Sans MS", "Segoe Print", ${hand}`;
  box(0, 576, 640, 320, () => {
    for (let i = 0; i < 5; i++) {
      const v = 0.86 + rnd() * 0.2;
      p.fillStyle = `rgb(${196 * v},${160 * v},${112 * v})`;
      p.fillRect(0, 576 + i * 64, 640, 64);
      p.fillStyle = 'rgba(40,24,12,.7)';
      p.fillRect(0, 576 + i * 64, 640, 2.5);
      for (let k = 0; k < 14; k++) {
        p.fillStyle = `rgba(70,44,22,${0.06 + rnd() * 0.12})`;
        p.fillRect(rnd() * 500, 580 + i * 64 + rnd() * 56, 80 + rnd() * 300, 1.4);
      }
    }
    // a hand with a brush: every letter a little off
    const write = (s: string, y: number, size: number, colour: string): void => {
      p.font = by('cursive', size);
      p.fillStyle = colour;
      const room = Math.min(1, 590 / p.measureText(s).width);
      const wide = [...s].map((l) => p.measureText(l).width * room);
      let x = 320 - wide.reduce((a, b) => a + b, 0) / 2;
      [...s].forEach((l, i) => {
        p.save();
        p.translate(x + wide[i]! / 2, y + (rnd() - 0.5) * size * 0.07);
        p.rotate((rnd() - 0.5) * 0.07);
        p.scale(room, 1);
        p.fillText(l, 0, 0);
        p.restore();
        x += wide[i]!;
      });
    };
    write(text.title, 636, 74, '#9c1f14');
    text.lines.forEach((l, i) => write(l, 712 + i * 50, 38, '#23303a'));
    write(text.small, 868, 25, '#23303a');
  });
  for (const [x, word, colour] of [[0, 'START', '#1f5a34'], [512, 'ZIEL', '#a3201c']] as const) {
    p.fillStyle = colour;
    p.fillRect(x, 904, 512, 112);
    p.fillStyle = '#f6efdf';
    p.font = by('cursive', 84);
    p.fillText(word, x + 256, 964);
  }
  return c;
}

/** A fallen leaf: beech and oak, copper to straw. */
function leaf(p: CanvasRenderingContext2D, x: number, y: number, r: number, rnd: () => number): void {
  p.save();
  p.translate(x, y);
  p.rotate(rnd() * 6.3);
  const wide = r * (0.5 + rnd() * 0.3);
  const shape = (dx: number, dy: number): void => {
    p.beginPath();
    p.moveTo(-r + dx, dy);
    p.quadraticCurveTo(-r * 0.2 + dx, -wide + dy, r + dx, dy);
    p.quadraticCurveTo(-r * 0.3 + dx, wide + dy, -r + dx, dy);
    p.fill();
  };
  p.fillStyle = 'rgba(20,12,7,.35)';
  shape(1, 1.4);
  p.fillStyle = ['#7c4c25', '#87592c', '#64401f', '#93703c', '#59452c', '#4b3a26'][Math.floor(rnd() * 6)]!;
  shape(0, 0);
  p.fillStyle = 'rgba(40,24,12,.5)';
  p.fillRect(-r, -0.3, r * 2, 0.7);
  p.restore();
}

let shared: THREE.MeshStandardMaterial | null = null;

export function trailMaterial(night: { value: number }, anisotropy: number, text: BoardText): THREE.MeshStandardMaterial {
  if (shared) return shared;
  const map = new THREE.CanvasTexture(paint(text));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  shared = glowMaterial('trail', map, night);
  return shared;
}
