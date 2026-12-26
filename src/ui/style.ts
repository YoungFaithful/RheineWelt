// The screens around the game: start, pause, controls, map. What shows while playing is in hud-style.ts.
export const CSS = `
#ui { font: 16px/1.45 system-ui, sans-serif; color: #fff; user-select: none; }
#ui [hidden] { display: none !important; }
#ui .panel { background: rgba(18, 26, 36, .74); border-radius: 10px; padding: 10px 14px; }
#ui .screen { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: auto; overflow: auto; }
#ui .card { max-width: 560px; width: 90%; margin: auto; padding: 24px 0; text-align: center; }
#ui h1 { font-size: 64px; line-height: 1.1; margin: 0 0 8px; font-weight: 700; }
#ui h2 { font-size: 30px; margin: 0 0 16px; }
#ui h3 { font-size: 14px; margin: 22px 0 6px; opacity: .75; font-weight: 600; }
#ui button { font: inherit; font-size: 18px; font-weight: 600; padding: 11px 30px; margin: 6px; border: 0; border-radius: 8px; background: #ff7a1a; color: #1a1208; cursor: pointer; pointer-events: auto; }
#ui button.second { background: #dfe6ee; color: #1d2733; }
#ui button.small { font-size: 15px; padding: 7px 16px; margin: 4px; }
#ui button.second.on { background: #ff7a1a; color: #1d2733; }
#ui .note { font-size: 14px; opacity: 0.8; margin: 6px 0 0; }
#ui button:hover { filter: brightness(1.1); }
#ui button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
#ui kbd { font: inherit; font-weight: 600; background: rgba(255,255,255,.16); border-radius: 4px; padding: 1px 7px; }
#ui table { margin: 0 auto; border-spacing: 14px 4px; text-align: left; font-size: 15px; }
#ui ul { list-style: none; margin: 0; padding: 0; font-size: 13px; opacity: .85; }

#ui .pad-key { display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; box-sizing: border-box; min-width: 28px; height: 28px; margin: 0 8px 0 0; font-size: 13px; font-weight: 700; line-height: 1; color: #fff; }
#ui .pad-key svg { width: 26px; height: 26px; display: block; }
#ui .pad-key.round, #ui .pad-key.stick { width: 28px; border-radius: 50%; border: 1.5px solid rgba(255,255,255,.85); background: rgba(10, 15, 22, .85); }
#ui .pad-key.stick { box-shadow: inset 0 0 0 3px rgba(10, 15, 22, 1), inset 0 0 0 4px rgba(255,255,255,.6); font-size: 12px; }
#ui .pad-key.wide { padding: 0 7px; border-radius: 7px; border: 1.5px solid rgba(255,255,255,.85); background: rgba(10, 15, 22, .85); }
#ui .pad-table td:first-child { text-align: right; white-space: nowrap; }
#ui .pad-table .pad-key { margin: 0 0 0 6px; }
#ui h4 { font-size: 13px; margin: 10px 0 2px; opacity: .7; font-weight: 600; text-align: center; }
#ui .option { display: flex; align-items: center; justify-content: space-between; gap: 16px; max-width: 470px; margin: 0 auto; }
.pad-in-use #ui :is(button, input, summary):focus { outline: 3px solid #fff; outline-offset: 2px; }
.pad-in-use #view { cursor: none; }
#controls, #remap { background: #18212c; }
#ui #controls .card { max-width: 1100px; }
#pause-note { color: #ffd08a; font-weight: 600; }
#controls .columns { display: flex; justify-content: center; align-items: flex-start; gap: 40px; flex-wrap: wrap; }
#remap .ask { font-size: 22px; margin: 20px 0; }

#start { background: #1d2733; }
#start .dedication { font-size: 20px; margin: 0 0 34px; opacity: .85; }
#start .bar { height: 10px; border-radius: 5px; background: rgba(255,255,255,.15); overflow: hidden; }
#start .bar div { height: 100%; width: 0; background: #ff7a1a; }
#start .status { margin: 10px 0; }
#start .error { color: #ffb4a8; overflow-wrap: anywhere; }
#pause { background: rgba(18, 26, 36, .9); }

#map { background: #161b22; overflow: hidden; z-index: 4; } /* above the wallet */
#map > canvas { position: absolute; inset: 0; width: 100%; height: 100%; cursor: crosshair; touch-action: none; }
#map > canvas:active { cursor: grabbing; }
.pad-in-use #map > canvas { cursor: none; }
#map-help { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 22px; width: max-content; max-width: 94%; box-sizing: border-box; font-size: 14px; pointer-events: none; }
#ui #map-help { background: rgba(12, 16, 22, .88); }
#map-credit { position: absolute; right: 8px; bottom: 4px; font-size: 11px; color: #c4ccd6; background: rgba(12, 16, 22, .7); padding: 0 6px; border-radius: 4px; pointer-events: none; }
#ui #map-legend { position: absolute; left: 18px; top: 18px; width: 236px; max-height: calc(100% - 130px); box-sizing: border-box; padding: 12px 8px; background: rgba(12, 16, 22, .88); display: flex; flex-direction: column; }
#map-legend .title { font-weight: 700; padding: 0 8px 6px; }
#map-legend .rows { overflow-y: auto; min-height: 0; scrollbar-width: thin; scrollbar-color: #5b6675 transparent; }
#map-legend .row { display: flex; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 7px; font-size: 14px; font-weight: 600; cursor: pointer; }
#map-legend .row:hover { background: rgba(255,255,255,.08); }
#map-legend .row.on { background: rgba(255,255,255,.2); }
#map-legend .row canvas { width: 24px; height: 24px; flex: none; }
#map-legend .label { flex: 1; }
#map-legend .count { opacity: .7; font-variant-numeric: tabular-nums; }
#map-way { position: absolute; left: 50%; top: 18px; transform: translateX(-50%); font-weight: 700; font-variant-numeric: tabular-nums; border: 2px solid #ff3fa0; pointer-events: none; }
#map-note { position: absolute; left: 50%; top: 74px; transform: translateX(-50%); font-weight: 600; pointer-events: none; }
#ui :is(#map-way, #map-note) { background: rgba(12, 16, 22, .92); }

#radar { position: absolute; left: 18px; bottom: 18px; width: 208px; height: 208px; pointer-events: none; }
#radar canvas { width: 100%; height: 100%; display: block; }
#hud.arcade:not(.in-world) #radar { display: none; }
`;
