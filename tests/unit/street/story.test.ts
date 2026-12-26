// The messages of the career: which one comes when, what is kept, and that every text fits a short message.
import { describe, expect, it } from 'vitest';
import { createEvents } from '../../../src/core/events';
import { setSwitch } from '../../../src/core/switches';
import { called, createCareer } from '../../../src/game/street/career';
import { districtOf, levelsOf } from '../../../src/game/street/career/rules';
import { CONTACTS, MESSAGES, PACE, Story, type Facts, type Message } from '../../../src/game/street/career/story';
import { priceOf } from '../../../src/game/street/catalogue';
import { RACES } from '../../../src/game/street/races/defs';
import { KINDS, kindOf } from '../../../src/vehicles/kinds';

const facts = (f: Partial<Facts> = {}): Facts => ({ level: 1, wins: [0, 0, 0, 0], lost: 0, minutes: 0, chased: 0, tuned: 0, euros: 0, owns: () => false, price: () => null, job: () => false, ready: false, champion: false, stevie: () => false, ...f });
const wide = RACES.filter((d) => !d.narrow).map((d) => `${called(d)} in ${districtOf(d)}`);
const LONGEST = wide.sort((a, b) => b.length - a.length)[0]!;
/** Behind a race he has not found yet; the first one lies where the game begins. */
const UNKNOWN = ' (da warst du noch nie)';

describe('the texts', () => {
  it('are 25 to 52, each with a sender, an own id and at most 160 signs when filled; Stevie\'s first is a double one', () => {
    // those of the calendar's events come on their day, beside the story
    const story = MESSAGES.filter((m) => !m.event);
    expect(story.length).toBeGreaterThanOrEqual(25);
    expect(story.length).toBeLessThanOrEqual(52);
    expect(new Set(MESSAGES.map((m) => m.id)).size).toBe(MESSAGES.length);
    for (const m of MESSAGES) {
      expect(CONTACTS[m.from], m.id).toBeTruthy();
      const text = m.text.replace('{rennen}', m.id === 'erstes' ? LONGEST : LONGEST + UNKNOWN).replace('{finale}', '') // the finale's real name: checked in the career below
        .replace('{wagen}', m.car ? kindOf(m.car).name : '{wagen}');
      expect(text, m.id).not.toContain('{');
      expect(text.length, `${m.id}: ${text}`).toBeLessThanOrEqual(m.id === 'stevie' ? 306 : 160);
    }
  });
  it('begin with an invitation, without any condition', () => {
    expect(MESSAGES[0]).toMatchObject({ from: 'pascalito', text: 'Bruder, langweilig zu Hause am 25.? Lust eine Runde zu drehen?' });
    expect(MESSAGES[0]!.when).toBeUndefined();
  });
  it('name only cars a dealer has and messages that exist before them', () => {
    const seen = new Set<string>();
    for (const m of MESSAGES) {
      for (const kind of [m.car, m.when?.affords, m.when?.owns, m.until?.owns]) if (kind) expect(KINDS.has(kind) && priceOf(kindOf(kind)) !== null, `${m.id}: ${kind}`).toBe(true);
      if (m.when?.after) expect(seen.has(m.when.after), m.id).toBe(true);
      seen.add(m.id);
    }
  });
});

describe('which one comes when', () => {
  const list: Message[] = [{ id: 'a', from: 'x', text: 'eins' }, { id: 'b', from: 'x', text: 'zwei {rennen}', when: { after: 'a' }, until: { wins: 1 } }, { id: 'c', from: 'x', text: 'drei', now: true, when: { level: 2 } }];
  const run = (s: Story, seconds: number, f: Facts, race: string | null = 'dort') => Array.from({ length: seconds }, () => s.step(1, () => f, () => race)?.id).filter(Boolean);

  it('the first after a moment, the next after a gap, each once', () => {
    const s = new Story(list);
    expect(run(s, PACE.first - 1, facts())).toEqual([]);
    expect(run(s, 1, facts())).toEqual(['a']);
    expect(run(s, PACE.gap - 1, facts())).toEqual([]);
    expect(run(s, 500, facts())).toEqual(['b']);
    expect(s.inbox().map((m) => m.text)).toEqual(['zwei dort', 'eins']);
  });
  it('lets one go whose moment has passed, and waits while there is no race to name', () => {
    const s = new Story(list);
    run(s, 60, facts());
    expect(run(s, 200, facts(), null)).toEqual([]);
    expect(run(s, 200, facts({ wins: [1, 0, 0, 0] }))).toEqual([]);
  });
  it('does not keep the news of a new level waiting', () => {
    const s = new Story(list);
    expect(run(s, PACE.first, facts())).toEqual(['a']);
    expect(run(s, PACE.now, facts({ level: 2 }))).toEqual(['c']);
  });
  it('keeps what came and what was read, and drops nonsense', () => {
    const s = new Story(list);
    run(s, 100, facts());
    s.read('a');
    const t = new Story(list);
    t.restore([...s.save(), { id: 'a' }, { id: 'weg' }, null, 3]);
    expect(t.inbox()).toEqual(s.inbox());
    expect(t.unread).toBe(1);
    t.restore('kaputt');
    expect(t.inbox()).toEqual([]);
  });
});

describe('a whole career', () => {
  it('leads from the first hello to the finale and the car he wanted, and brings every message but the switched-off ones', () => {
    setSwitch('career', true);
    const results: Record<string, { wins: number; best: null }> = {};
    const levels = levelsOf(RACES);
    const owned = ['estate'];
    const events = createEvents();
    const came: string[] = [];
    let [money, tuned] = [50_000, 0];
    const career = createCareer({
      events, races: RACES, results: () => results, owned: () => owned, tuned: () => tuned, money: () => money,
      job: (kind) => kind !== 'flucht', position: () => ({ x: 300, z: -900 }),
    })!;
    events.on('phone.message', () => came.push(career.phone.all()[0]!.id));
    const drive = (minutes: number) => {
      for (let i = 0; i < minutes * 60; i++) career.update(1, true);
    };
    const offered = () => career.races.filter((d) => career.offers(d) && !results[d.id]);
    const win = (id: string) => ((results[id] = { wins: 1, best: null }), career.ended(true), (money += 1_000_000));
    drive(6);
    expect(came.slice(0, 2)).toEqual(['hallo', 'erstes']);
    career.ended(false);
    for (let i = 0; i < 5; i++) drive(1);
    for (let level = 1; level <= 4; level++) {
      for (let i = 0; i < 3; i++) {
        expect(career.stand().level).toBe(level);
        win(offered().filter((d) => d.id !== career.debugState().finale && levels.get(d.id) === level).at(-1)!.id);
        drive(6);
      }
      if (level === 1) (events.emit('pursuit.changed', { stage: 2, searching: false }), events.emit('pursuit.changed', { stage: 0, searching: false }), career.ended(false), career.ended(false), career.ended(false));
      tuned += 2;
    }
    drive(5);
    expect(came).toContain('finale');
    win(career.debugState().finale as string);
    money = 20_000_000;
    drive(5);
    expect(came).toEqual(expect.arrayContaining(['gewonnen', 'ende', 'reicht']));
    owned.push('suv_turbo');
    drive(10);
    expect(came.slice(-2)).toEqual(['gekauft', 'mama-auto']);
    for (const m of career.phone.all()) expect(m.text.length, m.text).toBeLessThanOrEqual(m.id === 'stevie' ? 306 : 160);
    expect(MESSAGES.filter((m) => m.event && came.includes(m.id))).toEqual([]); // no event has begun
    expect(MESSAGES.filter((m) => !m.event).map((m) => m.id).filter((id) => !came.includes(id))).toEqual(['stevie-drin', 'stevie-sachte', 'stevie-sanft', 'stevie-feierabend', 'stevie-wieder', 'klingel-wette', 'klingel-gewonnen', 'flucht', 'camp-zelt', 'camp-mama']);
  });
  it('bets on the doorbells only where there are some, and pays respect once the bet is won', () => {
    const list = MESSAGES.filter((m) => m.id.startsWith('klingel'));
    const come = (streich?: Facts['streich']) => {
      const s = new Story(list);
      return Array.from({ length: 600 }, () => s.step(1, () => facts({ minutes: 20, ...(streich && { streich }) }), () => null)?.id).filter(Boolean);
    };
    expect(come()).toEqual([]);
    expect(come((what) => what === 'on')).toEqual(['klingel-wette']);
    expect(come(() => true)).toEqual(['klingel-wette', 'klingel-gewonnen']);
  });
  it('names a race his map shows, and says so when there is none', () => {
    setSwitch('career', true);
    const tip = (known: (x: number, z: number) => boolean) => {
      const career = createCareer({ events: createEvents(), races: RACES, results: () => ({}), owned: () => [], tuned: () => 0, money: () => 0, job: () => false, position: () => ({ x: 300, z: -900 }), known })!;
      for (let i = 0; i < 120; i++) career.update(1, true);
      return career.phone.all().find((m) => m.id === 'erstes')!.text;
    };
    expect(tip(() => true)).toContain('in Benrath. ');
    expect(tip((x, z) => RACES.some((d) => districtOf(d) === 'Hassels' && d.via[0]![0] === x && d.via[0]![1] === z))).toContain('in Hassels. '); // the nearer ones lie under the cover
    expect(tip(() => false)).toContain('in Benrath (da warst du noch nie). ');
  });
  it('is quiet in a race and while the police are behind him', () => {
    setSwitch('career', true);
    const events = createEvents();
    let n = 0;
    events.on('phone.message', () => n++);
    const career = createCareer({ events, races: RACES, results: () => ({}), owned: () => [], tuned: () => 0, money: () => 0, job: () => false, position: () => ({ x: 0, z: 0 }) })!;
    for (let i = 0; i < 100; i++) career.update(1, false);
    events.emit('pursuit.changed', { stage: 3, searching: false });
    for (let i = 0; i < 100; i++) career.update(1, true);
    expect(n).toBe(0);
    events.emit('pursuit.changed', { stage: 0, searching: false });
    for (let i = 0; i < 20; i++) career.update(1, true);
    expect(n).toBe(1);
  });
});
