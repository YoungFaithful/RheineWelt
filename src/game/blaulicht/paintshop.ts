// "Zweiter Anstrich": Lutz paints the car in his yard.
// Rules first (pure, tested), then the place with its gate and lamp, and the scene inside.
import * as THREE from 'three';
import type { VehicleModel } from '../../core/models';
import { builder, lettering } from '../../core/shapes';
import type { Place } from '../../core/types';
import { paintedParts } from './view';

export interface Paint {
  id: string;
  name: string;
  hex: string;
}
/** Colours as they stood on the streets in 2005; the names are ours. */
export const PAINTS: Paint[] = [
  { id: 'tannengruen', name: 'Tannengrün', hex: '#12382a' },
  { id: 'petrol', name: 'Petrol', hex: '#0e4a55' },
  { id: 'nachtblau', name: 'Nachtblau', hex: '#131f42' },
  { id: 'silber', name: 'Silber', hex: '#a9adb0' },
  { id: 'feuerrot', name: 'Feuerrot', hex: '#a3150f' },
  { id: 'sonnengelb', name: 'Sonnengelb', hex: '#dba50f' },
  { id: 'anthrazit', name: 'Anthrazit', hex: '#2b2e31' },
  { id: 'cremeweiss', name: 'Cremeweiß', hex: '#e4dcc6' },
];
export const PRICE = { paint: 6000, plate: 4000 } as const;
const SHUT = { seconds: 5, distance: 40 } as const;

/** The gate stays shut while they are right behind him. */
export const gateOpen = (hunted: boolean, unseenFor: number, nearest: number): boolean => !hunted || (unseenFor >= SHUT.seconds && nearest > SHUT.distance);

/** Second coat on the same day costs double, a third there is not. */
export function paintPrice(coatsToday: number): number | null {
  return coatsToday === 0 ? PRICE.paint : coatsToday === 1 ? PRICE.paint * 2 : null;
}

/** Lutz mixes by feeling: Tannengrün sometimes comes out as Petrol. */
export function mixed(wanted: string, chance: number): Paint {
  const p = PAINTS.find((x) => x.id === (wanted === 'tannengruen' && chance < 0.2 ? 'petrol' : wanted));
  if (!p) throw new Error(`paint shop: no colour "${wanted}"`);
  return p;
}

/** A number plate nobody has: the letters are not given out in this form. */
export function newPlate(chance: number): string {
  return `D-QX ${1000 + Math.floor(chance * 8999)}`;
}

/** Gives this one vehicle a colour of its own (materials are shared between vehicles). `wet` 0..1 = shine. */
export function paintVehicle(model: VehicleModel, hex: string, wet = 0): void {
  for (const mesh of paintedParts(model)) {
    let m = mesh.material as THREE.MeshStandardMaterial;
    if (!m.userData['ownPaint']) {
      m = m.clone();
      m.userData = { ...m.userData, ownPaint: true, roughness: m.roughness };
      m.map = null;
      mesh.material = m;
    }
    m.color.set(hex);
    m.roughness = THREE.MathUtils.lerp((m.userData['roughness'] as number) || 0.5, 0.08, wet);
  }
}

/** Gate with lamp and sign, and the room that stands round the car while he paints. */
export class PaintShopView {
  private lamp = new THREE.MeshStandardMaterial({ color: '#223322', emissive: '#22dd44', emissiveIntensity: 3 });
  private room = new THREE.Group();
  readonly gate = new THREE.Group();

  constructor(scene: THREE.Scene, place: Place, y: number) {
    const g = this.gate;
    g.position.set(place.x, y, place.z);
    g.rotation.y = place.heading;
    const steel = new THREE.MeshStandardMaterial({ color: '#5d6a70', roughness: 0.7, metalness: 0.2 });
    const wall = new THREE.MeshStandardMaterial({ color: '#8d8577', roughness: 0.95 });
    const front = builder(g);
    // the front: 5 m ahead of the spot where the car stops
    front.box(6.4, 3.7, 0.3, 0, 1.85, -5.2, wall);
    for (let i = 0; i < 9; i++) front.box(3.6, 0.3, 0.08, 0, 0.17 + i * 0.32, -5.0, steel);
    front.add(new THREE.SphereGeometry(0.11, 14, 10), this.lamp, 0, 3.25, -4.95);
    front.add(new THREE.PlaneGeometry(3.4, 0.5), new THREE.MeshStandardMaterial({ map: lettering('Zweiter Anstrich', 1024, 150, '#e2d7b8', '#7b1f16', 92, 80), roughness: 0.8 }), 0, 3.62, -5.02);
    scene.add(g);

    const r = this.room;
    r.position.copy(g.position);
    r.rotation.y = g.rotation.y;
    const { add, box } = builder(r);
    const brick = new THREE.MeshStandardMaterial({ color: '#b9b2a2', roughness: 0.95, side: THREE.DoubleSide });
    const floor = new THREE.MeshStandardMaterial({ color: '#55534e', roughness: 0.85 });
    box(11, 0.04, 13, 0, 0.03, 0, floor);
    box(11, 4, 0.1, 0, 2, -6.5, brick);
    box(11, 4, 0.1, 0, 2, 6.5, brick);
    box(0.1, 4, 13, -5.5, 2, 0, brick);
    box(0.1, 4, 13, 5.5, 2, 0, brick);
    box(11, 0.1, 13, 0, 4, 0, brick);
    const tube = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#f4f7ff', emissiveIntensity: 4 });
    for (const x of [-2.2, 2.2]) box(0.12, 0.07, 8, x, 3.85, 0, tube);
    PAINTS.forEach((p, i) => add(new THREE.CylinderGeometry(0.15, 0.15, 0.32, 16), new THREE.MeshStandardMaterial({ color: p.hex, roughness: 0.4 }), -1.9 + i * 0.55, 1.36, -6.2));
    box(5, 0.08, 0.5, 0, 1.15, -6.2, new THREE.MeshStandardMaterial({ color: '#6b4a2c', roughness: 0.9 }));
    const light = new THREE.PointLight('#f3f6ff', 60, 14, 1.6);
    light.position.set(0, 3.4, 0);
    r.add(light);
    for (const t of [g, r]) t.traverse((o) => (o.userData.shadow = 'none'));
    r.visible = false;
    scene.add(r);
  }

  setOpen(open: boolean): void {
    this.lamp.emissive.set(open ? '#22dd44' : '#ee2211');
    this.lamp.color.set(open ? '#223322' : '#331a16');
  }
  show(on: boolean): void {
    this.room.visible = on;
    this.gate.visible = !on;
  }
}
