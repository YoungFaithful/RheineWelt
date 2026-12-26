// The one material and the one picture all Christmas markets share. The picture is painted here: boards, shingles, striped
// cloth, signs in plain lettering, shelves with goods. No light sources: what shines, shines by itself (`aGlow`).
import * as THREE from 'three';
import { KINDS, type Kind } from './plan';
import { GLOW_MOST, type Rect } from './shape';

const SIZE = 1024;
/** From pixels of the painting (x, y from the top left, width, height) to a part of the picture. */
const rect = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / SIZE, 1 - (y + h - 1) / SIZE, (x + w - 1) / SIZE, 1 - (y + 1) / SIZE];

const NAMES = Object.keys(KINDS) as Kind[];
const GOODS = ['drink', 'food', 'sweet', 'toys'] as const;
export const PICTURE = {
  white: rect(0, 0, 48, 48),
  /** Needles, from the twig (left) outwards. */
  fir: rect(64, 0, 128, 60),
  boards: rect(0, 64, 512, 240),
  shingles: rect(512, 64, 512, 240),
  red: rect(0, 312, 512, 56),
  green: rect(512, 312, 512, 56),
  goods: Object.fromEntries(GOODS.map((g, i) => [g, rect(i * 256, 376, 256, 128)])) as Record<(typeof GOODS)[number], Rect>,
  sign: (k: Kind): Rect => {
    const i = NAMES.indexOf(k);
    return rect((i % 2) * 512, 512 + Math.floor(i / 2) * 72, 512, 72);
  },
};

function paint(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const p = c.getContext('2d')!;
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grey = (v: number): string => `rgb(${v},${v},${v})`;
  p.fillStyle = '#fff';
  p.fillRect(0, 0, SIZE, SIZE);
  p.fillStyle = grey(95);
  p.fillRect(64, 0, 128, 60);
  p.lineWidth = 1.6;
  for (let i = 0; i < 150; i++) {
    p.strokeStyle = grey(110 + rnd() * 145);
    const [x, y] = [58 + rnd() * 128, rnd() * 60];
    p.beginPath();
    p.moveTo(x, y);
    p.lineTo(Math.min(191, x + 9 + rnd() * 8), Math.max(0, y - 9 - rnd() * 6));
    p.stroke();
  }
  p.fillStyle = '#fff';
  p.fillRect(48, 0, 16, 60);
  // upright boards with grain and gaps; the colour comes from the wood they are used for
  for (let i = 0; i < 20; i++) {
    const x = (i * 512) / 20;
    p.fillStyle = grey(198 + rnd() * 50);
    p.fillRect(x, 64, 26, 240);
    for (let k = 0; k < 7; k++) {
      p.fillStyle = `rgba(40,28,18,${0.05 + rnd() * 0.12})`;
      p.fillRect(x + 2 + rnd() * 21, 64 + rnd() * 90, 1 + rnd() * 1.4, 60 + rnd() * 150);
    }
    if (rnd() < 0.6) {
      p.fillStyle = 'rgba(50,30,18,.35)';
      p.beginPath();
      p.ellipse(x + 6 + rnd() * 14, 80 + rnd() * 200, 2, 3.4, 0, 0, 7);
      p.fill();
    }
    p.fillStyle = 'rgba(20,14,10,.75)';
    p.fillRect(x, 64, 2, 240);
  }
  // shingles
  p.fillStyle = grey(120);
  p.fillRect(512, 64, 512, 240);
  for (let r = 0; r < 8; r++) for (let i = -1; i < 22; i++) {
    const [x, y] = [512 + i * 24 + (r % 2) * 12, 64 + r * 30];
    p.fillStyle = grey(165 + rnd() * 75);
    p.fillRect(Math.max(512, x + 1), y, 22, 27);
    p.fillStyle = 'rgba(0,0,0,.4)';
    p.fillRect(Math.max(512, x + 1), y + 27, 22, 3);
  }
  for (const [x, colour] of [[0, '#a3201c'], [512, '#1f5a34']] as const) {
    p.fillStyle = '#f0e8d8';
    p.fillRect(x, 312, 512, 56);
    p.fillStyle = colour;
    for (let i = 0; i < 12; i++) p.fillRect(x + (i * 512) / 12, 312, 512 / 24, 56);
  }
  GOODS.forEach((g, i) => shelves(p, g, i * 256, 376, rnd));
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  NAMES.forEach((k, i) => {
    const [x, y] = [(i % 2) * 512, 512 + Math.floor(i / 2) * 72];
    p.fillStyle = ['#4a2415', '#5c1512', '#1d3b27'][i % 3]!;
    p.fillRect(x, y, 512, 72);
    p.strokeStyle = '#d8b36a';
    p.lineWidth = 3;
    p.strokeRect(x + 7, y + 7, 498, 58);
    p.fillStyle = '#ffe9bd';
    p.font = 'italic 700 42px Georgia, serif';
    p.fillText(KINDS[k].sign, x + 256, y + 38, 470);
  });
  return c;
}

/** The back wall behind a counter: two shelves full. 256 by 128. */
function shelves(p: CanvasRenderingContext2D, what: (typeof GOODS)[number], x0: number, y0: number, rnd: () => number): void {
  const pick = (list: string[]): string => list[Math.floor(rnd() * list.length)]!;
  p.save();
  p.beginPath();
  p.rect(x0, y0, 256, 128);
  p.clip();
  p.fillStyle = '#9a6a3c';
  p.fillRect(x0, y0, 256, 128);
  for (let i = 0; i < 16; i++) {
    p.fillStyle = `rgba(40,20,8,${0.05 + rnd() * 0.15})`;
    p.fillRect(x0 + i * 16, y0, 14, 128);
  }
  for (const y of [y0 + 58, y0 + 118]) {
    p.fillStyle = '#4b2c16';
    p.fillRect(x0, y, 256, 6);
    let x = x0 + 5;
    while (x < x0 + 246) {
      if (what === 'drink') {
        const mug = rnd() < 0.6;
        const [w, h] = mug ? [13, 15] : [9, 38];
        p.fillStyle = mug ? pick(['#b3261f', '#23508a', '#f2ead8']) : pick(['#3d1420', '#23402a', '#6d3a14']);
        p.fillRect(x, y - h, w, h);
        if (!mug) p.fillRect(x + 3, y - h - 9, 3, 9);
        else p.fillStyle = 'rgba(255,255,255,.35)', p.fillRect(x + 2, y - h + 2, 2, h - 4);
        x += w + 4;
      } else if (what === 'food') {
        const w = 26 + rnd() * 22;
        const h = 14 + rnd() * 26;
        p.fillStyle = pick(['#c9c4ba', '#e8dfc8', '#8c8a86', '#c98f3c', '#7a2b1c']);
        p.fillRect(x, y - h, w, h);
        p.fillStyle = 'rgba(0,0,0,.25)';
        p.fillRect(x, y - 4, w, 4);
        x += w + 5;
      } else if (what === 'sweet') {
        p.fillStyle = pick(['#6b3516', '#7d4320', '#8f1f1c']);
        p.beginPath();
        p.arc(x + 9, y - 22, 9, 0, 7);
        p.arc(x + 23, y - 22, 9, 0, 7);
        p.moveTo(x, y - 18);
        p.lineTo(x + 16, y - 1);
        p.lineTo(x + 32, y - 18);
        p.fill();
        p.strokeStyle = pick(['#fff3e0', '#f3b7c2', '#ffd97a']);
        p.lineWidth = 2;
        p.beginPath();
        p.moveTo(x + 6, y - 22);
        p.quadraticCurveTo(x + 16, y - 12, x + 26, y - 22);
        p.stroke();
        x += 37;
      } else {
        const r = 5 + rnd() * 5;
        p.fillStyle = pick(['#c02a22', '#d9a531', '#2f6b45', '#e9e2d2', '#2b4f8c', '#b77a3a']);
        if (rnd() < 0.55) {
          p.beginPath();
          p.arc(x + r, y - r - (rnd() < 0.5 ? 0 : 16), r, 0, 7);
          p.fill();
        } else p.fillRect(x, y - r * 3, r * 1.8, r * 3);
        x += r * 2 + 4;
      }
    }
  }
  p.restore();
}

/** A picture, vertex colours and parts that shine at night (`aGlow`): one shader program, whatever it is used for. */
export function glowMaterial(name: string, map: THREE.Texture, night: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.82 });
  m.name = name;
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvGlow = aGlow * ${GLOW_MOST.toFixed(1)};`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow; uniform float uNight;')
      // by day the lamps in the huts are on too, but the daylight is far stronger
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vec3(1., .7, .4) * vGlow * (.05 + .95 * uNight);');
  };
  m.customProgramCacheKey = () => 'market';
  return m;
}

let shared: { material: THREE.MeshStandardMaterial; night: { value: number } } | null = null;

/** `night` 0 = day … 1 = night, the world's own value. */
export function marketMaterial(night: { value: number }, anisotropy: number): THREE.MeshStandardMaterial {
  if (shared) return shared.material;
  const map = new THREE.CanvasTexture(paint());
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  const m = glowMaterial('market', map, night);
  shared = { material: m, night };
  return m;
}
