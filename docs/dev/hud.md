# The display while playing

Everything inside `#hud`, except the radar (`src/ui/map/`) and the car radio (`src/audio/panel.ts`). The look is in
`src/ui/hud-style.ts`; the big map is in `src/ui/style.ts`, start screen and pause in `src/ui/screens-style.ts`.

**The look:** `src/ui/look.ts` has the colours, the typeface and the shapes of every screen; take the names from there,
write no colour of your own. Its two rules:

- **One accent.** `ACCENT` (orange) is only the thing that is chosen or happens now: the row with the highlight, the
  player's line in a result, the middle of a bar that goes both ways. Text on it is `INK`. Marks that merely decorate are `LAND`.
- **Dark over the picture, light over the menus.** Whatever lies over the running picture stands on dark ground: a plate
  (`PLATE`, one line: `PILL_PLATE`) that small text survives on over snow and white walls; a list or a talk is an opaque
  dark card, because a light one glares at night. Light cards (`SHEET`) are for the start and pause menus.

The shapes are those of the site: corners of 6 px, round ends on one-line plates and bars. Nothing leans. On the big map
the chosen row of the legend is `LAND`, not the accent: orange there is the route.

Colours with a meaning are the same everywhere: `GAIN`, `LOSS`, `WARN`, `ALARM`, `NITRO`, `STAR`. The route and the way-point
are in `src/core/guide-colours.ts`, because the arrows on the road use them too.

Barlow Semi Condensed (OFL, `CREDITS.md`): 500 for words and headings (`HEADING`), 600 for buttons, labels and numbers
(`LABEL`, `NUMBER`), always upright. The phone and the car radio are drawn as
things of their time and keep their own displays.

| Where | What | File |
|---|---|---|
| top left | race: name, place, rows with bars, note (`#arcade-info`) | `arcade.ts` |
| top right | money, stars (free-roam game: only while there are any), changes of the money | `wallet.ts` |
| right edge, above the radio | messages (`#toasts`) | `hud.ts` |
| bottom right | the instruments of the very car (`#dial`), beside them gear and speed in figures (`#dial .read`), car and nitro (`#wear`) | `dial.ts`, `wear.ts` |
| near bottom centre | key cap and words (`#hint`), keys of a race (`#arcade-keys`) | `prompts.ts` |
| bottom left | radar; above it what the police want (`#pursuit-panel`) | `pursuit.ts` |
| left, at half height | "Neue Nachricht", sender and key, seven seconds (`#phone-plate`, switch `career`), beside `#hud` | `phone/` |
| left, under the tracker's place | streak, points and record of the Klingelstreich, one line of news (`#streich`); what is shouted behind his back: `#streich-said`, bottom centre above the hint (switch `klingelstreich`), beside `#hud` | `src/game/street/streich/plate.ts` |
| top centre | name of the district and quarter one enters, green for a park or wood (`#district-plate`, switch `districtPlate`), beside `#hud`, not in it | `district/` |
| middle | countdown, lists (`#menu`), result of a race (`data-menu="race-result"`) | `arcade.ts`, `menu.ts` |

- A race in the open world sets `in-world` on `#hud`: head, rows and note then stand in one block.
- **Instruments.** One data file per vehicle, after the panel of the real car, in `src/vehicles/instruments/models/`, listed in
  `index.ts`; the format, in metres, is `format.ts`. `drawStill` in `draw.ts` draws all that stands still, for the screen and
  for the cabins alike. `live.ts` has the moving values; fuel, warmth, oil, volts and boost are for show only. The kilometres
  of each vehicle are kept in the browser (`rheinewelt.odometer`). No emblems, model names or lettering of an instrument
  maker. A vehicle without a file gets the dials of its class (`plain.ts`). From the driver's seat `#dial` is hidden.
- "E – einsteigen": the dash stays in the text (tests read it) but is not drawn (`.dash`).
- Per frame only `transform`, `opacity` and classes change, and only when the value does. Keep it that way.
- Nothing may overlap at 1280 × 720: `tests/play/hud.spec.ts`, `tests/play/dial.spec.ts`.
