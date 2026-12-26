# Start screen and pause menu

One frame for both: the list on the left, the chosen page on the right, the keys that work now at the bottom.
It follows the project's site: the list on the river, the page a light card, round-ended buttons, orange only for the highlight.
The game stays visible behind the pause menu (`.pm-back`, a CSS backdrop filter; no extra render pass).

| File in `src/ui/` | What |
|---|---|
| `menu-shell.ts` | The frame (`createShell`), sub-pages with tabs (`tabbed`). Knows nothing of the game. |
| `screens.ts` | Which entries each menu has; the pages both share: Grafik, Ton, Steuerung, Mitwirkende. All licence lines are here. |
| `menu-pages.ts` | Dein Stand, Garage, Rennen, Schummeln. |
| `screens-style.ts` | The look, also of the two pages with the keys (`controls.ts`). Everything is prefixed `pm-`. Colours, typeface and shapes come from `look.ts` (`hud.md`, "The look"). |
| `loading/` | Pictures of the town while it loads. Files and `list.json` (`file`, `caption`, `order`) in `public/loading/<region>/`: about 1600 px wide, 100 kB each, no lettering in them. Each start goes on after the last picture shown (`rheinewelt.loadingPicture`). Without a list the plain screen stays. |
| `index.ts` | Opens and closes, keys and controller, the way-point, the way to the map and back. |

- **Highlight = focus of the browser.** Up and down in the list show the page at once; Enter, cross or right go into it; Esc,
  circle or left lead back to the list; Esc in the list goes on with the game. P always closes. W A S D, E work like arrows and Enter.
- **Shared pages exist once** and move into the menu that is open (their ids stay unique): `Page.open` takes them in.
- **Sections of other parts:** car radio and cheats look for the first `.card` in `#pause` when the game is put together and hang
  their section in there. It is a hidden box; the pages Ton, Mitwirkende and Schummeln fetch the sections from it.
- **Data:** `UiContext.street()` is `game.street.overview()` (null = the free-roam game is off, then Garage and Rennen are left out);
  `UiContext.cheats()` gives `entries()` to list and `run(id)` to use. A cheat that needs the game to run closes the menu first.
- **Way-point:** it belongs to the map screen, which has no call for "set it there". `setWay` in `index.ts` uses the
  controller's calls (open, move the crosshair, mark, close) in one go. A `setWaypoint` on the map screen would be plainer.
- **A new entry:** one line in `pauseMenu` with an id, a label and a `Page`.
- "Beenden" is left out: a browser game ends with its tab. "Neues Spiel" is on the start screen only, as before.

Test: `tests/play/menu.spec.ts`.

A page that is longer than its card fades out at the lower edge and has "blättern" in the line of keys (`drawKeys` measures it).
In a narrow window (card under 640 px) the names of races and cars have a line of their own.
