// What moves on both plane models: the propeller, the pale disc it turns into, the shadow on the ground.
import * as THREE from 'three';
import type { Car } from '../../../player/car';
import type { Plane } from '../../air/plane';
import { groundShadow } from '../../sketch';
import { drawn, type VehicleView } from '../../view';

/** `prop` turns about z. */
export function pulled(body: THREE.Group, prop: THREE.Group): VehicleView {
  prop.position.set(0, 1.12, -2.74);
  const blur = new THREE.MeshBasicMaterial({ color: 0x20242a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 36), blur);
  disc.position.copy(prop.position);
  disc.userData.shadow = 'none';
  body.add(prop, disc);
  const ground = new THREE.Group();
  ground.add(groundShadow(9, 7));
  return drawn(
    { body, shadow: ground },
    {
      leanHeight: 0,
      animate(car: Car, dt: number) {
        const p = car as Plane;
        prop.rotation.z += p.prop * (14 + 12 * p.lever) * dt;
        blur.opacity = THREE.MathUtils.clamp((p.prop - 0.3) * 0.32, 0, 0.18);
        ground.quaternion.copy(body.parent!.quaternion).invert();
        ground.position.set(0, -p.height, 0).applyQuaternion(ground.quaternion);
        ground.visible = p.height < 40;
      },
    },
  );
}
