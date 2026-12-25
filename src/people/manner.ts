// How a named person stands about: shifts weight, looks round now and then, looks at the player when
// he is close, and turns to him and talks with the hands in a conversation.
import type { Vec3 } from '../core/types';
import type { Figure } from './figure';

/** Within this distance the head follows the player. */
export const NOTICE = 4;
/** Height of the player's face above his feet. */
export const FACE = 1.58;

export class Manner {
  private next = 4 + Math.random() * 8;
  private talking = false;

  constructor(
    private figure: Figure,
    private heading: number,
  ) {}

  update(dt: number, player: Vec3, talking: boolean): void {
    const f = this.figure;
    const p = f.root.position;
    const near = Math.hypot(player.x - p.x, player.z - p.z) < NOTICE && Math.abs(player.y - p.y) < 3;
    f.lookAt(near || talking ? player : null, FACE);
    if (!f.isTurning) {
      f.turnTo(talking ? Math.atan2(p.x - player.x, p.z - player.z) : this.heading);
      if (f.isTurning) this.talking = false;
      else if (talking !== this.talking) {
        this.talking = talking;
        f.play(talking ? 'talk' : 'idle', { fade: 0.4 });
        this.next = 6;
      } else if (!talking && (this.next -= dt) < 0) this.vary(near);
    }
    f.update(dt);
  }

  private vary(near: boolean): void {
    const f = this.figure;
    const now = f.playing.clip;
    this.next = 8 + Math.random() * 12;
    // somebody who looks at the player does not look round at the same time
    if (!near && now === 'idle' && Math.random() < 0.45) f.play('idle_look', { fade: 0.4, then: () => f.play('idle', { fade: 0.4 }) });
    else f.play(now === 'idle' ? 'idle_shift' : 'idle', { fade: 0.6 });
  }
}
