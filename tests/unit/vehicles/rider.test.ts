import * as THREE from 'three';
import { expect, it } from 'vitest';
import { poseRider } from '../../../src/vehicles/rider';

const v = (): THREE.Vector3 => new THREE.Vector3();

it('a figure without joints is not posed, and says so: swimming relies on it', () => {
  const placeholder = new THREE.Group().add(new THREE.Mesh());
  expect(poseRider(placeholder, new THREE.Object3D(), { hip: v(), crouch: 0, feet: [v(), v()], hands: [v(), v()] })).toBe(false);
  expect(placeholder.position.length()).toBe(0);
});
