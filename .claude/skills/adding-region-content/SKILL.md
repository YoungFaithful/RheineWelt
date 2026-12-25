---
name: adding-region-content
description: Use when adding, moving or changing a race, job place, bus or tram stop, shop, person, pick-up, phone message or career prize, or when asked for a mission or quest
---

# Adding region content

The steps, fields and examples are in `docs/region-content.md`. Read its "Rules for everything" and "Positions", then only the section your wish falls under. This page holds what goes wrong between those steps.

Paths below without another start are in `regions/<id>/content/`.

## 1. Find the right kind

| Wish | Section | Truth lies in |
|---|---|---|
| person, shop, place, pick-up | Places · People and shops · Pick-ups | the JSON file, by hand |
| race | Races | `regions/<id>/tools/races/places.json`; `races/candidates.json` and `carriageway.json` are **written by** `tools/races/make.mjs` |
| kitchen, taxi rank, taxi goal, hospital | Job data | tables in `tools/jobs/places.py`; `jobs/places.json` is **written by** it |
| bus or tram stop, end of a line | Bus and tram lines | up to three generated files with different `s` |
| message, contact | Phone and career | `phone.json`, by hand |
| prize, races per level, pay | Phone and career | `content/career.json` of the repository: holds for every region |
| dealer, tuner, garage | none: code | `src/game/street/catalogue.ts` |

**"A mission"** has no format of its own; the old scripted ones are gone. Say which of these you make of it:
- from A to B, against rivals or the clock → a race
- a new place for work that exists → job data
- somebody writes to the player when he has got somewhere → a phone message with a `when`
- a new kind of work, with its own rules → code beside `src/game/street/jobs/kind.ts`, which is a feature and not content

## 2. Before the first edit

- **Race, prize or level:** keep the economy as it is now, or there is nothing to compare with later:
  `node tools/career/economy.mjs <work> <world> > <work>/economy-before.txt`
- **Is the place in the world you have?** `node tools/paths.mjs` shows `GAME_WORLD`, by default only the four centre tiles.

If the tool or the world for a generated file is missing on this machine:
- race → write the entry in `tours`, stop there, and report "course not searched". Of eleven races laid out by hand, six had to go again: kerbs, steps and parked cars on the line.
- job place or stop → a hand edit is allowed. Put it into the tool's table too where there is one, and name it in the report, because the next run of the tool deletes it.

## 3. After the edit

| Changed | Must follow |
|---|---|
| place, person, shop, pick-up | `pnpm check:places`, then `tests/unit/content.test.ts`; shop or price also `tests/unit/economy.test.ts` |
| race | `economy.mjs` again and compare; `python3 tools/races/report.py <work>/report.json`; `pnpm typecheck`; the four test files in "Races", step 9 |
| job place | `tests/unit/street/jobs.test.ts` |
| stop or line | the four test files in "Bus and tram lines", step 6 |
| phone message | `tests/unit/street/story.test.ts`, `tests/unit/street/career.test.ts` |
| `content/career.json` | `economy.mjs` again and compare; `tests/unit/street/career.test.ts` |

Run tests as `pnpm exec vitest run <paths> --maxWorkers=1`.

Reading the results:
- `outside the baked area … skipped` from the places check means **not checked**, although the command succeeds. Run it on a world that has the place, or report it as not checked.
- The places check knows houses, not roads, yards or walls. Marks have ended up in a back yard and in the middle of a road with every check green. Somebody has to look at the spot.
- Some tests pin counts: messages (25 to 50), special kitchens, bottle spots. If your content rightly changes the count, change the test in the same commit and say so.
- A race that is not offered in the game is usually above the player's level. Look with `?off=career`.

A new test finds content by `id`, never by its position in a list, and asserts what the player gets: money paid, round counted. A job test once passed though nobody had been paid.

## 4. Report

Fill every line; "none" and "not checked, because …" are answers.

```markdown
**Added / changed:** <ids, file, position (x, z)>
**Player reads:** <the German texts and the names, word for word>
**Names:** <which are invented; who is in a bad role>
**Generated files edited by hand:** <file, entry, whether the tool's table has it too>
**Places check:** <ok / warnings / skipped = not checked, and on which world>
**Economy:** <before → after per level, or "not touched">
**Tests:** <files, result>
**Seen in the game:** <from where, what happened on E>
**Not checked:** <…>
```
