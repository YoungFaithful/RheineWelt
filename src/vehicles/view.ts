// What a vehicle of src/vehicles gives the Player to draw: the same as a car's model, plus its own moving parts.
import * as THREE from 'three';
import type { VehicleModel } from '../core/models';
import type { Car } from '../player/car';
import { turnLamps } from './turn-lamps';

export interface VehicleView extends VehicleModel {
  /** Height above the ground of the line the body leans about; default: a car's springs. */
  leanHeight?: number;
  /** Once per drawn frame, after body and wheels were placed: cranks, forks, rotors, a second body. `alpha` as in Player.render. */
  animate?(car: Car, dt: number, alpha: number): void;
  /** Poses the figure on it (its root is in the scene). Without this it sits at the profile's seat as in a car. */
  rider?(person: THREE.Object3D, car: Car): void;
}

export interface Drawn {
  body: THREE.Group;
  wheels?: THREE.Object3D[];
  /** Stays flat on the ground when the body leans. */
  shadow?: THREE.Object3D;
  lamps?: Record<string, THREE.MeshStandardMaterial>;
}

/** Wraps shapes made in code as a vehicle model. Without wheels the Player gets four empty ones to place. */
export function drawn(d: Drawn, more: Omit<VehicleView, keyof VehicleModel> = {}): VehicleView {
  const root = new THREE.Group();
  root.add(d.body);
  if (d.shadow) root.add(d.shadow);
  const wheels = d.wheels ?? [0, 1, 2, 3].map(() => new THREE.Group());
  root.add(...wheels);
  const lamps: Drawn['lamps'] = { ...d.lamps, ...turnLamps(d.body) };
  return {
    root,
    body: d.body,
    wheels,
    fromFile: false,
    setLamp(name, level) {
      const m = lamps[name];
      if (m) m.emissiveIntensity = (name.startsWith('ind_') ? 0 : 0.12) + level * 2.2;
    },
    ...more,
  };
}
