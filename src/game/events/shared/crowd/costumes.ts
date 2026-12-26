// What people go as. Colours: `top` and `legs` are pairs (main colour, second colour of the pattern); a list of
// pairs means that everybody gets one of them. What is put on stands in wear.ts.
import type { PatternName } from './material';
import type { WearName } from './wear';

type Pair = readonly [string, string];
export interface Costume {
  top: Pair | readonly Pair[];
  topAs: PatternName;
  legs: Pair | readonly Pair[];
  legsAs: PatternName;
  wear: readonly (WearName | (string & {}))[];
  /** Each of them only now and then. */
  perhaps?: readonly (WearName | (string & {}))[];
  /** Share against the others (1). */
  often?: number;
  only?: 'woman' | 'man';
}

/** Short for one costume. */
export const costume = (top: Costume['top'], topAs: PatternName, legs: Costume['legs'], legsAs: PatternName, wear: Costume['wear'], more: Partial<Costume> = {}): Costume => ({ top, topAs, legs, legsAs, wear, ...more });
const c = costume;

export const COSTUMES = {
  clown: c([['#e8c21c', '#c9281f'], ['#2f8f46', '#f0c419'], ['#e2571e', '#2457a6'], ['#f3efe4', '#d8232a']], 'dots', [['#c9281f', '#f0c419'], ['#2457a6', '#e8571e'], ['#2f8f46', '#f0e9da']], 'checks', ['nose', 'ruff'], { often: 1.6, perhaps: ['afro'] }),
  balloons: c([['#d8232a', '#f0c419'], ['#2457a6', '#d8232a'], ['#e8c21c', '#2b6cb0']], 'dots', [['#2f8f46', '#f0e9da']], 'checks', ['nose', 'afro', 'balloon'], { often: 0.22 }),
  clown2: c([['#d8232a', '#f3efe4'], ['#f08a1c', '#2b6cb0'], ['#6a3fa0', '#f0c419']], 'stripes', [['#f0c419', '#2f8f46'], ['#d8232a', '#f3efe4']], 'dots', ['nose', 'curlsC'], { often: 0.9, perhaps: ['minihat', 'ruff'] }),
  pirate: c([['#e9e3d4', '#b32624'], ['#7a2a22', '#e9e3d4'], ['#24304e', '#e9e3d4']], 'plain', [['#2b2320', '#000000'], ['#4a3325', '#000000']], 'plain', ['pirate', 'patch'], { often: 1 }),
  buccaneer: c([['#ece6d6', '#b32624'], ['#24304e', '#ece6d6']], 'stripes', [['#2b2320', '#000000'], ['#7a2a22', '#000000']], 'plain', ['bandana', 'patch'], { often: 0.8 }),
  cowboy: c([['#b2332a', '#e9dcc4'], ['#2f5a94', '#e9dcc4'], ['#7a5a34', '#e4cfa0']], 'checks', [['#33507c', '#8a6238'], ['#6d4a2c', '#5a3c22']], 'plain', ['cowboy', 'sheriff'], { often: 1.6 }),
  cowboy2: c([['#3a2a1e', '#e9dcc4'], ['#8a2f26', '#e9dcc4']], 'plain', [['#33507c', '#3a2619'], ['#2a2622', '#241a14']], 'plain', ['cowboy', 'bandana'], { often: 0.01 }),
  bee: c(['#f2c012', '#1b1a1c'], 'stripes', ['#1f1d20', '#f2c012'], 'plain', ['bugfeelers', 'wings', 'tutu'], { often: 1.2 }),
  ladybird: c(['#cf1f22', '#1b1a1c'], 'dots', ['#1f1d20', '#cf1f22'], 'plain', ['bugfeelers', 'shell'], { often: 1.1 }),
  cow: c(['#f1eee6', '#201d1c'], 'patches', ['#f1eee6', '#201d1c'], 'patches', ['cow', 'tail'], { often: 1.3 }),
  tiger: c([['#ec8a22', '#241812'], ['#e9dfc8', '#241812']], 'tiger', [['#ec8a22', '#241812'], ['#e9dfc8', '#241812']], 'tiger', ['tiger', 'tail'], { often: 1.3 }),
  leopard: c([['#d9a349', '#3a2314'], ['#ea6fa0', '#3a1a28']], 'dots', ['#1f1d20', '#000000'], 'plain', ['cat', 'tail', 'boa'], { often: 1, only: 'woman' }),
  blackcat: c(['#1f1d22', '#c22a55'], 'plain', ['#1f1d22', '#000000'], 'plain', ['cat', 'tail', 'boa'], { only: 'woman' }),
  bunny: c([['#f2b3c4', '#f8f1ec'], ['#f3efe6', '#f2b3c4']], 'belly', [['#f2b3c4', '#f8f1ec'], ['#f3efe6', '#f2b3c4']], 'plain', ['bunny'], { often: 1.2 }),
  frog: c(['#4aa336', '#d6e08a'], 'belly', ['#4aa336', '#d6e08a'], 'plain', ['frog'], { often: 0.5 }),
  chick: c(['#f6cf1f', '#fbeaa0'], 'belly', ['#ef8a1a', '#f6cf1f'], 'plain', ['chick'], { often: 0.7 }),
  mouse: c(['#8f8d92', '#e6dcd8'], 'belly', ['#8f8d92', '#e6dcd8'], 'plain', ['tiger', 'tail'], { often: 0.7 }),
  lion: c(['#d79a35', '#9a4f16'], 'belly', ['#d79a35', '#9a4f16'], 'plain', ['mane', 'tail'], { often: 1 }),
  nun: c(['#1b1a1f', '#f1efe9'], 'plain', ['#1b1a1f', '#f1efe9'], 'plain', ['veil', 'robe', 'cross'], { often: 0.45 }),
  monk: c(['#5a3b24', '#8a6a44'], 'plain', ['#5a3b24', '#8a6a44'], 'plain', ['robe', 'cross'], { often: 0.5, only: 'man' }),
  sailor: c(['#f3f0e8', '#22376b'], 'stripes', [['#f3f0e8', '#22376b'], ['#22376b', '#f3f0e8']], 'plain', ['sailor', 'collar'], { often: 0.9 }),
  devil: c(['#c01a20', '#2a0d10'], 'plain', ['#a5161c', '#2a0d10'], 'plain', ['horns', 'cape', 'tail'], { often: 1.2 }),
  witch: c([['#3a2560', '#e98a1f'], ['#1f1d24', '#7bbf3a']], 'plain', [['#1f1d24', '#e98a1f'], ['#5a2a80', '#1f1d24']], 'stripes', ['witch', 'cape'], { often: 1.1, only: 'woman' }),
  wizard: c(['#23407f', '#f0c419'], 'dots', ['#23407f', '#f0c419'], 'plain', ['witch', 'robe', 'beard'], { often: 0.5, only: 'man' }),
  king: c([['#f1e7cf', '#d8a531'], ['#2a4f9a', '#d8a531']], 'pinstripes', [['#a11d2a', '#f1e7cf'], ['#5b2a86', '#f1e7cf']], 'plain', ['crown', 'kingcape'], { often: 1 }),
  princess: c([['#ef8db4', '#ffffff'], ['#8fc4ea', '#ffffff'], ['#c9a1e0', '#fff3c4']], 'plain', [['#ef8db4', '#fbe3ec'], ['#8fc4ea', '#eaf5fb'], ['#c9a1e0', '#f3e8fa']], 'plain', ['hennin', 'skirt'], { often: 1.3, only: 'woman' }),
  fairy: c([['#f6a6c8', '#fff'], ['#a9dfa0', '#fff'], ['#fff2a8', '#f6a6c8']], 'plain', [['#f8cfe0', '#ffffff'], ['#d3f0c8', '#ffffff']], 'plain', ['wings', 'tutu', 'crown'], { often: 0.9, only: 'woman' }),
  prisoner: c(['#efece4', '#1f1e22'], 'stripes', ['#efece4', '#1f1e22'], 'stripes', ['fez'], { often: 0.5 }),
  viking: c(['#7a6547', '#4c3a26'], 'checks', ['#5a4a38', '#c98a3a'], 'plain', ['viking', 'beard', 'cape'], { often: 1.1, only: 'man' }),
  chef: c(['#f3f1ea', '#b9b6ac'], 'uniform', ['#f3f1ea', '#5a6b86'], 'checks', ['chef'], { often: 0.4 }),
  mexican: c([['#c9281f', '#f0c419'], ['#2f8f46', '#f0e9da']], 'plain', [['#2f8f46', '#e9dcc4'], ['#f0e9da', '#e9dcc4']], 'plain', ['sombrero', 'poncho'], { often: 1 }),
  hippie: c([['#e2571e', '#f0c419'], ['#6a3fa0', '#8fcf4a'], ['#1f8f8a', '#f29bc0']], 'dots', [['#a86f3a', '#6b4a2a'], ['#5b77a8', '#3a2a1c']], 'stripes', ['hippie'], { often: 1.3 }),
  harlequin: c([['#d8232a', '#f3efe4'], ['#1f7a46', '#f0c419'], ['#22376b', '#f3efe4']], 'diamonds', [['#22376b', '#f0c419'], ['#d8232a', '#f3efe4']], 'halves', ['jesterCap', 'ruff'], { often: 1.2 }),
  skeleton: c(['#17161b', '#eeeae0'], 'bones', ['#17161b', '#eeeae0'], 'bones', ['topper'], { often: 0.7 }),
  gent: c([['#f1efe9', '#c5221f'], ['#c5221f', '#f1efe9']], 'pinstripes', ['#f1efe9', '#c5221f'], 'plain', ['straw'], { often: 0.6 }),
  redwhite: c([['#c5221f', '#f1efe9'], ['#f1efe9', '#c5221f']], 'stripes', [['#22376b', '#c5221f'], ['#2a2a30', '#c5221f']], 'plain', ['scarf', 'bucket'], { often: 0.7 }),
  ringed: c([['#c5221f', '#f1efe9'], ['#1f3f86', '#f1efe9'], ['#1f1d22', '#c5221f']], 'stripes', [['#1f1d22', '#c5221f'], ['#1f3f86', '#c5221f']], 'plain', ['curlsC'], { often: 0.45 }),
  neon: c([['#ff4fa0', '#fff'], ['#9be22a', '#1f1d22'], ['#ff8a1a', '#fff']], 'plain', [['#1f1d22', '#fff'], ['#5b2a86', '#fff']], 'plain', ['afro', 'boa'], { often: 1.6 }),
  plain: c(['#000000', '#c5221f'], 'own', ['#000000', '#000000'], 'own', ['nose', 'scarf'], { often: 1.1 }),
  party: c([['#f0c419', '#c5221f'], ['#e8559a', '#f0f0f0'], ['#38a0d8', '#f0c419']], 'own', ['#000000', '#000000'], 'own', ['party'], { often: 1, perhaps: ['nose'] }),
} satisfies Record<string, Costume>;

/** People with a part to play; never picked by chance. */
export const ROLES = {
  jester: c(['#cf1d22', '#f4f0e6'], 'diamonds', ['#cf1d22', '#f4f0e6'], 'halves', ['jesterCap', 'jesterCollar', 'scepter', 'makeup']),
  guardRed: c(['#c4201f', '#f2efe7'], 'uniform', ['#f2efe7', '#1c1b20'], 'plain', ['wigtail', 'tricorn', 'coat', 'plume']),
  guardBlue: c(['#24479a', '#f2efe7'], 'uniform', ['#f2efe7', '#1c1b20'], 'plain', ['wigtail', 'tricorn', 'coat', 'plume']),
  drummerRed: c(['#c4201f', '#f2efe7'], 'uniform', ['#f2efe7', '#1c1b20'], 'plain', ['wigtail', 'tricorn', 'coat', 'drumhip', 'sticks']),
  hornRed: c(['#c4201f', '#f2efe7'], 'uniform', ['#f2efe7', '#1c1b20'], 'plain', ['wigtail', 'tricorn', 'coat', 'trumpet']),
  drummerBlue: c(['#24479a', '#f2efe7'], 'uniform', ['#f2efe7', '#1c1b20'], 'plain', ['wigtail', 'tricorn', 'coat', 'drumhip', 'sticks']),
  hornBlue: c(['#24479a', '#f2efe7'], 'uniform', ['#f2efe7', '#1c1b20'], 'plain', ['wigtail', 'tricorn', 'coat', 'trumpet']),
  /** Guests of honour and people of the societies: the white cap that stands up like a boat, over their own coat. */
  guest: c([['#1b1c22', '#c5221f'], ['#23283a', '#f1efe9'], ['#3a3532', '#c5221f']], 'own', ['#000000', '#000000'], 'own', ['foolscap', 'scarf']),
  society: c([['#b5191d', '#f1efe9'], ['#1f4696', '#f1efe9'], ['#b5191d', '#f0c419']], 'uniform', [['#1c1b20', '#f1efe9'], ['#f1efe9', '#1c1b20']], 'plain', ['foolscap', 'chain']),
  /** The guards' women: a hat with a bush of feathers and a short cape. */
  corps: c([['#1f4696', '#f1efe9'], ['#1f4696', '#f1efe9'], ['#b5191d', '#f1efe9']], 'uniform', ['#f1efe9', '#1c1b20'], 'plain', ['wigtail', 'tricorn', 'bush', 'coat']),
  steward: c(['#f07a12', '#f3f0e0'], 'plain', ['#26303f', '#000000'], 'plain', ['bucket']),
} satisfies Record<string, Costume>;

export type CostumeName = keyof typeof COSTUMES | keyof typeof ROLES;
export const costumeOf = (name: CostumeName): Costume => (COSTUMES as Record<string, Costume>)[name] ?? (ROLES as Record<string, Costume>)[name]!;

/** A costume by chance. */
export function pickCostume(woman: boolean, random: () => number): CostumeName {
  const list = (Object.entries(COSTUMES) as [CostumeName, Costume][]).filter(([, o]) => !o.only || (o.only === 'woman') === woman);
  let r = random() * list.reduce((sum, [, o]) => sum + (o.often ?? 1), 0);
  for (const [name, o] of list) if ((r -= o.often ?? 1) <= 0) return name;
  return list[0]![0];
}
