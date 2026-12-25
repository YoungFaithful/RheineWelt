// Small helpers for shapes and pictures that are made in code.
import * as THREE from 'three';

/** Adds shapes to `to`, one after the other. */
export function builder(to: THREE.Object3D) {
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    to.add(mesh);
    return mesh;
  };
  return { add, box: (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh => add(new THREE.BoxGeometry(w, h, d), m, x, y, z) };
}

/** Triangles from lists of numbers. */
export function triangles(position: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return g;
}

/** A picture painted in code. `coloured`: its colours are meant as on the screen, and it stays sharp at a flat angle. */
export function painted(width: number, height: number, coloured: boolean, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (!coloured) return t;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A round white patch that fades out; `alpha` at the share `at` of its radius. */
export function softDisc(size: number, at: number, alpha: number): THREE.CanvasTexture {
  return painted(size, size, false, (g) => {
    const r = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(at, `rgba(255,255,255,${alpha})`);
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, size, size);
  });
}

/** One line of letters, `size` high and with its middle at `y`, on a plain ground. */
export function lettering(text: string, width: number, height: number, back: string, front: string, size: number, y: number, widest?: number): THREE.CanvasTexture {
  return painted(width, height, true, (g) => {
    g.fillStyle = back;
    g.fillRect(0, 0, width, height);
    g.fillStyle = front;
    g.font = `700 ${size}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, width / 2, y, widest);
  });
}
