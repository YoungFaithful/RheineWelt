// What moves on both helicopter models: rotors, the pale discs they turn into, the wash and the shadow on the ground.
import * as THREE from 'three';
import { isOn } from '../../../core/switches';
import type { Car } from '../../../player/car';
import type { Helicopter } from '../../helicopter';
import { groundShadow } from '../../sketch';
import { drawn, type VehicleView } from '../../view';

/** Real clouds of dust (src/vehicles/air/rotor-wind.ts) instead of the plain rings. */
const WIND = isOn('rotorWind');

/** `rotor` and `tail` are in their places already; they turn about y and x. */
export function flying(body: THREE.Group, rotor: THREE.Group, tail: THREE.Group): VehicleView {
  // a turning rotor is a pale disc to the eye
  const blur = new THREE.MeshBasicMaterial({ color: 0x20242a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(4.6, 48).rotateX(-Math.PI / 2), blur);
  disc.position.copy(rotor.position);
  disc.userData.shadow = 'none';
  const small = new THREE.Mesh(new THREE.CircleGeometry(0.65, 24).rotateY(Math.PI / 2), blur);
  small.position.copy(tail.position);
  small.userData.shadow = 'none';
  body.add(rotor, tail, disc, small);

  // the wash: rings of dust or spray that run outwards on whatever is below
  const dust = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xcfc8b8, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    m.userData.shadow = 'none';
    return m;
  });
  const ground = new THREE.Group();
  ground.add(...dust, groundShadow(3.2, 6.5));
  let clock = 0;
  return drawn(
    { body, shadow: ground },
    {
      leanHeight: 0,
      animate(car: Car, dt: number) {
        const h = car as Helicopter;
        clock += dt;
        const fast = h.rotor;
        rotor.rotation.y += Math.min(fast * 38, 21) * dt;
        tail.rotation.x += Math.min(fast * 90, 40) * dt;
        blur.opacity = THREE.MathUtils.clamp((fast - 0.35) * 0.28, 0, 0.16);
        // stays level on the ground while the machine tilts above it
        ground.quaternion.copy(body.parent!.quaternion).invert();
        ground.position.set(0, -h.height, 0).applyQuaternion(ground.quaternion);
        const near = fast > 0.8 && !WIND ? THREE.MathUtils.clamp(1 - h.height / 9, 0, 1) : 0;
        dust.forEach((d, i) => {
          const t = (clock * 0.9 + i / 3) % 1;
          d.position.y = 0.08 + i * 0.01;
          d.scale.setScalar(2.5 + t * 6);
          (d.material as THREE.MeshBasicMaterial).opacity = near * 0.16 * Math.sin(t * Math.PI);
        });
      },
    },
  );
}
