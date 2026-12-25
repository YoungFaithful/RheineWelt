// Somebody at his door: a figure of the people pack that comes out, looks about, scolds, runs a few steps and goes in again.
import type * as THREE from 'three';
import { isOn } from '../../../core/switches';
import type { Models, PersonModel } from '../../../core/models';
import type { PlayerApi, Vec3, WorldApi } from '../../../core/types';
import { asPersonModel } from '../../../people/person-model';
import type { Opening } from './homes';
import { STREICH, type Random } from './rules';

const WHO = ['man_senior', 'woman_senior', 'man_vest', 'woman_cardigan', 'man_argyle', 'woman_dress', 'man_sweater', 'woman_headscarf', 'man_red', 'woman_pink', 'woman_skirt'];
/** Before the wall, metres. */
const STANDS = 0.35;

export interface ResidentContext {
  scene: THREE.Scene;
  models: Models;
  world: WorldApi;
  player: PlayerApi;
}

export class Resident {
  private model: PersonModel;
  private home: Vec3;
  private ran = 0;
  private stuck = 0;
  private strolled = 0;

  /** Made when the bell rings: the figure's files have until the door opens to arrive. `random`: always the same for a house. */
  constructor(
    private c: ResidentContext,
    private door: Opening,
    random: Random,
  ) {
    const id = WHO[Math.floor(random() * WHO.length)]!;
    const figure = isOn('figures') ? c.models.figures.make(id, { variant: Math.floor(random() * 3) }) : null;
    this.model = figure ? asPersonModel(figure) : c.models.person(id, '#8a6f58');
    this.home = { x: door.x + Math.sin(door.yaw) * STANDS, y: door.y, z: door.z + Math.cos(door.yaw) * STANDS };
    this.root.visible = false;
    c.scene.add(this.root);
  }

  private get root(): THREE.Group {
    return this.model.root;
  }
  get at(): Vec3 {
    return this.root.position;
  }
  get head(): Vec3 {
    return { x: this.at.x, y: this.at.y + 1.95, z: this.at.z };
  }

  comeOut(): void {
    this.root.position.set(this.home.x, this.home.y, this.home.z);
    this.root.rotation.y = this.door.yaw + Math.PI;
    this.root.visible = true;
    this.gesture('idle_look');
  }

  private gesture(clip: string, rate = 1): void {
    if (this.model.figure?.has(clip)) this.model.figure.play(clip, { rate });
    else this.model.setMotion('idle', 0);
  }

  /** Turns body and head to `off` radians beside straight out. */
  look(off: number, dt: number): void {
    this.turn(this.door.yaw + Math.PI + off, dt, 5);
  }

  private turn(to: number, dt: number, speed: number): void {
    const by = Math.atan2(Math.sin(to - this.root.rotation.y), Math.cos(to - this.root.rotation.y));
    this.root.rotation.y += Math.max(-speed * dt, Math.min(speed * dt, by));
  }

  scold(): void {
    this.gesture('talk', 1.5);
  }
  face(p: Vec3, dt: number): void {
    this.turn(Math.atan2(-(p.x - this.at.x), -(p.z - this.at.z)), dt, 6);
    this.model.figure?.lookAt({ x: p.x, y: p.y + 1.5, z: p.z });
  }

  private floor(x: number, z: number): number {
    return this.c.player.body.floorAt(x, z, this.at.y + 0.5) ?? (this.c.world.standAt(x, z) ?? this.at.y) + this.c.world.roadLiftAt(x, z);
  }

  /** A step towards a point, round what stands in the way. False when no way is open. */
  private go(to: { x: number; z: number }, speed: number, dt: number): boolean {
    const straight = Math.atan2(to.x - this.at.x, to.z - this.at.z);
    const from = { x: this.at.x, y: this.at.y + 0.8, z: this.at.z };
    for (const by of [0, 0.5, -0.5, 1.1, -1.1]) {
      const [dx, dz] = [Math.sin(straight + by), Math.cos(straight + by)];
      const y = this.floor(from.x + dx * 0.9, from.z + dz * 0.9);
      if (Math.abs(y - this.at.y) > 1.1 || !this.c.player.body.walks(from, { x: from.x + dx * 0.9, y: y + 0.8, z: from.z + dz * 0.9 })) continue;
      const [x, z] = [this.at.x + dx * speed * dt, this.at.z + dz * speed * dt];
      this.root.position.set(x, this.at.y + (this.floor(x, z) - this.at.y) * Math.min(1, dt * 12), z);
      this.turn(straight + by + Math.PI, dt, 9);
      this.model.setMotion(speed > 2.5 ? 'run' : 'walk', speed);
      return true;
    }
    this.model.setMotion('idle', 0);
    return false;
  }

  /** After him; `t`: seconds he has been running. */
  chase(p: Vec3, t: number, dt: number): 'runs' | 'grabbed' | 'puffed' {
    const { speed, seconds, metres, grab } = STREICH.chase;
    if (Math.hypot(p.x - this.at.x, p.z - this.at.z) < grab && Math.abs(p.y - this.at.y) < 1.5) return this.stop('grabbed');
    if (t > seconds || this.ran > metres) return this.stop('puffed');
    this.stuck = this.go(p, speed, dt) ? 0 : this.stuck + dt;
    this.ran += speed * dt;
    return this.stuck > 0.6 ? this.stop('puffed') : 'runs';
  }
  private stop<T>(how: T): T {
    this.model.setMotion('idle', 0);
    return how;
  }

  /** Back to his door. True when he is there, or has taken too long. */
  stroll(dt: number): boolean {
    this.model.figure?.lookAt(null);
    this.strolled += dt;
    if (Math.hypot(this.home.x - this.at.x, this.home.z - this.at.z) < 0.4 || this.strolled > 30) return true;
    this.go(this.home, 1.5, dt);
    return false;
  }

  update(dt: number): void {
    this.model.update(dt);
  }

  dispose(): void {
    this.c.scene.remove(this.root);
    if (this.model.figure) this.c.models.figures.remove(this.model.figure);
  }
}
