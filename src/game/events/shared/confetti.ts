// Confetti and paper streamers in the air: scraps in a box round a place, falling and turning by themselves in the
// shader, one drawing.
import * as THREE from 'three';

const COLOURS = [0xe01f26, 0xf6c915, 0x2a8fe0, 0x35a84a, 0xf07cb0, 0xffffff, 0xf08a1c];

export function confettiMaterial(clock: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
  m.name = 'event confetti';
  m.onBeforeCompile = (s) => {
    s.uniforms.uClock = clock;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aFrom; attribute vec4 aFall; uniform float uClock;
mat3 tumble() {
  float t = uClock * .05 * aFall.z + aFall.y * 6.283;
  float a = t * 2.1, b = t * 1.3 + aFall.y * 9.;
  return mat3(cos(a), 0., -sin(a), 0., 1., 0., sin(a), 0., cos(a)) * mat3(1., 0., 0., 0., cos(b), sin(b), 0., -sin(b), cos(b));
}`)
      .replace('#include <beginnormal_vertex>', 'mat3 turnIt = tumble(); vec3 objectNormal = turnIt * normal;')
      .replace('#include <begin_vertex>', `float t = uClock * .05;
vec3 transformed = turnIt * position + aFrom;
transformed.y = mod(aFrom.y - t * aFall.x, aFall.w) + (turnIt * position).y;
transformed.x += .35 * sin(t * 1.1 + aFall.y * 20.);
transformed.z += .35 * cos(t * .9 + aFall.y * 33.);
// none right before the eye
vec3 middle = transformed - turnIt * position;
transformed = middle + turnIt * position * smoothstep(1.6, 4.5, distance(cameraPosition, (modelMatrix * vec4(middle, 1.)).xyz));`);
  };
  m.customProgramCacheKey = () => 'event-confetti';
  return m;
}

/** `box` = width, height, depth. */
export function confetti(material: THREE.Material, count: number, box: readonly [number, number, number], random: () => number): THREE.Mesh {
  const [p, n, c, from, fall, index]: number[][] = [[], [], [], [], [], []];
  const colour = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const [w, h] = random() < 0.12 ? [0.012, 0.13] : [0.02 + random() * 0.013, 0.024 + random() * 0.013];
    const base = p!.length / 3;
    // thicker towards the ground, where it comes together
    const at = [(random() - 0.5) * box[0], random() * box[1], (random() - 0.5) * box[2]];
    colour.setHex(COLOURS[Math.floor(random() * COLOURS.length)]!);
    const f = [0.5 + random() * 0.5, random(), 1 + random() * 2.4, box[1]];
    for (const [x, y] of [[-w, -h], [w, -h], [w, h], [-w, h]] as const) {
      p!.push(x, y, 0);
      n!.push(0, 0, 1);
      c!.push(colour.r, colour.g, colour.b);
      from!.push(...at);
      fall!.push(...f);
    }
    index!.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', p, 3], ['normal', n, 3], ['color', c, 3], ['aFrom', from, 3], ['aFall', fall, 4]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list!, size));
  g.setIndex(index!);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, box[1] / 2, 0), Math.hypot(...box) / 2 + 1);
  const m = new THREE.Mesh(g, material);
  m.name = 'confetti';
  m.userData.shadow = 'none';
  return m;
}
