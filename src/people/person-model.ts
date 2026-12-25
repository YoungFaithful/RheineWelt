// A figure of the people pack in the shape the Player and the Game know (`PersonModel`).
import type { Motion, PersonModel } from '../core/models';
import type { Figure } from './figure';

export function asPersonModel(figure: Figure): PersonModel {
  let motion: Motion | null = null;
  return {
    root: figure.root,
    figure,
    get fromFile() {
      return figure.ready;
    },
    has: (m) => figure.has(m),
    setMotion(m, speed = 0) {
      const changed = m !== motion;
      motion = m;
      figure.lifted = m === 'jump' || m === 'drive';
      figure.setGear(m !== 'drive');
      if (m === 'jump' || m === 'drive') {
        // the jump clip begins with a slow crouch: the body is in the air already
        if (changed) figure.play(m, { at: m === 'jump' ? 0.55 : 0, fade: 0.15 });
      } else figure.move(m === 'idle' ? 0 : speed);
    },
    update: (dt) => figure.update(dt),
  };
}
