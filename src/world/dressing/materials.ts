// The materials of the street kit and the parked cars. Every model is one mesh per level: what a
// point is made of stands in the fourth channel of its vertex colour (tools/assets/street/publish.mjs),
// so a lamp with its glass globe apart costs one draw call, and all kinds share one shader.
import { LAMP_NOW } from '../night/dark';
import * as THREE from 'three';
import { GRIMY, grimeFragment, grimeVertex } from './grime';
import { fallenLie } from '../season';
import { brightens } from '../night/beams';
import { isOn } from '../../core/switches';
import { reflectStreet } from '../../vehicles/paint';
import { shadeOfCopies } from '../../vehicles/shade';
import { agePosts } from '../finer/posts';

const PART = 'floor(vColor.a * 4. + .5)';
/** The part that is a light. */
export const GLOWS = 3;

async function texture(url: string, colour: boolean, anisotropy: number): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.flipY = false; // the uv come from glTF files
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Half the width and height, a quarter of the room on the graphics chip. */
async function halve(t: THREE.Texture): Promise<void> {
  const was = t.image as HTMLImageElement;
  t.image = await createImageBitmap(was, { resizeWidth: was.width >> 1, resizeHeight: was.height >> 1, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  t.needsUpdate = true;
}

export interface KitMaterials {
  opaque: THREE.Material;
  glass: THREE.Material;
  cutout: THREE.Material;
  decal: THREE.Material;
  /** The material `opaque` with the pictures of another folder (color.jpg, orm.jpg, normal.jpg): the same shader. */
  repaint(base: string): Promise<THREE.Material>;
}

/** `night` 0..1 lights the lamps. */
export async function kitMaterials(base: string, night: { value: number }, anisotropy: number): Promise<KitMaterials> {
  const [color, orm, normal, signs, prints, cut, decals] = await Promise.all([
    texture(`${base}/kit_color.jpg`, true, anisotropy), texture(`${base}/kit_orm.jpg`, false, anisotropy), texture(`${base}/kit_normal.jpg`, false, anisotropy),
    texture(`${base}/signs.jpg`, true, anisotropy), texture(`${base}/prints.jpg`, true, anisotropy), texture(`${base}/cutout.png`, true, anisotropy), texture(`${base}/decals.png`, true, anisotropy),
  ]);
  const solid = (color: THREE.Texture, orm: THREE.Texture, normal: THREE.Texture): THREE.Material => {
    const opaque = new THREE.MeshStandardMaterial({ map: color, roughnessMap: orm, metalnessMap: orm, normalMap: normal, normalScale: new THREE.Vector2(0.8, 0.8), metalness: 1, roughness: 1, vertexColors: true });
    opaque.name = 'street kit';
    opaque.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uSigns: { value: signs }, uPrints: { value: prints }, uNight: night });
      // a lamp that was knocked over is dark
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vStands; varying float vSeed;\n' + LAMP_NOW).replace('#include <begin_vertex>', `#include <begin_vertex>
        vStands = 1.; vSeed = .5;
        #ifdef USE_INSTANCING
        vStands = step(.7, normalize(instanceMatrix[1].xyz).y);
        vSeed = seedAt(instanceMatrix[3].xz);
        #endif`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uSigns; uniform sampler2D uPrints; uniform float uNight; varying float vStands; varying float vSeed;\n' + LAMP_NOW)
        .replace('#include <map_fragment>', `float part = ${PART};
          { vec4 a = texture2D(map, vMapUv), b = texture2D(uSigns, vMapUv), c = texture2D(uPrints, vMapUv);
            diffuseColor.rgb *= part < .5 ? a.rgb : part < 1.5 ? b.rgb : part < 2.5 ? c.rgb : vec3(.75); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (part > .5) roughnessFactor = part < 1.5 ? .42 : .55;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (part > .5) metalnessFactor = 0.;')
        .replace('#include <normal_fragment_maps>', 'vec3 plainNormal = normal;\n#include <normal_fragment_maps>\nif (part > .5) normal = plainNormal;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (part > 2.5) totalEmissiveRadiance += vColor.rgb * (.12 + 5. * lampNow(uNight, vSeed) * vStands);');
      if (isOn('finerProps')) agePosts(s);
    };
    opaque.customProgramCacheKey = () => 'street-kit';
    return opaque;
  };
  const opaque = solid(color, orm, normal);
  const repaint = async (base: string): Promise<THREE.Material> => {
    const own = await Promise.all([texture(`${base}/color.jpg`, true, anisotropy), texture(`${base}/orm.jpg`, false, anisotropy), texture(`${base}/normal.jpg`, false, anisotropy)]);
    const m = solid(...own);
    m.name = base.split('/').pop()!;
    return m;
  };

  const glass = new THREE.MeshStandardMaterial({ color: 0xcfe0db, transparent: true, opacity: 0.2, roughness: 0.06, side: THREE.DoubleSide, depthWrite: false });
  glass.name = 'street glass';

  const cutout = new THREE.MeshStandardMaterial({ map: cut, alphaTest: 0.35, roughness: 0.6, vertexColors: true, side: THREE.DoubleSide });
  cutout.name = 'street cutout';
  cutout.onBeforeCompile = (s) => {
    // thin wire fades away in the smaller texture levels: raise the alpha with the level
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 tx = vMapUv * vec2(textureSize(map, 0)); float lv = max(0., .5 * log2(max(dot(dFdx(tx), dFdx(tx)), dot(dFdy(tx), dFdy(tx))))); diffuseColor.a *= 1. + lv * .4; }`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vColor.rgb;');
  };
  cutout.customProgramCacheKey = () => 'street-cutout';

  const decal = new THREE.MeshStandardMaterial({ map: decals, color: 0xb4b2ae, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, roughness: 0.85 });
  decal.name = 'street decal';
  rectFromInstance(decal, 'street-decal', true);
  return { opaque, glass, cutout, decal, repaint };
}

/** Added to the opacity of fallen leaves, hundredths. */
export const LEAVES = 128;
/** Each copy shows its own rectangle `iRect` (u0, v0, u1, v1) of the texture. With `fades`, twice the
 * opacity in hundredths is added to v1; fallen leaves have LEAVES more hundredths and lie there only in their season. */
export function rectFromInstance(m: THREE.MeshStandardMaterial, key: string, fades: boolean): void {
  m.onBeforeCompile = (s) => {
    if (fades) s.uniforms.uFallen = fallenLie;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 iRect; varying float vFade;${fades ? ' uniform float uFallen;' : ''}`).replace('#include <uv_vertex>', `#include <uv_vertex>
${fades ? `float hundredths = floor(iRect.w / 2.); float gone = step(${LEAVES - 0.5}, hundredths), part = hundredths - gone * ${LEAVES}.; vFade = part * .01 * mix(1., clamp((uFallen * 1.2 - fract(part * .377)) * 6., 0., 1.), gone); vMapUv = mix(iRect.xy, vec2(iRect.z, iRect.w - 2. * hundredths), uv);` : 'vFade = 1.; vMapUv = mix(iRect.xy, iRect.zw, uv);'}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;').replace('#include <map_fragment>', `#include <map_fragment>\n${fades ? 'diffuseColor.a *= vFade;' : ''}`);
  };
  m.customProgramCacheKey = () => key;
}

export interface CarMaterials {
  opaque: THREE.Material;
  glass: THREE.Material;
  /** Soft dark patch under a car. */
  shadow: THREE.Material;
}

/** Added to the number of the plate when the paint has metal flake. */
export const METALLIC = 32;
/** Copies carry `iPaint` = paint colour (linear) and number of the plate, see METALLIC. */
export async function carMaterials(base: string, plateCell: [number, number], anisotropy: number): Promise<CarMaterials> {
  const pictures = await texture(`${base}/parked.webp`, true, anisotropy);
  await halve(pictures); // at three metres one sees no difference, and it is the largest picture of all
  const opaque = new THREE.MeshStandardMaterial({ map: pictures, vertexColors: true, roughness: 1, metalness: 1 });
  opaque.name = 'parked car';
  const dirty = isOn('mouldedBins') || isOn('mouldedSignals') || isOn('mouldedStops') || isOn('mouldedShelters');
  opaque.onBeforeCompile = (s) => {
    reflectStreet(s, 1);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 _surf; attribute vec4 iPaint; varying vec2 vSurf; flat varying vec4 vPaint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = _surf; vPaint = iPaint;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurf; flat varying vec4 vPaint;')
      .replace('#include <map_fragment>', `float part = ${PART};
        { vec2 at = vMapUv;
          if (part > 1.5 && part < 2.5) { float cell = mod(floor(vPaint.a + .5), ${METALLIC}.); at += vec2(mod(cell, 2.), floor(cell / 2.)) * vec2(${plateCell.join()}); }
          diffuseColor.rgb *= textureGrad(map, at, dFdx(vMapUv), dFdy(vMapUv)).rgb * (part > .5 && part < 1.5 ? vPaint.rgb : vec3(1.)); }`)
      .replace('#include <roughnessmap_fragment>', dirty
        // lacquer has .38 in the file; what is rougher is the plastic of a bin's lid (bin-look.ts)
        ? 'float roughnessFactor = part > .5 && part < 1.5 && vSurf.x < .4 ? min(vSurf.x, .2) : vSurf.x + (.85 - vSurf.x) * filth;'
        : 'float roughnessFactor = part > .5 && part < 1.5 ? min(vSurf.x, .2) : vSurf.x;')
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = part > .5 && part < 1.5 ? .45 * step(${METALLIC - 0.5}, vPaint.a) : vSurf.y;`);
    if (!dirty) return;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${grimeVertex.head}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${grimeVertex.body}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${grimeFragment.head}`)
      .replace('#include <alphatest_fragment>', `float filth = part > ${GRIMY - 0.5} ? grime(diffuseColor.rgb, vSurf.x) : 0.;\n#include <alphatest_fragment>`);
  };
  opaque.customProgramCacheKey = () => 'parked-car';

  const glass = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.05, depthWrite: false });
  glass.name = 'parked car glass';
  glass.onBeforeCompile = (s) => {
    reflectStreet(s, 1);
    // the fourth channel holds a quarter of the opacity
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', 'diffuseColor = vec4(vColor.rgb, min(1., vColor.a * 4.));').replace('#include <opaque_fragment>', isOn('carGlass') ? 'outgoingLight -= totalDiffuse * vec3(.8, .66, .7);\n#include <opaque_fragment>' : '#include <opaque_fragment>');
  };
  glass.customProgramCacheKey = () => 'parked-car-glass';

  if (isOn('carShade')) return { opaque, glass, shadow: shadeOfCopies() };
  const shadow = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  shadow.name = 'parked car shade';
  shadow.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <map_fragment>', '{ vec2 e = smoothstep(vec2(0.), vec2(.24, .13), vQ) * smoothstep(vec2(0.), vec2(.24, .13), 1. - vQ); diffuseColor.a = .72 * e.x * e.y; }');
  };
  shadow.customProgramCacheKey = () => 'parked-car-shade';
  return { opaque, glass, shadow };
}

/**
 * Lamp light on the ground at night, fading outwards (`aFall` 1 at the lamp, 0 at the rim; `aSeed` the lamp's moment in the dusk). What lies there gets brighter
 * and a little warm light comes on top, so that asphalt, lines and kerbs stay to be seen in it.
 */
export function lampLightMaterial(night: { value: number }): THREE.Material {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.74, 0.43) });
  brightens(m);
  m.name = 'lamp light';
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFall; attribute float aSeed; varying float vFall; varying float vOn; uniform float uNight;\n' + LAMP_NOW).replace('#include <begin_vertex>', '#include <begin_vertex>\nvFall = aFall; vOn = lampNow(uNight, aSeed);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFall; varying float vOn;').replace('#include <opaque_fragment>', 'float fall = clamp( vFall, 0.0, 1.0 ); // at the edge of a patch seen edge-on it runs far past its ends: a blinding spot\nfloat lit = fall * fall * ( 1.6 - 0.6 * fall ) * clamp( vOn, 0.0, 1.0 );\ngl_FragColor = vec4( diffuse * 0.036 * lit, 1.0 + 1.8 * lit );');
  };
  m.customProgramCacheKey = () => 'lamp-light';
  return m;
}
