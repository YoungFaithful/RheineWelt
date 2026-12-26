// The one material and the one picture all Christmas markets share. The picture is painted here: boards, plaster, shingles,
// striped cloth, signs in plain lettering, shelves with goods. No light sources: what shines, shines by itself (`aGlow`).
import * as THREE from 'three';
import { KINDS, MARKETS, type Goods, type Hut, type Kind } from './plan';
import { GLOW_MOST, type Rect } from './shape';

const SIZE = 2048;
/** From pixels of the painting (x, y from the top left, width, height) to a part of the picture. */
const rect = (x: number, y: number, w: number, h: number): Rect => [(x + 1.5) / SIZE, 1 - (y + h - 1.5) / SIZE, (x + w - 1.5) / SIZE, 1 - (y + 1.5) / SIZE];

/** Place of the i-th sign; under the full rows the first quarter belongs to the setts. */
const signAt = (i: number): [number, number] => {
  const full = SIGN_AT.rows * 4;
  return i < full ? [(i % 4) * SIGN_AT.w, SIGN_AT.y + Math.floor(i / 4) * SIGN_AT.h] : [(1 + ((i - full) % 3)) * SIGN_AT.w, SIGN_AT.y + (SIGN_AT.rows + Math.floor((i - full) / 3)) * SIGN_AT.h];
};
/** So many different signs have room. */
export const SIGNS_MOST = 68;
export const signOf = (h: Hut): string => h.name ?? KINDS[h.kind].sign;
/** In lights over the way in. */
export const ARCH = 'Weihnachtsmarkt';
export const SIGNS = [...new Set([...MARKETS.flatMap((m) => m.huts.map(signOf)), ARCH])];
const SIGN_AT = { y: 896, rows: 14, w: 512, h: 64 };
const GOODS: readonly Goods[] = ['drink', 'food', 'nuts', 'sweet', 'honey', 'toys', 'pots', 'balls', 'candles', 'knit'];
const goodsAt = (i: number): [number, number] => [(i % 5) * 400, 384 + Math.floor(i / 5) * 240];
/** Chalked on the board of each stall: prices of the time, invented. */
const PRICES: Record<Kind, readonly string[]> = {
  gluehwein: ['Glühwein 2,-', 'mit Schuss 3,-', 'Pfand 2,-'], kakao: ['Kakao 1,80', 'Punsch 2,-', 'Pfand 2,-'], bratwurst: ['Bratwurst 2,30', 'Krakauer 2,50', 'Brötchen -,40'],
  reibekuchen: ['3 Stück 2,50', 'Apfelmus -,50', 'Rübenkraut -,50'], champignons: ['Portion 3,-', 'groß 4,-', 'Knoblauchsoße'], crepes: ['Zucker 1,80', 'Apfelmus 2,-', 'Kirschen 2,50'],
  waffeln: ['Waffel 1,50', 'Sahne 2,-', 'Kirschen 2,50'], maronen: ['100 g 2,-', '200 g 3,50', 'heiß!'], mandeln: ['100 g 2,-', '200 g 3,50', 'Nüsse 2,20'], lebkuchen: ['Herz ab 2,50', 'Printen 3,-', '3 Tüten 8,-'],
  stollen: ['Stollen 7,50', 'Printen 3,-', 'halb 4,-'], honig: ['Glas 4,50', 'Met 6,-', 'Propolis 5,-'], holz: ['Baum ab 6,-', 'Pferd 9,-', 'Handarbeit'], krippen: ['Schaf 3,50', 'Hirte 12,-', 'Handarbeit'],
  keramik: ['Becher 8,-', 'Schale 14,-', 'Handarbeit'], glas: ['Kugel 6,-', 'Vogel 9,-', 'mundgeblasen'], schmuck: ['Kugel 2,-', '6 Stück 10,-', 'Stern 3,50'], kerzen: ['klein 2,50', 'groß 6,-', 'Bienenwachs'],
  strick: ['Mütze 9,-', 'Schal 12,-', 'reine Wolle'], leder: ['Gürtel 15,-', 'Börse 18,-', 'Handarbeit'],
};
export const PICTURE = {
  white: rect(0, 0, 48, 48),
  /** Needles, from the twig (left) outwards. */
  fir: rect(64, 0, 128, 60),
  straw: rect(200, 0, 128, 60),
  boards: rect(0, 64, 512, 240),
  shingles: rect(512, 64, 512, 240),
  plaster: rect(1024, 64, 512, 240),
  tiles: rect(1536, 64, 512, 240),
  red: rect(0, 312, 512, 56),
  green: rect(512, 312, 512, 56),
  gold: rect(1024, 312, 512, 56),
  blue: rect(1536, 312, 512, 56),
  goods: Object.fromEntries(GOODS.map((g, i) => [g, rect(...goodsAt(i), 400, 240)])) as Record<Goods, Rect>,
  /** Stone setts, a metre and a half each way; it goes on without a seam. */
  setts: rect(0, 1792, 256, 256),
  price: (k: Kind): Rect => PRICE[k],
  sign: (h: Hut): Rect => PICTURE.named(signOf(h)),
  named: (text: string): Rect => {
    const i = SIGNS.indexOf(text);
    return i < 0 || i >= SIGNS_MOST ? PICTURE.white : rect(...signAt(i), SIGN_AT.w, SIGN_AT.h);
  },
};

const priceAt = (i: number): number => 336 + i * 84;
const PRICE = Object.fromEntries((Object.keys(PRICES) as Kind[]).map((k, i) => [k, rect(priceAt(i), 0, 84, 60)])) as Record<Kind, Rect>;

function paint(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const p = c.getContext('2d')!;
  let seed = 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grey = (v: number): string => `rgb(${v},${v},${v})`;
  p.fillStyle = '#fff';
  p.fillRect(0, 0, SIZE, SIZE);
  for (const [x, dark, light] of [[64, 95, 145], [200, 130, 120]] as const) {
    p.fillStyle = grey(dark);
    p.fillRect(x, 0, 128, 60);
    p.lineWidth = 1.6;
    for (let i = 0; i < 170; i++) {
      p.strokeStyle = grey(110 + rnd() * light);
      const [a, b] = [x - 6 + rnd() * 128, rnd() * 60];
      const steep = x > 100 ? (rnd() - 0.5) * 30 : -9 - rnd() * 6;
      p.beginPath();
      p.moveTo(Math.max(x, a), b);
      p.lineTo(Math.min(x + 127, a + 9 + rnd() * 8), Math.min(59, Math.max(0, b + steep)));
      p.stroke();
    }
  }
  p.fillStyle = '#fff';
  p.fillRect(48, 0, 16, 60);
  p.fillRect(192, 0, 8, 60);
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
  // shingles, and round-ended roof tiles
  for (const [x0, wide, high] of [[512, 24, 30], [1536, 20, 24]] as const) {
    p.fillStyle = grey(110);
    p.fillRect(x0, 64, 512, 240);
    for (let r = 0; r * high < 240; r++) for (let i = -1; i * wide < 512; i++) {
      const [x, y] = [x0 + i * wide + ((r % 2) * wide) / 2, 64 + r * high];
      const from = Math.max(x0, x + 1);
      p.fillStyle = grey(165 + rnd() * 75);
      p.fillRect(from, y, Math.min(x0 + 512, x + wide - 1) - from, high - 3);
      p.fillStyle = 'rgba(0,0,0,.42)';
      p.fillRect(from, y + high - 3, Math.min(x0 + 512, x + wide - 1) - from, 3);
    }
  }
  // plaster, a little uneven
  p.fillStyle = grey(236);
  p.fillRect(1024, 64, 512, 240);
  for (let i = 0; i < 900; i++) {
    p.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${rnd() * 0.25})` : `rgba(90,75,60,${rnd() * 0.09})`;
    const r = 3 + rnd() * 16;
    p.beginPath();
    p.ellipse(1024 + r + rnd() * (512 - 2 * r), 64 + r + rnd() * (240 - 2 * r), r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, 7);
    p.fill();
  }
  for (const [x, colour, base] of [[0, '#a3201c', '#f0e8d8'], [512, '#1f5a34', '#f0e8d8'], [1024, '#caa04a', '#f7f1e4'], [1536, '#3f7fb5', '#f3f1ea']] as const) {
    p.fillStyle = base;
    p.fillRect(x, 312, 512, 56);
    p.fillStyle = colour;
    for (let i = 0; i < 12; i++) p.fillRect(x + (i * 512) / 12, 312, 512 / 24, 56);
  }
  GOODS.forEach((g, i) => shelves(p, g, ...goodsAt(i), rnd));
  // setts in rows, every other row half a stone on
  p.fillStyle = '#4c4844';
  p.fillRect(0, 1792, 256, 256);
  for (let r = 0; r < 16; r++) for (let i = 0; i < 16; i++) {
    const tone = 118 + rnd() * 52;
    p.fillStyle = `rgb(${tone + 7},${tone + 1},${tone - 8})`;
    const x = i * 16 + (r % 2) * 8;
    for (const at of x + 16 > 256 ? [x, x - 256] : [x]) {
      p.beginPath();
      const [from, wide, y] = [Math.max(0, at + 1), Math.min(256, at + 15) - Math.max(0, at + 1), 1792 + r * 16 + 1 + rnd()];
      p.roundRect(from, y, wide, 13.4, 4.5);
      p.fill();
      // worn round: light on the crown, dark towards the joints
      const round = p.createRadialGradient(at + 7, y + 5.5, 1, at + 8, y + 6.7, 9);
      round.addColorStop(0, `rgba(255,244,226,${0.2 + rnd() * 0.22})`);
      round.addColorStop(0.55, 'rgba(120,110,100,0)');
      round.addColorStop(1, 'rgba(18,14,10,.6)');
      p.fillStyle = round;
      p.fill();
      p.fillStyle = `rgb(${tone + 7},${tone + 1},${tone - 8})`;
    }
  }
  p.textAlign = 'center';
  p.textBaseline = 'middle';
  Object.values(PRICES).forEach((lines, i) => {
    p.fillStyle = '#20262a';
    p.fillRect(priceAt(i), 0, 84, 60);
    lines.forEach((text, k) => {
      p.fillStyle = k ? '#f1ead6' : '#ffd98a';
      p.font = '700 13px "Chalkboard SE", "Comic Sans MS", sans-serif';
      p.fillText(text, priceAt(i) + 42, 12 + k * 18, 76);
    });
  });
  SIGNS.forEach((text, i) => {
    if (i >= SIGNS_MOST) return;
    const { w, h } = SIGN_AT;
    const [x, y] = signAt(i);
    const [ground, edge, ink] = ([['#4a2415', '#d8b36a', '#ffe9bd'], ['#6a1512', '#e0c080', '#fff0cf'], ['#1d3b27', '#d8b36a', '#ffeec6'], ['#1d2f52', '#cfd6e2', '#fdf6e2'], ['#efe4c8', '#8a5a2a', '#5a1a14']] as const)[(i * 7) % 5]!;
    p.fillStyle = ground;
    p.fillRect(x, y, w, h);
    p.strokeStyle = edge;
    p.lineWidth = 2.5;
    p.strokeRect(x + 6, y + 6, w - 12, h - 12);
    for (const k of [22, w - 22]) {
      p.fillStyle = edge;
      p.beginPath();
      for (let q = 0; q < 10; q++) {
        const [t, r] = [(q / 10) * 2 * Math.PI, q % 2 ? 4 : 10];
        p.lineTo(x + k + Math.sin(t) * r, y + h / 2 - Math.cos(t) * r);
      }
      p.fill();
    }
    p.fillStyle = ink;
    p.font = ['italic 700 38px Georgia, serif', '700 36px Georgia, serif', 'italic 700 36px "Palatino Linotype", Palatino, serif'][i % 3]!;
    p.fillText(text, x + w / 2, y + h / 2 + 2, w - 78);
  });
  return c;
}

/** The back wall behind a counter: three shelves full. 400 by 240. */
function shelves(p: CanvasRenderingContext2D, what: Goods, x0: number, y0: number, rnd: () => number): void {
  const pick = (list: readonly string[]): string => list[Math.floor(rnd() * list.length)]!;
  const [W, H] = [400, 240];
  const disc = (x: number, y: number, r: number): void => {
    p.beginPath();
    p.arc(x, y, r, 0, 7);
    p.fill();
  };
  p.save();
  p.beginPath();
  p.rect(x0, y0, W, H);
  p.clip();
  p.fillStyle = '#8a5c33';
  p.fillRect(x0, y0, W, H);
  for (let i = 0; i < 20; i++) {
    p.fillStyle = `rgba(40,20,8,${0.05 + rnd() * 0.18})`;
    p.fillRect(x0 + i * 20, y0, 18, H);
  }
  // darker into the corners: a room, not a poster
  const shade = p.createLinearGradient(x0, 0, x0 + W, 0);
  for (const [at, a] of [[0, 0.45], [0.2, 0], [0.8, 0], [1, 0.45]] as const) shade.addColorStop(at, `rgba(20,8,2,${a})`);
  for (const y of [y0 + 74, y0 + 150, y0 + 228]) {
    p.fillStyle = 'rgba(20,10,4,.45)';
    p.fillRect(x0, y - 66, W, 8);
    p.fillStyle = '#4b2c16';
    p.fillRect(x0, y, W, 7);
    let x = x0 + 6;
    while (x < x0 + W - 10) {
      if (what === 'drink') {
        const mug = rnd() < 0.62;
        const [w, h] = mug ? [15, 18] : [11, 40];
        p.fillStyle = mug ? pick(['#b3261f', '#23508a', '#f2ead8', '#2f6b45']) : pick(['#3d1420', '#23402a', '#6d3a14']);
        p.fillRect(x, y - h, w, h);
        if (mug) {
          p.fillRect(x, y - h * 2 - 1, w, h);
          p.strokeStyle = p.fillStyle;
          p.lineWidth = 2.5;
          p.strokeRect(x + w, y - 14, 4, 8);
          p.fillStyle = 'rgba(255,255,255,.35)';
          p.fillRect(x + 2, y - h + 2, 2.5, h - 4);
        } else {
          p.fillRect(x + 3.5, y - h - 11, 4, 11);
          p.fillStyle = '#e9dfc6';
          p.fillRect(x + 1, y - 26, 9, 12);
        }
        x += w + 7;
      } else if (what === 'food') {
        const [w, h] = [30 + rnd() * 26, 14 + rnd() * 34];
        p.fillStyle = pick(['#c9c4ba', '#e8dfc8', '#8c8a86', '#c98f3c', '#7a2b1c', '#d8d2c4']);
        p.fillRect(x, y - h, w, h);
        p.fillStyle = 'rgba(255,255,255,.25)';
        p.fillRect(x + 2, y - h + 2, w - 4, 3);
        p.fillStyle = 'rgba(0,0,0,.28)';
        p.fillRect(x, y - 5, w, 5);
        x += w + 6;
      } else if (what === 'nuts') {
        // pointed paper bags
        p.fillStyle = pick(['#c0261f', '#f0e2c0', '#d9a531', '#c0261f']);
        p.beginPath();
        p.moveTo(x, y - 40);
        p.lineTo(x + 20, y - 40);
        p.lineTo(x + 10, y);
        p.fill();
        p.fillStyle = '#5a2c12';
        for (let k = 0; k < 5; k++) disc(x + 3 + k * 3.6, y - 41 - (k % 2) * 3, 3);
        x += 23;
      } else if (what === 'sweet') {
        p.fillStyle = pick(['#6b3516', '#7d4320', '#5a2a10']);
        const r = 13;
        disc(x + r, y - 34, r);
        disc(x + 3 * r - 4, y - 34, r);
        p.beginPath();
        p.moveTo(x + 1, y - 28);
        p.lineTo(x + 2 * r - 2, y - 2);
        p.lineTo(x + 4 * r - 5, y - 28);
        p.fill();
        p.strokeStyle = pick(['#fff3e0', '#f3b7c2', '#ffd97a']);
        p.lineWidth = 2.5;
        p.stroke();
        p.beginPath();
        p.moveTo(x + 12, y - 28);
        p.quadraticCurveTo(x + 24, y - 16, x + 38, y - 28);
        p.stroke();
        x += 51;
      } else if (what === 'honey') {
        p.fillStyle = pick(['#d98a1a', '#b8620f', '#e8b040', '#8a4210']);
        p.fillRect(x, y - 27, 19, 27);
        p.fillStyle = 'rgba(255,240,190,.45)';
        p.fillRect(x + 3, y - 24, 3, 20);
        p.fillStyle = pick(['#e9dfc6', '#c9a24a', '#a3201c']);
        p.fillRect(x - 1, y - 33, 21, 7);
        x += 24;
      } else if (what === 'toys') {
        const h = 20 + rnd() * 34;
        p.fillStyle = pick(['#c02a22', '#d9a531', '#2f6b45', '#e0c090', '#2b4f8c', '#b77a3a']);
        if (rnd() < 0.5) {
          // a little man: body, head, hat
          p.fillRect(x + 2, y - h * 0.6, 12, h * 0.6);
          p.fillStyle = '#eec9a0';
          disc(x + 8, y - h * 0.6 - 5, 5.5);
          p.fillStyle = pick(['#1c1a1a', '#c02a22', '#2f6b45']);
          p.fillRect(x + 3, y - h * 0.6 - 16, 10, 8);
          x += 21;
        } else {
          p.fillRect(x, y - h * 0.5, 30, h * 0.4);
          p.fillStyle = '#5a3218';
          disc(x + 7, y - 4, 4.5);
          disc(x + 23, y - 4, 4.5);
          x += 36;
        }
      } else if (what === 'pots') {
        const [w, h] = [18 + rnd() * 14, 20 + rnd() * 26];
        p.fillStyle = pick(['#7f8fa3', '#b06a3c', '#d8cdb4', '#4f6b72', '#8a4a2c', '#5b7a94']);
        p.beginPath();
        p.moveTo(x + w * 0.25, y);
        p.quadraticCurveTo(x - 4, y - h * 0.6, x + w * 0.3, y - h);
        p.lineTo(x + w * 0.7, y - h);
        p.quadraticCurveTo(x + w + 4, y - h * 0.6, x + w * 0.75, y);
        p.fill();
        p.fillStyle = 'rgba(255,255,255,.28)';
        p.fillRect(x + w * 0.28, y - h * 0.75, 3, h * 0.45);
        x += w + 7;
      } else if (what === 'balls') {
        const r = 6 + rnd() * 6;
        const high = rnd() < 0.5 ? 0 : 30;
        p.fillStyle = pick(['#c02a22', '#d9a531', '#c9ced6', '#2f6b45', '#2b4f8c', '#b0407a', '#e9c25a']);
        disc(x + r, y - r - high, r);
        p.fillStyle = 'rgba(255,255,255,.75)';
        disc(x + r * 0.7, y - r * 1.4 - high, r * 0.24);
        x += r * 2 + 1;
      } else if (what === 'candles') {
        const h = 16 + rnd() * 34;
        p.fillStyle = pick(['#e8d9a8', '#b8322a', '#d9a531', '#efe9dc', '#3f6b45', '#c98a5a']);
        p.fillRect(x, y - h, 13, h);
        p.fillStyle = 'rgba(255,255,255,.3)';
        p.fillRect(x + 2, y - h, 3, h);
        p.fillStyle = '#ffdf8a';
        p.beginPath();
        p.ellipse(x + 6.5, y - h - 5, 2.2, 5, 0, 0, 7);
        p.fill();
        x += 17;
      } else {
        // folded wool
        const w = 38;
        for (let k = 0; k < 5; k++) {
          p.fillStyle = pick(['#a3201c', '#d8cfbc', '#2c4a78', '#39603c', '#c98a2b', '#7c2b4a', '#6b6a68', '#5a3a22']);
          p.fillRect(x, y - 11 * (k + 1), w, 10);
          p.fillStyle = 'rgba(0,0,0,.2)';
          p.fillRect(x, y - 11 * (k + 1) + 8, w, 2);
        }
        x += w + 7;
      }
    }
  }
  p.fillStyle = shade;
  p.fillRect(x0, y0, W, H);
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
