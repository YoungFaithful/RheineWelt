// The whole police part without a browser: real streets, houses, places and physics; only the
// player is a stand-in that the test moves. The scenarios of docs/dev/pursuit.md.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildContent } from '../../src/core/content';
import { createEvents, type Events, type PursuitView } from '../../src/core/events';
import { setSwitch } from '../../src/core/switches';
import type { PlayerApi, RoadLine, RoadUse, TileData, WorldApi } from '../../src/core/types';
import { Session } from '../../src/game/blaulicht/session';
import { Wallet } from '../../src/game/wallet';
import { Dialogue } from '../../src/game/dialogue';
import { createBody } from '../../src/player/body';
import { Physics, RAPIER } from '../../src/player/physics';
import { RoadNetwork } from '../../src/world/roads';
import { readContent } from './content-helper';
import { loadWorld, rng, worldDir } from './helpers';

const world = loadWorld();
const mapTiles = world.manifest.tiles.map((t) => join(worldDir(), 'tiles', t.id, 'data.json')).filter(existsSync).map((f) => JSON.parse(readFileSync(f, 'utf8')) as TileData);
const net = new RoadNetwork(mapTiles.flatMap((t) => t.roads));
const content = buildContent(readContent());
let physics: Physics;
beforeAll(async () => {
  await RAPIER.init();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(world.manifest.bounds, 30, 50);
  physics.step();
});

function game(events: Events = createEvents(), more: { grip?: number; on?: Pick<RoadLine, 'class' | 'maxspeed'>; openGround?: (x: number, z: number) => boolean; weather?: () => { rain: number; visibility: number } } = {}) {
  const me = { x: 454, z: -760, heading: 0, speed: 0, mode: 'foot' as 'foot' | 'car', car: { x: 0, z: 0 } };
  const body = createBody(physics);
  const at = () => ({ x: me.x, y: world.standAt(me.x, me.z) ?? 0, z: me.z });
  const player = {
    get mode() { return me.mode; },
    getPosition: at, getHeading: () => me.heading, getSpeed: () => me.speed,
    vehicleGauge: () => (me.mode === 'car' ? { kmh: me.speed * 3.6, reversing: false, handbrake: false, scaleKmh: 200 } : null),
    vehicleInReach: () => false, enterVehicle: () => false,
    exitVehicle: () => ((me.mode = 'foot'), true),
    teleport: (x: number, z: number) => Object.assign(me, { x, z }, me.mode === 'car' && { car: { x, z } }),
    placeCar: (x: number, z: number) => void (me.car = { x, z }),
    setInputMode: () => {}, body, drawn: () => ({ figure: { visible: true } }),
  } as unknown as PlayerApi;
  const wallet = new Wallet();
  wallet.set('money', 10000);
  const dialogue = new Dialogue(events);
  const view: { now: PursuitView | null } = { now: null };
  const lamps: string[] = [];
  const toasts: string[] = [];
  events.on('pursuit.view', (e) => (view.now = e.view));
  events.on('pursuit.changed', (e) => lamps.push(`${e.stage}${e.searching ? ' blinkt' : ''}`));
  events.on('toast', (e) => toasts.push(e.text));
  // `on`: the real streets, but the one under the player is of this kind
  const nearestRoad = (x: number, z: number, o: { for: RoadUse; maxDistance?: number }) => {
    const r = net.nearestRoad(x, z, o);
    return r && more.on ? { ...r, class: more.on.class } : r;
  };
  const s = new Session({
    events, content, player, wallet, dialogue,
    world: { ...{ nearestRoad, roadAt: () => more.on ?? null, route: net.route.bind(net), roadSpots: net.roadSpots.bind(net) }, bounds: world.manifest.bounds, standAt: world.standAt, gripAt: () => more.grip ?? 1, mapTiles } as unknown as WorldApi,
    money: () => {}, commit: () => {}, closeAll: () => {}, people: () => [], random: rng(5), ...(more.openGround && { openGround: more.openGround }), ...(more.weather && { weather: more.weather }),
  });
  s.test.calm();
  const run = (seconds: number, until: () => boolean = () => false): number => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      if (until()) return t;
      s.update(1 / 30);
      physics.step();
    }
    return until() ? seconds : -1;
  };
  const talk = (): void => {
    for (let i = 0; i < 20 && dialogue.open; i++) dialogue.next();
  };
  const patrol = (metres: number): void => {
    const r = net.nearestRoad(me.x, me.z, { for: 'car' })!;
    s.test.patrol(r.x, r.z - metres, Math.PI);
  };
  const end = (): void => {
    s.suspend();
    physics.step();
  };
  return { s, me, player, wallet, dialogue, view, lamps, toasts, events, run, talk, patrol, end };
}

describe('Blaulicht in the real streets', () => {
  it('honking three times: a neighbour shouts, one lamp; sorry ends it', () => {
    const g = game();
    for (let i = 0; i < 3; i++) g.events.emit('player.horn', {});
    expect(g.s.rules.phase).toBe('zuruf');
    g.run(0.2);
    expect(g.lamps).toEqual(['1']);
    expect(g.toasts.length).toBeGreaterThan(0);
    g.s.action('E')!.run();
    g.run(0.2);
    expect([g.s.rules.phase, g.lamps[g.lamps.length - 1]]).toEqual(['ruhe', '0']);
    g.end();
  });

  it('in the middle of a park nobody hears it', () => {
    const g = game();
    Object.assign(g.me, { x: 150, z: -600 });
    expect(g.s.report('krach')).toBe(false);
    g.end();
  });

  it('caught in the car at stage 3: 10 €, Akte, car in the yard, home on foot, nobody left', () => {
    const g = game();
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
    g.patrol(40);
    expect(g.run(6, () => g.s.seen()), 'the patrol sees him').toBeGreaterThanOrEqual(0);
    expect(g.s.report('fahrzeugklau')).toBe(true);
    expect(g.s.rules.phase).toBe('jagd');
    expect(g.run(40, () => g.dialogue.open), 'boxed in').toBeGreaterThanOrEqual(0);
    g.talk();
    expect(g.wallet.get('money')).toBe(9000);
    expect(g.s.akte.join()).toContain('Führerschein');
    expect(g.s.towed).toBeGreaterThan(0);
    const [yard, home] = [content.place('abschlepp-stellplatz'), content.place('siedlung-haustuer')];
    expect([g.me.car.x, g.me.car.z]).toEqual([yard.x, yard.z]);
    expect([g.me.mode, g.me.x, g.me.z]).toEqual(['foot', home.x, home.z]);
    g.run(1);
    expect(g.s.units).toEqual([]);
    g.end();
  });

  it('caught on foot by the officer who gets out of the car', () => {
    const g = game();
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    Object.assign(g.me, { x: r.x + 3, z: r.z });
    g.patrol(40);
    g.run(6, () => g.s.seen());
    g.s.report('fahrzeugklau');
    let officer = false;
    expect(g.run(60, () => ((officer ||= g.s.units.some((u) => u.kind === 'foot')), g.dialogue.open))).toBeGreaterThanOrEqual(0);
    expect(officer).toBe(true);
    g.talk();
    expect(g.s.towed).toBeNull();
    g.end();
  });

  it('stage 2, runs off, hides in the yard behind the houses unseen: they search, give up, nothing follows', () => {
    const g = game();
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    Object.assign(g.me, { x: r.x + 3, z: r.z });
    g.patrol(30);
    g.run(6, () => g.s.seen());
    g.s.report('schmiererei');
    g.run(0.3);
    expect(g.s.rules.hud().stage).toBe(2);
    expect(g.view.now!.signs).toHaveLength(3);
    g.me.speed = 5.8;
    g.run(10, () => g.s.rules.phase === 'jagd' || ((g.me.z += 5.8 / 30), false));
    expect(g.s.rules.phase).toBe('jagd');
    const yard = content.place('versteck-gruenhof');
    Object.assign(g.me, { x: yard.x, z: yard.z, speed: 0 });
    expect(g.run(12, () => g.s.rules.phase === 'suche')).toBeGreaterThan(4);
    g.run(0.1);
    expect(g.lamps[g.lamps.length - 1]).toBe('3 blinkt');
    const a = g.s.action('E')!;
    expect(a.hint).toContain('verstecken');
    a.run();
    expect(g.s.hidden?.id).toBe('gruenhof');
    expect(g.run(300, () => g.s.rules.phase === 'nachlauf')).toBeGreaterThan(5);
    expect(g.run(40, () => g.s.rules.phase === 'ruhe')).toBeGreaterThan(25);
    expect(g.s.akte).toEqual([]);
    expect(g.wallet.get('money')).toBe(10000);
    g.s.test.calm(); // the helper had them patrol for ten minutes
    expect(g.run(400, () => g.s.units.length === 0), 'and drive home').toBeGreaterThanOrEqual(0);
    g.end();
  });

  it('driving on the lawn brings a star, but not on ground that is there for it', () => {
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    const drive = (openGround?: (x: number, z: number) => boolean) => {
      const g = game(createEvents(), { grip: 0.4, ...(openGround && { openGround }) });
      Object.assign(g.me, { mode: 'car', x: r.x, z: r.z, speed: 10 });
      g.s.test.patrol(r.x, r.z - 15, Math.PI); // somebody who sees it
      g.run(3);
      const aerger = g.wallet.get('aerger');
      g.end();
      return aerger;
    };
    expect(drive()).toBeGreaterThan(0);
    expect(drive((x) => Math.abs(x - r.x) > 5), 'elsewhere it still counts').toBeGreaterThan(0);
    expect(drive((x) => Math.abs(x - r.x) < 5)).toBe(0);
  });

  describe('the noise of a car', () => {
    /** Beside a road with houses: whatever is loud there is heard. */
    const driving = (crash: boolean) => {
      setSwitch('crash', crash);
      const events = createEvents();
      const g = game(events);
      setSwitch('crash', false);
      const r = net.nearestRoad(454, -760, { for: 'car' })!;
      Object.assign(g.me, { mode: 'car', x: r.x, z: r.z, speed: 24 });
      g.run(0.2);
      const hit = (what: string): void => events.emit('vehicle.crash', { vehicle: 'auto-1', driven: false, band: 'heavy', street: false, strength: 11, what, zone: 'front', x: r.x, z: r.z });
      return { g, hit };
    };
    it('the landing of a jump brings nobody, however much speed it takes', () => {
      const { g, hit } = driving(true);
      hit('ground');
      g.me.speed = 14;
      g.run(1);
      expect(g.s.rules.phase).toBe('ruhe');
      expect(g.wallet.get('aerger')).toBe(0);
      g.end();
    });
    it('a wall is heard', () => {
      const { g, hit } = driving(true);
      hit('house');
      g.run(0.1);
      expect(g.s.rules.phase).toBe('zuruf');
      g.end();
    });
    it('without the crash system the sudden loss of speed tells', () => {
      const { g } = driving(false);
      g.me.speed = 14;
      g.run(0.1);
      expect(g.s.rules.phase).toBe('zuruf');
      g.end();
    });
  });

  it('run into somebody with nobody else about: three stars in the same moment, once for one blow', () => {
    const events = createEvents();
    const g = game(events);
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    Object.assign(g.me, { mode: 'car', x: r.x, z: r.z, speed: 12 });
    events.emit('deed.done', { deed: 'mensch', x: r.x, z: r.z });
    expect([g.s.rules.phase, g.s.rules.stage]).toEqual(['jagd', 3]);
    events.emit('deed.done', { deed: 'mensch', x: r.x, z: r.z });
    g.s.report('blech');
    expect(g.s.rules.stage).toBe(3);
    expect(g.toasts.filter((t) => t.includes('Augen im Kopf'))).toHaveLength(1);
    g.run(5);
    expect(g.s.rules.stage, 'and they do not go again by themselves').toBeGreaterThanOrEqual(3);
  });

  it('one star, the car dark or lit in the yard behind the houses: the patrol comes, looks round the place, never at him, and the star goes', () => {
    const g = game();
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
    g.s.report('blech');
    expect(g.s.rules.phase).toBe('zuruf');
    const yard = content.place('versteck-gruenhof');
    expect(g.run(25, () => g.s.rules.phase === 'unterwegs')).toBeGreaterThan(0);
    expect(g.toasts.filter((t) => t.includes('Hinterhof'))).toHaveLength(1);
    const place = { x: g.s.rules.search!.x, z: g.s.rules.search!.z };
    Object.assign(g.me, { x: yard.x, z: yard.z });
    let [near, moved, at] = [Infinity, 0, Infinity];
    const t = g.run(200, () => {
      const area = g.s.rules.search;
      if (area) moved = Math.max(moved, Math.hypot(area.x - place.x, area.z - place.z));
      for (const u of g.s.units) if (u.kind === 'car') [near, at] = [Math.min(near, Math.hypot(u.x - yard.x, u.z - yard.z)), Math.min(at, Math.hypot(u.x - place.x, u.z - place.z))];
      return g.s.rules.phase === 'ruhe';
    });
    expect(t, 'seconds until the star is gone').toBeGreaterThan(90);
    expect(t).toBeLessThan(125);
    expect(moved, 'the search does not follow him').toBe(0);
    expect(at, 'they do come').toBeLessThan(65);
    expect(near, 'but not to him').toBeGreaterThan(8);
    expect([g.lamps[g.lamps.length - 1], g.s.rules.note.empty, g.wallet.get('money')]).toEqual(['0', true, 10000]);
    g.end();
  });

  it('on the note a patrol stops for him; with another colour it drives past', () => {
    const g = game();
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
    g.s.rules.note.see(g.s.look(), 30);
    g.patrol(30);
    expect(g.run(6, () => g.s.rules.phase === 'gucken')).toBeGreaterThanOrEqual(0);
    g.end();
    g.s.repainted('Feuerrot', g.s.vehicle.plate);
    expect(g.s.rules.note.empty, 'they still look for the blue one').toBe(false);
    g.patrol(30);
    expect(g.run(6, () => g.s.seen()), 'seen').toBeGreaterThanOrEqual(0);
    g.run(3);
    expect(g.s.rules.phase, 'but not known').toBe('ruhe');
    g.end();
  });

  it('stage 4 brings a second car, stage 5 the helicopter; never more than allowed', () => {
    const g = game();
    Object.assign(g.me, { mode: 'car', speed: 8 });
    g.s.test.begin(4);
    expect(g.run(120, () => g.s.units.filter((u) => u.kind === 'car').length === 2)).toBeGreaterThanOrEqual(0);
    g.s.test.begin(5);
    expect(g.run(60, () => g.s.units.some((u) => u.light?.on))).toBeGreaterThan(9);
    expect(g.s.units.filter((u) => u.kind !== 'foot').length).toBeLessThanOrEqual(5);
    g.end();
  });

  it('the first car needs the real way from the station', () => {
    const g = game();
    g.s.test.begin(3);
    const t = g.run(90, () => g.s.units.length > 0);
    expect(t, 'about 300 m by road at 50 km/h').toBeGreaterThan(20);
    expect(t).toBeLessThan(45);
    expect(Math.hypot(g.s.units[0]!.x - g.me.x, g.s.units[0]!.z - g.me.z)).toBeGreaterThan(195);
    g.end();
  });

  it('an arranged chase: escaped once, no costs; caught tells only the caller; ends when asked', () => {
    const g = game();
    const results: string[] = [];
    const o = { stage: 3 as const, from: 'sperre-unterfuehrung', onEnd: (r: string) => results.push(r) };
    const yard = content.place('versteck-gruenhof');
    Object.assign(g.me, { x: yard.x, z: yard.z });
    expect(g.s.chase(o)).toBe(true);
    expect(g.s.chase(o), 'one at a time').toBe(false);
    g.s.action('E')?.run(); // hides at once
    expect(g.run(400, () => results.length > 0)).toBeGreaterThan(0);
    expect(results).toEqual(['escaped']);
    expect(g.s.state().stage).toBe(0);

    if (g.s.hidden) g.s.action('E')!.run();
    const r = net.nearestRoad(740, -868, { for: 'car' })!;
    Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
    g.s.chase(o);
    expect(g.run(120, () => results.length > 1)).toBeGreaterThan(0);
    expect(results).toEqual(['escaped', 'caught']);
    expect([g.wallet.get('money'), g.s.akte.length, g.s.towed, g.dialogue.open]).toEqual([10000, 0, null, false]);

    g.s.chase(o);
    g.s.endChase();
    g.run(1);
    expect(results).toHaveLength(2);
    expect(g.s.rules.phase).toBe('ruhe');
    g.end();
  });

  it('a job excuses a deed or raises the fine, and only while it runs', () => {
    const g = game();
    const r = net.nearestRoad(454, -760, { for: 'car' })!;
    Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
    g.patrol(40);
    expect(g.run(6, () => g.s.seen())).toBeGreaterThanOrEqual(0);
    g.s.setJob({ excused: (deed) => deed === 'auffaellig' });
    expect(g.s.report('auffaellig')).toBe(false);
    expect(g.s.rules.phase).toBe('ruhe');
    g.s.setJob({ burden: () => ({ fine: 3, keen: 1.5 }) });
    expect(g.s.report('fahrzeugklau')).toBe(true);
    expect(g.run(40, () => g.dialogue.open), 'boxed in').toBeGreaterThanOrEqual(0);
    g.s.setJob(null); // the job ends with the talk; what was written down stays
    g.talk();
    expect(g.wallet.get('money'), 'three times 10 €, above the usual fifth').toBe(7000);
    g.end();
  });

  it('fog hides him at 45 m, not at 20 m, and the radar shows how far they see', () => {
    const air = { rain: 0, visibility: 13600 };
    const g = game(undefined, { weather: () => air });
    /** Always so far in front of the patrol: do they see him within 2 s? */
    const seenAt = (metres: number): boolean => {
      g.s.crew.clear();
      const [x, z, along] = [410, -891.7, 4.6813]; // a straight street: the patrol comes from 65 m down it
      g.s.test.patrol(x - Math.sin(along) * 65, z - Math.cos(along) * 65, along - Math.PI);
      g.run(0.05); // what the patrol before it saw is forgotten
      const ahead = (): boolean => {
        const u = g.s.units[0];
        if (u) Object.assign(g.me, { x: u.x - Math.sin(u.heading) * metres, z: u.z - Math.cos(u.heading) * metres });
        return g.s.seen();
      };
      return g.run(2, ahead) >= 0;
    };
    const reach = (): number | undefined => (g.run(0.2), g.view.now?.units[0]?.reach);
    expect([seenAt(45), reach()]).toEqual([true, 60]);
    air.visibility = 120;
    expect([seenAt(45), reach()]).toEqual([false, 25]);
    expect(seenAt(20)).toBe(true);
    Object.assign(air, { visibility: 520, rain: 0.85 });
    expect([seenAt(45), reach()]).toEqual([false, 25]);
    g.end();
  });

  describe('speed limits by kind of road', () => {
    /** In sight of a patrol at this speed; with `told` the free-roam part reports its fixed speed as well. */
    const drive = (on: Pick<RoadLine, 'class' | 'maxspeed'>, kmh: number, told = false) => {
      const g = game(createEvents(), { on });
      const r = net.nearestRoad(454, -760, { for: 'car' })!;
      Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
      g.patrol(40);
      expect(g.run(6, () => g.s.seen()), 'the patrol sees him').toBeGreaterThanOrEqual(0);
      g.me.speed = kmh / 3.6;
      if (told) g.events.emit('deed.done', { deed: 'auffaellig', x: r.x, z: r.z });
      else g.run(0.2);
      const { phase } = g.s.rules;
      g.end();
      return phase;
    };
    /** What he reads while they look at him, and whether this speed is all right. */
    const sign = (on: Pick<RoadLine, 'class' | 'maxspeed'>, kmh: number) => {
      const g = game(createEvents(), { on });
      const r = net.nearestRoad(454, -760, { for: 'car' })!;
      Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
      g.patrol(40);
      g.run(6, () => g.s.seen());
      g.s.report('schmiererei');
      g.me.speed = kmh / 3.6;
      g.run(0.2);
      const { signs } = g.view.now!;
      g.end();
      return [signs.length, signs[0]!.text, signs[0]!.ok];
    };

    it.each([
      ['residential', undefined, 30], ['living_street', undefined, 30], ['service', undefined, 30], ['secondary', undefined, 50],
      ['secondary', 70, 50], ['residential', 50, 30], // in town the mapped limit is not asked
      ['trunk', undefined, 100], ['trunk_link', undefined, 100], ['trunk', 80, 80], ['trunk_link', 40, 40],
      ['motorway', 120, 120], ['motorway_link', 60, 60],
    ])('%s, mapped %s: %i, and 5 more are let pass', (cls, maxspeed, limit) => {
      const on = { class: cls, maxspeed };
      expect(sign(on, limit + 4)).toEqual([3, `höchstens ${limit} fahren`, true]);
      expect(sign(on, limit + 7)).toEqual([3, `höchstens ${limit} fahren`, false]);
      expect([drive(on, limit + 23), drive(on, limit + 28)]).toEqual(['ruhe', 'gucken']);
    });

    it.each(['motorway', 'motorway_link'])('%s without a mapped limit: no speed is too fast', (cls) => {
      expect(sign({ class: cls }, 180)).toEqual([3, 'hier gilt kein Tempolimit', true]);
      expect([drive({ class: cls }, 180), drive({ class: cls }, 180, true)]).toEqual(['ruhe', 'ruhe']);
    });

    it('the fixed speed of the free-roam part counts in town only', () => {
      expect(drive({ class: 'secondary' }, 100, true)).toBe('gucken');
      expect(drive({ class: 'motorway', maxspeed: 120 }, 110, true)).toBe('ruhe');
      expect(drive({ class: 'trunk' }, 100, true)).toBe('ruhe');
    });

    it('driving away from them within the limit is no flight', () => {
      const flee = (on: Pick<RoadLine, 'class' | 'maxspeed'>, kmh: number) => {
        const g = game(createEvents(), { on });
        const r = net.nearestRoad(454, -760, { for: 'car' })!;
        Object.assign(g.me, { mode: 'car', x: r.x, z: r.z });
        g.patrol(20);
        g.run(6, () => g.s.seen());
        g.s.report('schmiererei');
        g.me.speed = kmh / 3.6;
        g.run(2.2, () => ((g.me.z += kmh / 3.6 / 30), g.s.rules.phase === 'jagd'));
        const { phase } = g.s.rules;
        g.end();
        return phase;
      };
      expect(flee({ class: 'secondary' }, 70)).toBe('jagd');
      expect(flee({ class: 'motorway', maxspeed: 120 }, 70)).toBe('gucken');
      expect(flee({ class: 'motorway' }, 70)).toBe('gucken');
    });
  });

  it('is saved and comes back; rubbish in the save does no harm', () => {
    const g = game();
    g.s.akte.push('Probe');
    g.s.repainted('Petrol', 'D-QX 1234');
    const h = game();
    h.s.restore(JSON.parse(JSON.stringify(g.s.save())));
    expect(h.s.save()).toEqual(g.s.save());
    for (const bad of [null, 7, { akte: 3, towed: 'x', note: 1 }]) expect(() => game().s.restore(bad)).not.toThrow();
    g.end();
  });

  describe('for a race that he starts again', () => {
    const held = (impound: { id: string; own: boolean } | null, towed: number | null) => {
      const g = game();
      g.s.restore({ ...(g.s.save() as object), impound, towed });
      return g;
    };
    it('freeVehicle gives back his own from the pound and the yard, for nothing, and only once', () => {
      for (const g of [held({ id: 'mine', own: true }, null), held(null, 300)]) {
        expect(g.s.freeVehicle()).toBe(true);
        expect([g.s.impound, g.s.towed, g.s.pound(), g.wallet.get('money')]).toEqual([null, null, null, 10000]);
        expect(g.s.freeVehicle()).toBe(false);
        g.end();
      }
      // a stolen one goes to its owner
      const g = held({ id: 'theirs', own: false }, null);
      expect(g.s.freeVehicle()).toBe(false);
      expect(g.s.impound).not.toBeNull();
      g.end();
    });
    it('arresting lasts from the hands on the roof until he stands outside, also between the talks', () => {
      setSwitch('arrest', true);
      try {
        const g = game();
        Object.assign(g.me, { mode: 'car' });
        Object.assign(g.player, { stage: () => {}, setCamera: () => {}, vehicleNow: () => ({ id: 'mine' }) });
        expect(g.s.arresting()).toBe(false);
        g.s.test.caught(3);
        expect(g.run(2, () => g.s.arresting())).toBeGreaterThanOrEqual(0);
        expect(g.s.freeVehicle()).toBe(false);
        expect(g.run(30, () => g.dialogue.open)).toBeGreaterThanOrEqual(0);
        expect(g.s.arresting()).toBe(true);
        g.talk();
        g.run(0.1);
        expect([g.dialogue.open, g.s.arresting()]).toEqual([false, true]);
        expect(g.run(30, () => !g.s.arresting())).toBeGreaterThanOrEqual(0);
        expect(g.s.impound).toEqual({ id: 'mine', own: true });
        const money = g.wallet.get('money');
        expect([g.s.freeVehicle(), g.s.impound, g.wallet.get('money')]).toEqual([true, null, money]);
        g.end();
      } finally {
        setSwitch('arrest', false);
      }
    });
  });
});
