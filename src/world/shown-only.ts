// Walks through the scene that leave out what is hidden (switch `shownOnly`, docs/dev/shown-only.md). Most of the scene is hidden at
// any moment, and three.js works out the place of every object before each picture all the same.
import * as THREE from 'three';

type Visit = (o: THREE.Object3D) => void;

const usual = THREE.Object3D.prototype.updateMatrixWorld;
/** Objects of hidden parts looked at in one picture: all of them have had their turn after a second or two. */
const IN_TURN = 400;

/** Such an object chooses only while the picture is drawn which of its parts show: all of them have to be ready. */
const choosesLate = (o: THREE.Object3D): boolean => (o as THREE.LOD).isLOD === true;

/** Works out where everything stands that shows below `o`, and `o` itself; its parent must be right already. */
export function placeShown(o: THREE.Object3D): void {
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldAutoUpdate) {
    if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    else o.matrixWorld.copy(o.matrix);
  }
  o.matrixWorldNeedsUpdate = false;
  const { children } = o;
  for (let i = 0; i < children.length; i++) {
    const c = children[i]!;
    if (!c.visible) continue;
    // a figure with bones and a camera have a way of their own
    if (choosesLate(c) || c.updateMatrixWorld !== usual) c.updateMatrixWorld(true);
    else placeShown(c);
  }
}

function eachShown(o: THREE.Object3D, visit: Visit, hidden: THREE.Object3D[]): void {
  visit(o);
  const { children } = o;
  for (let i = 0; i < children.length; i++) {
    const c = children[i]!;
    if (!c.visible) hidden.push(c);
    else if (choosesLate(c)) c.traverse(visit);
    else eachShown(c, visit, hidden);
  }
}

/**
 * One walk for each picture: everything that shows, and a few of the hidden parts in turn. So what does not move is right long
 * before it is shown, also when something shows it in the middle of drawing (barriers and plants by distance).
 */
export function shownWalk(): (root: THREE.Object3D, visit: Visit) => void {
  const hidden: THREE.Object3D[] = [];
  let next = 0;
  return (root, visit) => {
    hidden.length = 0;
    eachShown(root, visit, hidden);
    let seen = 0;
    for (let n = 0; n < hidden.length && seen < IN_TURN; n++) {
      next = (next + 1) % hidden.length;
      const part = hidden[next]!;
      part.updateMatrixWorld(true);
      part.traverse((o) => {
        seen++;
        visit(o);
      });
    }
  };
}
