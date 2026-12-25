// What one sees of a Klingelstreich: the lit hallway behind an open door, a lit window with somebody in it, and the
// line in the air. Pictures are drawn in code, once.
import * as THREE from 'three';
import { unlit } from '../../../world/night/unlit';
import type { Opening } from './homes';

type Picture = 'hall' | 'room' | 'person';
const pictures = new Map<Picture, THREE.Texture>();

function draw(what: Picture): THREE.Texture {
  let t = pictures.get(what);
  if (t) return t;
  const [w, h] = [128, 192];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext('2d')!;
  const wall = g.createRadialGradient(w / 2, h * 0.18, 4, w / 2, h * 0.3, h * 0.8);
  wall.addColorStop(0, '#fff0c4');
  wall.addColorStop(0.35, '#e9bd76');
  wall.addColorStop(1, '#84592f');
  g.fillStyle = wall;
  g.fillRect(0, 0, w, h);
  if (what === 'hall') {
    // side walls, floor, the lamp, coats on their hooks, a frame at the end of the hall
    g.fillStyle = 'rgba(60,32,12,.35)';
    for (const [a, b] of [[0, 26], [w, w - 26]] as const) (g.beginPath(), g.moveTo(a, 0), g.lineTo(b, 20), g.lineTo(b, h - 34), g.lineTo(a, h), g.fill());
    g.fillStyle = '#5b3a1e';
    (g.beginPath(), g.moveTo(0, h), g.lineTo(26, h - 34), g.lineTo(w - 26, h - 34), g.lineTo(w, h), g.fill());
    g.fillStyle = '#6d4825';
    g.fillRect(48, 74, 32, h - 108);
    g.fillStyle = '#fff8dd';
    (g.beginPath(), g.arc(w / 2, 24, 9, 0, 7), g.fill());
    // a rail with two coats: shoulders, body, a sleeve
    g.fillStyle = '#3a2412';
    g.fillRect(82, 66, 24, 3);
    for (const [x, c, l] of [[83, '#5a2320', 46], [94, '#2d3a2a', 54]] as const) {
      g.fillStyle = c;
      (g.beginPath(), g.roundRect(x, 69, 11, l, [5, 5, 1, 1]), g.fill());
      g.fillStyle = 'rgba(0,0,0,.3)';
      g.fillRect(x + 7, 74, 2, l - 12);
    }
  } else {
    g.fillStyle = 'rgba(70,40,18,.55)';
    g.fillRect(74, 96, 40, h - 96); // a cupboard
    g.fillStyle = 'rgba(255,244,214,.6)';
    for (const x of [0, w - 20]) g.fillRect(x, 0, 20, h); // curtains
    if (what === 'person') {
      g.fillStyle = '#21160f';
      (g.beginPath(), g.ellipse(58, 84, 17, 22, 0, 0, 7), g.fill());
      (g.beginPath(), g.ellipse(58, 168, 42, 62, 0, 0, 7), g.fill());
    }
  }
  t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  pictures.set(what, t);
  return t;
}

const PLANE = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0); // hangs on its left edge
const WHITE = new THREE.Color(1, 1, 1);
/** Behind the frame of a window, before its pane; before the leaf of a door. */
const DEPTH = { hall: -0.02, room: -0.124, person: -0.124 };

/** Light in an opening: a door swings, a window goes on at once. */
export class Lit {
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private share = 0;
  open = true;

  constructor(
    private scene: THREE.Scene,
    private at: Opening,
    private what: Picture,
  ) {
    this.mesh = new THREE.Mesh(PLANE, new THREE.MeshBasicMaterial({ map: draw(what) }));
    this.mesh.name = `streich ${what}`;
    this.mesh.rotation.y = at.yaw;
    this.mesh.userData.shadow = 'none';
    const out = DEPTH[what];
    this.mesh.position.set(at.x - (Math.cos(at.yaw) * at.w) / 2 + Math.sin(at.yaw) * out, at.y, at.z + (Math.sin(at.yaw) * at.w) / 2 + Math.cos(at.yaw) * out);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** True while there is something to see. */
  update(dt: number): boolean {
    const speed = this.what === 'hall' ? 4 : 30;
    this.share = Math.max(0, Math.min(1, this.share + (this.open ? dt : -dt) * speed));
    this.mesh.visible = this.share > 0;
    this.mesh.scale.set(Math.max(0.01, this.at.w * this.share), this.at.h, 1);
    unlit(this.mesh.material.color, WHITE);
    return this.open || this.share > 0;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.material.dispose();
  }
}

/** A line in the air over somebody's head, the same size at any distance. */
export class Bubble {
  private sprite: THREE.Sprite;
  private left: number;

  constructor(
    private scene: THREE.Scene,
    readonly text: string,
    at: { x: number; y: number; z: number },
    seconds: number,
  ) {
    this.left = seconds;
    const canvas = document.createElement('canvas');
    const g = canvas.getContext('2d')!;
    const font = "600 40px 'Street Hud', 'Arial Narrow', sans-serif";
    g.font = font;
    const rows: string[] = [''];
    for (const word of text.split(' ')) {
      const longer = `${rows[rows.length - 1]} ${word}`.trim();
      if (g.measureText(longer).width > 440 && rows[rows.length - 1]) rows.push(word);
      else rows[rows.length - 1] = longer;
    }
    const w = Math.ceil(Math.max(...rows.map((r) => g.measureText(r).width))) + 56;
    const h = rows.length * 46 + 30;
    [canvas.width, canvas.height] = [w, h + 24];
    g.font = font;
    g.fillStyle = 'rgba(250,250,246,.95)';
    (g.beginPath(), g.roundRect(0, 0, w, h, 18), g.fill());
    (g.beginPath(), g.moveTo(w / 2 - 16, h - 1), g.lineTo(w / 2, h + 23), g.lineTo(w / 2 + 16, h - 1), g.fill());
    g.fillStyle = '#14181f';
    g.textAlign = 'center';
    rows.forEach((r, i) => g.fillText(r, w / 2, 52 + i * 46));
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false }));
    const unit = 0.00068;
    this.sprite.scale.set(w * unit, (h + 24) * unit, 1);
    this.sprite.center.set(0.5, 0);
    this.sprite.renderOrder = 20;
    this.move(at);
    scene.add(this.sprite);
  }

  move(at: { x: number; y: number; z: number }): void {
    this.sprite.position.set(at.x, at.y, at.z);
  }

  /** False once it is over. */
  update(dt: number): boolean {
    this.left -= dt;
    this.sprite.material.opacity = Math.max(0, Math.min(1, this.left * 4));
    unlit(this.sprite.material.color, WHITE);
    return this.left > 0;
  }

  dispose(): void {
    this.scene.remove(this.sprite);
    this.sprite.material.map?.dispose();
    this.sprite.material.dispose();
  }
}
