// Shapes and switching that nothing else looks at: how many corners the coded shapes have and how large they are, that
// furniture and barriers show one level of a cell at a time, and that a chunk of ground keeps every triangle.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { panelShape, pieceShape } from '../../src/world/barriers/shapes';
import { chunkGround } from '../../src/world/ground';
import { crownGeometry, farCrownGeometry } from '../../src/world/overview/crown';
import { PropLayer } from '../../src/world/props';
import { codedShape } from '../../src/world/shapes';
import { shoreGeometry } from '../../src/world/streets';

/** Corners, triangles and size to the centimetre. */
function sum(g: THREE.BufferGeometry): number[] {
  const box = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);
  const corners = g.getAttribute('position').count;
  return [corners, (g.index?.count ?? corners) / 3, ...[...box.min.toArray(), ...box.max.toArray()].map((v) => Math.round(v * 100) / 100 + 0)];
}

describe('coded shapes', () => {
  it('crowns, panels, gates and street furniture', () => {
    expect({ crown: sum(crownGeometry()), farCrown: sum(farCrownGeometry()) }).toMatchInlineSnapshot(`
      {
        "crown": [
          17,
          30,
          -1,
          0,
          -0.95,
          0.81,
          1,
          0.95,
        ],
        "farCrown": [
          7,
          10,
          -0.87,
          0,
          -1.03,
          1.08,
          1.06,
          1.03,
        ],
      }
    `);
    expect(['gate', 'hoop', 'lift'].map((k) => sum(pieceShape(k).geometry))).toMatchInlineSnapshot(`
      [
        [
          312,
          104,
          -0.65,
          0,
          -0.91,
          0.54,
          1.08,
          0.04,
        ],
        [
          384,
          128,
          -0.52,
          0,
          -0.03,
          0.52,
          1,
          0.03,
        ],
        [
          180,
          60,
          -0.16,
          0,
          -0.16,
          0.56,
          3.9,
          0.22,
        ],
      ]
    `);
    expect(['noise', 'guard', 'palace'].map((k) => sum(panelShape(k).solid!))).toMatchInlineSnapshot(`
      [
        [
          396,
          132,
          0,
          0,
          -0.14,
          4,
          3.3,
          0.14,
        ],
        [
          156,
          52,
          -0.03,
          0,
          -0.07,
          4.03,
          0.76,
          0.15,
        ],
        [
          1224,
          408,
          -0.02,
          0,
          -0.16,
          2.02,
          2.25,
          0.16,
        ],
      ]
    `);
    expect(['bench', 'lamp-gas', 'shelter'].map((k) => codedShape(k)!.map((l) => l.parts.map((p) => [...sum(p.geometry), Object.keys(p.geometry.attributes).sort().join()])))).toMatchInlineSnapshot(`
      [
        [
          [
            [
              396,
              132,
              -0.9,
              0,
              -0.22,
              0.9,
              0.88,
              0.31,
              "color,normal,position",
            ],
          ],
          [
            [
              108,
              36,
              -0.9,
              0,
              -0.22,
              0.9,
              0.86,
              0.3,
              "color,normal,position",
            ],
          ],
        ],
        [
          [
            [
              840,
              280,
              -0.25,
              0,
              -0.2,
              0.25,
              4.17,
              0.2,
              "color,normal,position",
            ],
          ],
          [
            [
              96,
              32,
              -0.19,
              0,
              -0.19,
              0.19,
              4,
              0.19,
              "color,normal,position",
            ],
          ],
        ],
        [
          [
            [
              468,
              156,
              -1.9,
              0,
              -0.8,
              1.9,
              2.5,
              0.8,
              "color,normal,position",
            ],
          ],
        ],
      ]
    `);
  });

  it('a pond gets a shore, and ground in chunks keeps its triangles', () => {
    expect(sum(shoreGeometry([{ rings: [[10, 10, 40, 10, 40, 40, 10, 40]] }] as never, () => 30, { x0: 0, z0: 0, size: 500 })!)).toMatchInlineSnapshot(`
      [
        400,
        600,
        9,
        30.01,
        9,
        41,
        30.01,
        41,
      ]
    `);
    const plane = new THREE.PlaneGeometry(500, 500, 50, 50).rotateX(-Math.PI / 2).translate(250, 0, 250);
    const ground = new THREE.Mesh(plane, new THREE.MeshBasicMaterial());
    ground.userData.shadow = 'receive';
    const parts = chunkGround(ground, 0, 0, 500).children as THREE.Mesh[];
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.reduce((n, p) => n + p.geometry.index!.count, 0)).toBe(plane.index!.count);
    expect(parts.every((p) => p.userData.shadow === 'receive' && !p.matrixAutoUpdate && p.material === ground.material)).toBe(true);
  });
});

describe('furniture by distance', () => {
  it('shows one level of a cell at a time and nothing far away', async () => {
    const layer = new PropLayer({ propLevels: async () => [] } as never, () => 0);
    await layer.set([{ model: 'bench', x: 5, z: 5 }, { model: 'bench', x: 9, z: 5 }]);
    const camera = new THREE.PerspectiveCamera();
    const shown = (x: number): string => {
      camera.position.set(x, 1.6, 5);
      camera.updateMatrixWorld();
      layer.update(camera);
      return layer.group.children.filter((c) => c.visible).map((c) => c.name).join();
    };
    const [near, far] = [shown(7), shown(5000)];
    expect(near).not.toBe('');
    expect(far).toBe('');
    expect(shown(7)).toBe(near);
  });
});
