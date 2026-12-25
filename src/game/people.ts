// People standing at their places.
import type * as THREE from 'three';
import { headingTo, nearest } from '../core/coords';
import type { Content } from '../core/content';
import type { Models, PersonModel } from '../core/models';
import type { GroundAt, PersonDef, Vec3 } from '../core/types';
import { Manner } from '../people/manner';

const TALK_REACH = 3;

export interface Person {
  def: PersonDef;
  pos: Vec3;
  heading: number;
  model: PersonModel;
  /** How a figure of the people pack stands about; without one it only stands. */
  manner: Manner | null;
}

const placeOf = (p: Person): Vec3 => p.pos;

export class People {
  readonly list: Person[] = [];
  readonly places: Vec3[] = [];

  constructor(
    scene: THREE.Scene,
    content: Content,
    groundAt: GroundAt,
    models: Models,
  ) {
    for (const def of content.people.values()) {
      const place = content.place(def.place);
      const pos = { x: place.x, y: groundAt(place.x, place.z) ?? 0, z: place.z };
      // by file when public/models/manifest.json has one for this person, else the placeholder
      const model = models.person(def.model ?? def.id, def.color ?? '#8a6fb0');
      model.root.position.set(pos.x, pos.y, pos.z);
      model.root.rotation.y = place.heading;
      scene.add(model.root);
      this.places.push(pos);
      this.list.push({ def, pos, heading: place.heading, model, manner: model.figure ? new Manner(model.figure, place.heading) : null });
    }
  }

  /** Nearest person close enough to talk to. */
  inReach(at: Vec3): Person | null {
    return nearest(this.list, placeOf, at, TALK_REACH);
  }

  /** `talkingTo` turns towards the player, everybody else back to their own heading. */
  update(dt: number, player: Vec3, talkingTo: Person | null): void {
    for (const p of this.list) {
      if (p.manner) p.manner.update(dt, player, p === talkingTo);
      else {
        p.model.update(dt);
        const want = p === talkingTo ? headingTo(p.pos, player) : p.heading;
        const d = want - p.model.root.rotation.y;
        p.model.root.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 6);
      }
    }
  }
}
