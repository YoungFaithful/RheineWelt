/**
 * Species parameters. Lengths in metres, angles in degrees.
 *
 * profile: crown radius (0..1 of crownRadius) at equal steps from the crown base to the top.
 * trunkTop: how far the trunk runs through as a single stem (fraction of the height);
 *   low = the trunk dissolves into limbs (oak, beech), high = a leader up to the top (birch, spruce).
 * leafColor: mean sRGB colour of a leaf in late spring, before light and shade.
 */
const tree = {
  kind: 'broadleaf', scaffolds: 11, scaffoldAngle: 48, scaffoldReach: 0.5, inertia: 0.7, tropism: 0.1,
  lobeAmp: 0.28, lobeFreq: 1.9, voidThr: 0.36, shell: 0.6, wander: 0.012, flare: 0.4, tipRadius: 0.012,
  cards: [4300, 1800, 340], cardSize: [1.05, 1.6, 3.1], flatness: 0.35, droop: 0.18, barkTile: 1.2,
  branchCut: [0.022, 0.065, 0.13], twigTint: [0.62, 0.58, 0.52], lods: 3, impostor: true,
}

export const SPECIES = {
  lime: {
    ...tree, latin: 'Tilia cordata / T. x europaea', height: 27, crownRadius: 6.6, trunkRadius: 0.31, base: 0.13, trunkTop: 0.74,
    profile: [0.5, 0.84, 0.98, 1, 0.98, 0.91, 0.77, 0.55, 0.22], scaffolds: 17, scaffoldAngle: 42,
    leaves: 'lime', leafLen: 0.085, leafAngle: 55, leafColor: [84, 106, 44], variants: 3, scale: [0.6, 1.3],
  },
  lime_box: { // the clipped avenues of Benrath palace park: green walls on bare trunks
    ...tree, latin: 'Tilia, crown cut into a box', bark: 'lime', height: 11, crownRadius: 2.5, trunkRadius: 0.24, base: 0.25, trunkTop: 0.8, box: 2.25,
    profile: [1, 1, 1, 1, 1, 1, 1, 1, 1], scaffolds: 16, scaffoldAngle: 62, voidThr: 0.05, lobeAmp: 0, shell: 0.9,
    leaves: 'lime', leafLen: 0.085, leafAngle: 55, leafColor: [84, 106, 44], variants: 1, scale: [0.7, 1.2],
    cards: [3000, 1100, 220], cardSize: [0.72, 1.15, 2.2], droop: 0.1, branchCut: [0.02, 0.045, 0.09],
  },
  beech: {
    ...tree, latin: 'Fagus sylvatica', height: 29, crownRadius: 9, trunkRadius: 0.43, base: 0.12, trunkTop: 0.42,
    profile: [0.55, 0.88, 1, 1.02, 1.02, 0.98, 0.88, 0.7, 0.38], scaffolds: 12, scaffoldAngle: 40, tropism: 0.16, flatness: 0.6,
    leaves: 'beech', leafLen: 0.085, leafAngle: 48, leafColor: [70, 95, 42], variants: 2, scale: [0.55, 1.2], barkTile: 1.6,
    cards: [4600, 1800, 360], cardSize: [1.2, 1.85, 3.5],
  },
  plane: {
    ...tree, latin: 'Platanus x hispanica', height: 25, crownRadius: 9, trunkRadius: 0.42, base: 0.2, trunkTop: 0.4,
    profile: [0.4, 0.78, 0.97, 1.03, 1.05, 1, 0.88, 0.68, 0.36], scaffolds: 10, scaffoldAngle: 46, voidThr: 0.42, lobeAmp: 0.34,
    leaves: 'plane', leafLen: 0.17, leafAngle: 60, leafColor: [92, 114, 52], variants: 2, scale: [0.5, 1.3], barkTile: 1.5,
    twigTint: [0.75, 0.68, 0.52], cardSize: [1.25, 1.9, 3.4],
  },
  oak: {
    ...tree, latin: 'Quercus robur', height: 24, crownRadius: 10, trunkRadius: 0.5, base: 0.16, trunkTop: 0.33,
    profile: [0.5, 0.86, 1, 1.03, 1.02, 0.96, 0.84, 0.66, 0.36], scaffolds: 11, scaffoldAngle: 62, inertia: 0.4, wander: 0.02,
    voidThr: 0.44, lobeAmp: 0.34, lobeFreq: 2.3, leaves: 'oak', leafLen: 0.105, leafAngle: 50, leafColor: [77, 97, 42],
    variants: 2, scale: [0.5, 1.4], barkTile: 1.0, cardSize: [1.2, 1.85, 3.5],
  },
  chestnut: {
    ...tree, latin: 'Aesculus hippocastanum', height: 22, crownRadius: 7.8, trunkRadius: 0.38, base: 0.13, trunkTop: 0.5,
    profile: [0.62, 0.92, 1, 1.02, 1, 0.94, 0.82, 0.63, 0.32], scaffolds: 14, scaffoldAngle: 55, voidThr: 0.3, lobeAmp: 0.22,
    leaves: 'chestnut', compound: 7, leafLen: 0.24, leafAngle: 60, leafColor: [64, 92, 38], variants: 1, scale: [0.55, 1.3],
    cardSize: [1.3, 1.85, 3.3], cards: [4000, 1700, 320], droop: 0.3,
  },
  birch: {
    ...tree, latin: 'Betula pendula', height: 20, crownRadius: 3.9, trunkRadius: 0.16, base: 0.2, trunkTop: 0.92,
    profile: [0.4, 0.8, 1, 1.02, 0.96, 0.85, 0.68, 0.46, 0.16], scaffolds: 26, scaffoldAngle: 36, voidThr: 0.55, lobeAmp: 0.42, lobeFreq: 3,
    tropism: -0.05, flare: 0.35, leaves: 'birch', leafLen: 0.055, leafAngle: 55, leafColor: [94, 118, 54], variants: 2, scale: [0.4, 1.25],
    cards: [2500, 1150, 260], cardSize: [0.8, 1.15, 2.0], droop: 0.95, flatness: 0.1, barkTile: 0.7, branchCut: [0.012, 0.03, 0.06],
    twigTint: [0.26, 0.2, 0.18], tipRadius: 0.007,
  },
  pine: {
    ...tree, kind: 'conifer', latin: 'Pinus sylvestris', height: 24, crownRadius: 4.6, trunkRadius: 0.23, base: 0.5, trunkTop: 0.88,
    profile: [0.45, 0.8, 1, 0.98, 0.95, 0.9, 0.78, 0.58, 0.25], scaffolds: 15, scaffoldAngle: 74, voidThr: 0.52, lobeAmp: 0.42, lobeFreq: 2.8,
    needles: { tuft: true, len: 0.06, width: 0.0032 }, leafColor: [70, 92, 66], variants: 1, scale: [0.4, 1.3], wander: 0.018,
    cards: [3600, 1500, 300], cardSize: [0.85, 1.2, 2.1], droop: -0.25, flatness: 0.3, barkTile: 1.0, barkTop: [1, 0.66, 0.42], barkLow: [0.52, 0.64, 0.74],
  },
  spruce: {
    ...tree, kind: 'conifer', latin: 'Picea abies', height: 26, crownRadius: 3.9, trunkRadius: 0.22, base: 0.07, trunkTop: 1, whorls: true,
    profile: [0.95, 1, 0.9, 0.78, 0.65, 0.52, 0.38, 0.22, 0.03],
    needles: { tuft: false, len: 0.02, width: 0.0034 }, leafColor: [46, 66, 40], variants: 1, scale: [0.3, 1.3],
    cards: [3900, 1500, 260], cardSize: [1.0, 1.5, 2.8], droop: 0.35, flatness: 0.85, tipRadius: 0.024, branchCut: [0.026, 0.05, 0.09],
  },
  fruit: {
    ...tree, latin: 'Malus / Prunus (garden fruit tree)', height: 6, crownRadius: 2.6, trunkRadius: 0.1, base: 0.27, trunkTop: 0.38,
    profile: [0.5, 0.85, 1, 1, 0.92, 0.8, 0.62, 0.4, 0.15], scaffolds: 7, scaffoldAngle: 50, voidThr: 0.4, lobeAmp: 0.36, tipRadius: 0.006,
    leaves: 'fruit', leafLen: 0.075, leafAngle: 45, leafColor: [80, 104, 50], variants: 2, scale: [0.6, 1.4],
    cards: [2200, 850, 150], cardSize: [0.6, 0.92, 1.7], barkTile: 0.6, branchCut: [0.009, 0.02, 0.04], flare: 0.3,
  },
  shrub_dogwood: {
    ...tree, latin: 'Cornus sanguinea type', bark: 'fruit', height: 2.4, crownRadius: 1.35, trunkRadius: 0.028, base: 0.05, trunkTop: 0.3, stems: 7,
    profile: [0.6, 0.85, 0.98, 1, 0.96, 0.86, 0.7, 0.5, 0.2], scaffolds: 0, voidThr: 0.34, lobeAmp: 0.32, tipRadius: 0.004, flare: 0,
    leaves: 'dogwood', leafLen: 0.075, leafAngle: 45, leafColor: [86, 110, 48], variants: 1, scale: [0.6, 1.5],
    cards: [1300, 300, 70], cardSize: [0.46, 0.85, 1.3], barkTile: 0.5, branchCut: [0.0085, 0.014, 0.022], impostor: false,
  },
  shrub_laurel: {
    ...tree, latin: 'Prunus laurocerasus / Rhododendron type', bark: 'fruit', height: 1.7, crownRadius: 1.25, trunkRadius: 0.028, base: 0.02, trunkTop: 0.3, stems: 6,
    profile: [0.8, 0.95, 1, 1, 0.97, 0.9, 0.76, 0.55, 0.22], scaffolds: 0, voidThr: 0.28, lobeAmp: 0.26, tipRadius: 0.004, flare: 0,
    leaves: 'laurel', leafLen: 0.12, leafAngle: 40, leafColor: [54, 78, 38], variants: 1, scale: [0.6, 1.6],
    cards: [1200, 280, 70], cardSize: [0.5, 0.85, 1.25], barkTile: 0.5, branchCut: [0.0085, 0.014, 0.022], impostor: false,
  },
  hedge: {
    ...tree, latin: 'Carpinus betulus, clipped', bark: 'fruit', hedge: { length: 2, height: 1.5, depth: 0.7 }, height: 1.5, crownRadius: 0.35,
    leaves: 'hedge', leafLen: 0.06, leafAngle: 45, leafColor: [70, 96, 40], variants: 1, scale: [0.7, 1.2],
    cards: [900, 260, 0], cardSize: [0.36, 0.62, 0], flatness: 0, impostor: false,
  },
}
