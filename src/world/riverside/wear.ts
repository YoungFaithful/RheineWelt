// What people carry on the promenade in large pictures: rucksacks, cameras, bottles. Sewn only when somebody has them.
import * as THREE from 'three';
import { ball, box, tube, Sewing } from '../../game/events/shared/crowd/wear';

const DARK = '#1d1d20';

export const WEAR: Readonly<Record<string, () => Sewing>> = {
  rucksack: () => new Sewing('chest').add(ball(0.17, 12), 'B', [0, -0.08, 0.2], [0, 0, 0], [0.95, 1.3, 0.62]).add(ball(0.1, 9), 'B', [0, -0.15, 0.285], [0, 0, 0], [1.1, 0.9, 0.5]),
  satchel: () => new Sewing('hip').add(box(0.09, 0.22, 0.28), DARK, [0.23, 0, 0.04]).on('chest').add(tube([[0.17, -0.28, -0.1], [0, -0.02, -0.165], [-0.12, 0.15, -0.03], [-0.02, 0, 0.13], [0.16, -0.28, 0.1]], 0.012, 18, 5), DARK),
  camera: () => new Sewing('head').add(box(0.098, 0.06, 0.026), '#b9bcc0', [0, 0.118, -0.2]).add(new THREE.CylinderGeometry(0.02, 0.022, 0.022, 12), '#77797d', [0.012, 0.118, -0.222], [Math.PI / 2, 0, 0]).add(box(0.05, 0.038, 0.002), '#8fb3cf', [0, 0.116, -0.186]),
  cup: () => new Sewing('right').add(new THREE.CylinderGeometry(0.038, 0.029, 0.1, 14), '#efece4', [0, 0.015, 0]).add(new THREE.CylinderGeometry(0.036, 0.036, 0.004, 14), '#5a2c12', [0, 0.058, 0]),
};
