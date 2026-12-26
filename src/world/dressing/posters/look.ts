// The posters themselves, drawn here from the region's list (content/posters.json): colours, a simple picture, words. Invented
// events only. One picture for all sheets, one plain material.
import * as THREE from 'three';
import list from '@region/content/posters.json';
import type { LayerItem, LayerModel } from '../layer';
import { rectFromInstance } from '../materials';
import { BARE, COLUMNS, PAPER, ROWS, type Poster } from './place';

type Pen = CanvasRenderingContext2D;
const [CW, CH] = [256, 362];
const N = Math.min(list.length, PAPER);
const FONT = '"Barlow Semi Condensed", sans-serif';

/** Pictures in a box 256 wide and 150 high, in the poster's second and third colour. */
const PICTURES: Record<string, (g: Pen, a: string, b: string) => void> = {
  tent(g, a, b) {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? a : b;
      g.beginPath();
      g.moveTo(128, 14);
      g.lineTo(28 + i * 25, 92);
      g.lineTo(53 + i * 25, 92);
      g.fill();
      g.fillRect(40 + i * 22, 92, 22, 50);
    }
    g.fillStyle = a;
    g.fillRect(127, 0, 2, 18);
    g.fillRect(129, 0, 22, 9);
  },
  wheel(g, a, b) {
    g.strokeStyle = b;
    g.lineWidth = 4;
    for (const r of [62, 50]) { g.beginPath(); g.arc(128, 74, r, 0, 7); g.stroke(); }
    for (let i = 0; i < 10; i++) {
      const [x, y] = [128 + 62 * Math.cos(i * 0.6283), 74 + 62 * Math.sin(i * 0.6283)];
      g.beginPath();
      g.moveTo(128, 74);
      g.lineTo(x, y);
      g.stroke();
      g.fillStyle = a;
      g.fillRect(x - 9, y - 4, 18, 14);
    }
  },
  blocks(g, a, b) {
    for (let i = 0; i < 15; i++) {
      g.fillStyle = i % 3 ? a : b;
      const s = 24 + ((i * 7) % 5) * 3;
      g.fillRect(26 + (i % 5) * 43, 8 + Math.floor(i / 5) * 46, s, s);
    }
  },
  bolt(g, a, b) {
    g.fillStyle = b;
    g.beginPath();
    g.arc(128, 75, 66, 0, 7);
    g.fill();
    g.fillStyle = a;
    g.beginPath();
    for (const [x, y] of [[150, 0], [84, 82], [122, 82], [100, 150], [176, 58], [134, 58]] as const) g.lineTo(x, y);
    g.fill();
  },
  rings(g, a, b) {
    g.lineWidth = 9;
    for (let i = 0; i < 4; i++) { g.strokeStyle = i % 2 ? b : a; g.beginPath(); g.arc(128, 75, 14 + i * 17, 0, 7); g.stroke(); }
  },
  star(g, a, b) {
    for (const [x, y, r, c] of [[128, 78, 64, a], [46, 40, 22, b], [214, 112, 26, b], [208, 30, 14, a]] as const) {
      g.fillStyle = c;
      g.beginPath();
      for (let i = 0; i < 12; i++) g.lineTo(x + Math.sin(i * 0.5236) * (i % 2 ? r * 0.42 : r), y - Math.cos(i * 0.5236) * (i % 2 ? r * 0.42 : r));
      g.fill();
    }
  },
  confetti(g, a, b) {
    for (let i = 0; i < 70; i++) {
      g.save();
      g.translate((i * 97) % 246, (i * 61) % 146);
      g.rotate(i);
      g.fillStyle = [a, b, '#f2b632', '#3a9a4b'][i % 4]!;
      g.fillRect(-5, -3, 11, 7);
      g.restore();
    }
  },
  ball(g, a, b) {
    g.fillStyle = a;
    g.beginPath();
    g.arc(128, 75, 66, 0, 7);
    g.fill();
    g.fillStyle = '#1b1b1b';
    const five = (x: number, y: number, r: number, t: number): void => { g.beginPath(); for (let i = 0; i < 5; i++) g.lineTo(x + Math.sin(i * 1.2566 + t) * r, y - Math.cos(i * 1.2566 + t) * r); g.fill(); };
    five(128, 75, 22, 0);
    for (let i = 0; i < 5; i++) five(128 + Math.sin(i * 1.2566 + 0.628) * 52, 75 - Math.cos(i * 1.2566 + 0.628) * 52, 14, i * 1.2566 + 0.628);
    g.fillStyle = b;
  },
  cat(g, a) {
    g.fillStyle = a;
    g.beginPath();
    g.ellipse(128, 86, 62, 54, 0, 0, 7);
    g.fill();
    for (const s of [-1, 1]) { g.beginPath(); for (const [x, y] of [[58, 60], [52, 2], [16, 38]] as const) g.lineTo(128 + s * x, y); g.fill(); }
    g.fillStyle = '#e8d24a';
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(128 + s * 24, 78, 12, 6, s * 0.25, 0, 7); g.fill(); }
    g.strokeStyle = '#f6f4ec';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(128, 122, 14, 3.6, 5.8);
    g.stroke();
  },
};
export const canDraw = (picture: string): boolean => picture in PICTURES;

/** As large as the box allows. */
function fitted(g: Pen, text: string, y: number, most: number, wide: number): void {
  g.font = `600 ${most}px ${FONT}`;
  const size = Math.min(most, (most * wide) / g.measureText(text).width);
  g.font = `600 ${size}px ${FONT}`;
  g.fillText(text, CW / 2, y);
}

/** Wait for the font first (index.ts does). */
export function posterSheet(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [CW * COLUMNS, CH * ROWS];
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#c9c4b6';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [i, p] of list.slice(0, N).entries()) {
    const [ground, second, ink] = p.colours as [string, string, string];
    g.save();
    g.translate((i % COLUMNS) * CW, Math.floor(i / COLUMNS) * CH);
    g.beginPath();
    g.rect(0, 0, CW, CH);
    g.clip();
    g.fillStyle = ground;
    g.fillRect(0, 0, CW, CH);
    g.save();
    g.translate(0, 14);
    PICTURES[p.picture]!(g, second, ink);
    g.restore();
    g.fillStyle = ink;
    const title = p.title.split('/');
    const step = Math.min(50, 100 / title.length);
    for (const [k, t] of title.entries()) fitted(g, t, 182 + step * (k + 0.5), step * 1.05, CW - 24);

    for (const [k, t] of p.lines.entries()) fitted(g, t, 308 + (k - 0.5) * 20, 19, CW - 28);
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.lineWidth = 5;
    g.strokeRect(2, 2, CW - 4, CH - 4);
    g.restore();
  }
  // bare paper: rests of what hung there before
  g.save();
  g.translate((PAPER % COLUMNS) * CW, Math.floor(PAPER / COLUMNS) * CH);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = ['#d8d3c4', '#b9b3a3', '#cfc6ae', '#bcc1bf', '#c7b7a4'][i % 5]!;
    const [x, y] = [(i * 83) % 210, (i * 131) % 300];
    g.beginPath();
    for (const [u, v] of [[0, 4], [40 + ((i * 13) % 20), 0], [46, 34 + ((i * 7) % 26)], [22, 60], [3, 40]] as const) g.lineTo(x + u, y + v);
    g.fill();
  }
  g.restore();
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** A sixth of the pillar, one metre high: the middle looks to +z, the axis is the origin. */
function sixth(): THREE.BufferGeometry {
  const [n, r] = [4, 0.655];
  const g = new THREE.PlaneGeometry(1, 1, n, 1);
  const [p, m] = [g.getAttribute('position'), g.getAttribute('normal')];
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) * (Math.PI / 3);
    p.setXYZ(i, Math.sin(a) * r, p.getY(i), Math.cos(a) * r);
    m.setXYZ(i, Math.sin(a), 0, Math.cos(a));
  }
  return g;
}

export function posterModels(sheet: THREE.Texture): Map<string, LayerModel> {
  const material = new THREE.MeshStandardMaterial({ map: sheet, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  material.name = 'posters';
  rectFromInstance(material, 'posters', false);
  const model = (geometry: THREE.BufferGeometry, to: number, radius: number): LayerModel => {
    // pictures are drawn with their top first
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    geometry.computeBoundingSphere();
    return { levels: [{ parts: [{ geometry, material }], to, shadow: 'receive' }], radius };
  };
  return new Map([['round', model(sixth(), 200, 0.9)], ['flat', model(new THREE.PlaneGeometry(1, 1), 110, 0.71)]]);
}

export function* posterItems(posters: readonly Poster[]): Generator<LayerItem> {
  const [at, turn, size, up] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  for (const o of posters) {
    const cell = o.pick === BARE ? PAPER : o.pick % N;
    const [x, y] = [cell % COLUMNS, Math.floor(cell / COLUMNS)];
    yield {
      id: o.id, model: o.round ? 'round' : 'flat',
      matrix: new THREE.Matrix4().compose(at.set(o.x, o.y, o.z), turn.setFromAxisAngle(up, o.r), o.round ? size.set(1, o.h, 1) : size.set(o.w, o.h, 1)),
      data: [(x + 0.004) / COLUMNS, (y + 0.004) / ROWS, (x + 0.996) / COLUMNS, (y + 0.996) / ROWS],
    };
  }
}
