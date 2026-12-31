// No text may assume that the player is a man (or a woman): nouns and forms of address with a gender are listed here, and whoever
// writes a new text with one either words it anew, uses {woman|man|everybody} (src/avatar/words.ts), or, when it speaks of
// somebody else, adds the words to OTHERS.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const REGION = 'regions/de-0211-duesseldorf/content';
/** Words for one person that have a gender. Compounds count for those with a \w* before them. */
const GENDERED =
  /(?<![\wäöüß])(\w*[fF]ahrer|\w*[sS]ieger|Gewinner|Verlierer|\w*[sS]pieler|Held|Kerl|Bursche|Kumpel|Freund|Freundchen|\w+sfreund|Bruder|Schwester|Alter|Digga|Typ|Raser|\w*[mM]eister|Champion|\w*[kK]önig|\w*[kK]önigin|Prinz|Chef|Neuling|Anfänger|Kurier|\w*[sS]anitäter|Kunde|Partner|Kollege|Passagier|Fahrgast|Räuber|Dieb|Täter|Junge|Junger|Jung|Mädchen|Mädche|Mädel|Profi|Pilot|Kapitän|Entdecker|Lümmel|Lausbub|Bengel|Flegel|Rotzlöffel|Mann|Herr|Sohn|Erster|Zweiter|Dritter|Vierter|Fünfter|Letzter|Bester|Schnellster|Haltet den|[Dd]u bist (der|die))(?![\wäöüß-])/;
/** They speak of somebody else, or are names. */
const OTHERS = [
  'Alter Hof', 'Wachtmeister', 'Junge, die Bremse', 'Alter Streifenwagen', 'nichts für Anfänger', 'Der Kollege steckt', 'Fahrer is krank', 'Der Fahrer ist krank', 'Sofa hat',
  'Zweiter Anstrich', 'Der Meister wartet', 'dem Chef jedenfalls', 'Bester Gegner', 'Bester Stein', 'Bester Lohn', 'Neun Mann', 'über dem Fahrer', 'der Mann mit der Winde', 'Der Mann neben dir', 'Mein Sohn',
  'Herr Müller', 'ist König.', 'ist Schützenkönig', 'sagt meine Schwester', 'Zweiter Weihnachtstag', 'Erster Weihnachtstag', 'zieht nach',
];
/** Data and names from the map, and the boards about history: nobody is spoken to. */
const DATA = /\/(history|jobs|races|traffic|underground|main-station|riverside|street-fronts|boulevard|landmarks|streets)\/|districts\.json$|cycle\.json$/;

const files = (dir: string, end: string): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith(end)).map((f) => join(dir, f));
const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
const inCode = (text: string): string[] =>
  text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).flatMap((l) => [...l.replace(/\s\/\/ .*$/, '').matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`([^`]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? ''));

/** What is left of a text to be explained: without its forms and without what speaks of others. */
function unhandled(text: string): string | null {
  let rest = text.replace(/\{[^{}|]*\|[^{}|]*\|[^{}|]*\}/g, '');
  for (const o of OTHERS) rest = rest.replaceAll(o, '');
  return GENDERED.exec(rest)?.[0] ?? null;
}

it('knows a text that assumes a gender', () => {
  expect(unhandled('Du bist Sieger!')).toBe('Sieger');
  expect(unhandled('Umdrehen, Jung.')).toBe('Jung');
  expect(unhandled('Umdrehen, {Mädche|Jung|Kind}.')).toBeNull();
  expect(unhandled('Du hast gewonnen.')).toBeNull();
});

it('no text of the region assumes a gender for the player', () => {
  const found = files(REGION, '.json').filter((f) => !DATA.test(f)).flatMap((f) => strings(JSON.parse(readFileSync(f, 'utf8'))).flatMap((s) => (unhandled(s) ? [`${f}: „${unhandled(s)}“ in: ${s}`] : [])));
  expect(found).toEqual([]);
});

it('no text in the code of game and interface does', () => {
  const found = ['src/game', 'src/ui', 'src/water', 'src/vehicles', 'src/cyclists', 'src/cheats', 'content'].flatMap((dir) =>
    [...files(dir, '.ts').flatMap((f) => inCode(readFileSync(f, 'utf8')).map((s) => [f, s] as const)), ...files(dir, '.json').flatMap((f) => strings(JSON.parse(readFileSync(f, 'utf8'))).map((s) => [f, s] as const))]);
  expect(found.flatMap(([f, s]) => (unhandled(s) ? [`${f}: „${unhandled(s)}“ in: ${s}`] : []))).toEqual([]);
});
