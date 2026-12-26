// What is printed on trams and buses: destination, name and number, on a canvas that only notes it.
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { operatorName } from '../../src/core/names';
import { part, type PartId } from '../../src/traffic/stock/parts';
import { sign, StockView } from '../../src/traffic/stock/view';

afterEach(() => vi.unstubAllGlobals());

function canvases(): string[] {
  const notes: string[] = [];
  const createElement = () => {
    const c = { width: 0, height: 0, getContext: () => g };
    let ground = 'none';
    const g = {
      fillStyle: '', font: '', textAlign: '', textBaseline: '',
      fillRect: (x: number, y: number, w: number, h: number) => (ground = `${g.fillStyle} ${x} ${y} ${w} ${h}`),
      fillText: (text: string, ...at: number[]) => notes.push([text, `${c.width}x${c.height}`, ground, g.fillStyle, g.font, g.textAlign, g.textBaseline, ...at].join('|')),
    };
    return c;
  };
  vi.stubGlobal('document', { createElement });
  return notes;
}

it('prints destinations as yellow dots or on cloth', () => {
  expect(sign('701 Benrath', false)).toBeNull(); // no page, no picture
  const notes = canvases();
  const t = [sign('701 Benrath', false)!, sign('701 Benrath', true)!];
  expect(notes).toEqual([
    '701 Benrath|384x64|#0b0c0a 0 0 384 64|#d9e02a|bold 46px sans-serif|center|middle|192|34|368',
    '701 Benrath|384x64|#c9ccc8 0 0 384 64|#26282a|bold 42px sans-serif|center|middle|192|34|368',
  ]);
  for (const k of t) expect([k.colorSpace, k.anisotropy]).toEqual([THREE.SRGBColorSpace, 1]);
});

it('letters the bodies with the name of the operator and their numbers', () => {
  const notes = canvases();
  const scene = new THREE.Scene();
  const view = new StockView(scene);
  notes.length = 0; // what is drawn once while loading
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  const parts = (['low_head', 'old_front', 'bus'] as PartId[]).map((id) => ({ ...part(id), z: -20 }));
  for (let i = 0; i < 400 && !notes.some((n) => n.startsWith('6870')); i++) view.update([{ id: 1, parts, braking: false, display: '701' }], camera);
  const [name, wide] = [operatorName(), 'bold 60px Arial, Helvetica, sans-serif|center|middle'];
  expect(notes.filter((n) => !n.startsWith('701')).sort()).toEqual([
    `${name}|314x64|none|#ffffff|${wide}|157|34|310`,
    `${name}|314x64|#0c0d0e 0 0 314 64|#ffffff|${wide}|157|34|310`,
    `2016|218x64|none|#ffffff|${wide}|109|34|214`,
    `2673|218x64|none|#ffffff|${wide}|109|34|214`,
    `6870|218x64|none|#ffffff|${wide}|109|34|214`,
  ].sort());
  const maps = view.group.children.filter((o) => o.name !== 'once while loading').map((o) => ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).map).filter((m) => m !== null && m !== undefined);
  expect(maps.filter((m) => m.anisotropy === 4)).toHaveLength(5);
});
