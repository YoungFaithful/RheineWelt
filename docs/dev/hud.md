# The display while playing

Everything inside `#hud`, except the radar (`src/ui/map/`) and the car radio (`src/audio/panel.ts`). The look is in
`src/ui/hud-style.ts`; start screen, pause and big map are in `src/ui/style.ts`.

**The look:** bare slanted type on a soft dark at the edges of the picture, slanted bars, no round boxes, no
hand-drawn elements. White is the state, orange (`#ff7a1a`) is "here / now", icy blue is nitro, pale gold is money.
One typeface, Barlow Semi Condensed 600 (OFL, `CREDITS.md`): upright for words; heavy and leaning for numbers and
headings. The font face is declared as weight 400 on purpose: that makes the browser thicken it at weight 800.

| Where | What | File |
|---|---|---|
| top left | race: name, place, rows with bars, note (`#arcade-info`) | `arcade.ts` |
| top right | money, stars (free-roam game: only while there are any), changes of the money | `wallet.ts` |
| right edge, above the radio | messages (`#toasts`) | `hud.ts` |
| bottom right | speed under a ladder of bars (`#dial`), car and nitro (`#wear`) | `dial.ts`, `wear.ts` |
| near bottom centre | key cap and words (`#hint`), keys of a race (`#arcade-keys`) | `prompts.ts` |
| bottom left | radar; above it what the police want (`#pursuit-panel`) | `pursuit.ts` |
| left, at half height | "Neue Nachricht", sender and key, seven seconds (`#phone-plate`, switch `career`), beside `#hud` | `phone/` |
| left, under the tracker's place | streak, points and record of the Klingelstreich, one line of news (`#streich`); what is shouted behind his back: `#streich-said`, bottom centre above the hint (switch `klingelstreich`), beside `#hud` | `src/game/street/streich/plate.ts` |
| top centre | name of the district and quarter one enters, green for a park or wood (`#district-plate`, switch `districtPlate`), beside `#hud`, not in it | `district/` |
| middle | countdown, lists (`#menu`), result of a race (`data-menu="race-result"`) | `arcade.ts`, `menu.ts` |

- A race in the open world sets `in-world` on `#hud`: head, rows and note then stand in one block.
- The ladder is the speed as a share of the vehicle's full scale. `vehicle.gauge` carries no revs and no gear.
- "E – einsteigen": the dash stays in the text (tests read it) but is not drawn (`.dash`).
- Per frame only `transform`, `opacity` and classes change, and only when the value does. Keep it that way.
- Nothing may overlap at 1280 × 720: `tests/play/hud.spec.ts`, `tests/play/dial.spec.ts`.
