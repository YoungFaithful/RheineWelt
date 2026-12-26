// The screens around the game: start, pause, controls, map. What shows while playing is in hud-style.ts.
import { GUIDE } from '../core/guide-colours';
import { ACCENT, FONT, HEADING, INK, LABEL, LAND, SHEET, ink, land } from './look';

export const CSS = `
#ui { font: 500 17px/1.4 ${FONT}; color: ${SHEET}; user-select: none; }
#ui [hidden] { display: none !important; }
#ui .panel { background: ${ink(0.86)}; border-radius: 6px; padding: 10px 14px; }
#ui .screen { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: auto; overflow: auto; }
#ui .card { max-width: 560px; width: 90%; margin: auto; padding: 24px 0; text-align: center; }
#ui h1 { ${HEADING} font-size: 64px; margin: 0 0 8px; }
#ui h2 { ${HEADING} font-size: 30px; margin: 0 0 16px; }
#ui h3 { font-size: 14px; margin: 22px 0 6px; opacity: .75; font-weight: 600; }
#ui button { font: inherit; font-size: 18px; font-weight: 600; padding: 11px 30px; margin: 6px; border: 0; border-radius: 99px; background: ${ACCENT}; color: ${INK}; cursor: pointer; pointer-events: auto; }
#ui button.second { background: ${LAND}; color: ${INK}; }
#ui button.small { font-size: 15px; padding: 7px 16px; margin: 4px; }
#ui button.second.on { background: ${ACCENT}; }
#ui .note { font-size: 14px; opacity: 0.8; margin: 6px 0 0; }
#ui button:hover { filter: brightness(1.1); }
#ui button:focus-visible { outline: 3px solid ${SHEET}; outline-offset: 2px; }
#ui kbd { font: inherit; font-weight: 600; background: ${land(0.2)}; border-radius: 4px; padding: 1px 7px; }
#ui table { margin: 0 auto; border-spacing: 14px 4px; text-align: left; font-size: 15px; }
#ui ul { list-style: none; margin: 0; padding: 0; font-size: 13px; opacity: .85; }

#ui .pad-key { display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; box-sizing: border-box; min-width: 28px; height: 28px; margin: 0 8px 0 0; font-size: 13px; font-weight: 600; line-height: 1; color: ${SHEET}; }
#ui .pad-key svg { width: 26px; height: 26px; display: block; }
#ui .pad-key.round, #ui .pad-key.stick { width: 28px; border-radius: 50%; border: 1.5px solid ${LAND}; background: ${ink(0.9)}; }
#ui .pad-key.stick { box-shadow: inset 0 0 0 3px ${INK}, inset 0 0 0 4px ${land(0.7)}; font-size: 12px; }
#ui .pad-key.wide { padding: 0 7px; border-radius: 7px; border: 1.5px solid ${LAND}; background: ${ink(0.9)}; }
#ui .pad-table td:first-child { text-align: right; white-space: nowrap; }
#ui .pad-table .pad-key { margin: 0 0 0 6px; }
#ui h4 { font-size: 13px; margin: 10px 0 2px; opacity: .7; font-weight: 600; text-align: center; }
#ui .option { display: flex; align-items: center; justify-content: space-between; gap: 16px; max-width: 470px; margin: 0 auto; }
.pad-in-use #ui :is(button, input, summary):focus { outline: 3px solid ${SHEET}; outline-offset: 2px; }
.pad-in-use #view { cursor: none; }
#ui #controls .card { max-width: 1100px; }
#pause-note { font-weight: 600; }
#controls .columns { display: flex; justify-content: center; align-items: flex-start; gap: 40px; flex-wrap: wrap; }
#remap .ask { font-size: 22px; margin: 20px 0; }

#map { background: ${INK}; overflow: hidden; z-index: 4; } /* above the wallet */
#map > canvas { position: absolute; inset: 0; width: 100%; height: 100%; cursor: crosshair; touch-action: none; }
#map > canvas:active { cursor: grabbing; }
.pad-in-use #map > canvas { cursor: none; }
#map-help { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 22px; width: max-content; max-width: 94%; box-sizing: border-box; font-size: 14px; pointer-events: none; }
#ui #map-help { background: ${INK}; }
#map-credit { position: absolute; right: 8px; bottom: 4px; font-size: 11px; color: ${LAND}; background: ${ink(0.8)}; padding: 0 6px; border-radius: 4px; pointer-events: none; }
#ui #map-legend { position: absolute; left: 18px; top: 18px; width: 236px; max-height: calc(100% - 130px); box-sizing: border-box; padding: 12px 8px; background: ${INK}; display: flex; flex-direction: column; }
#map-legend .title { ${HEADING} color: ${LAND}; font-size: 24px; padding: 2px 8px 9px; }
#map-legend .rows { overflow-y: auto; min-height: 0; scrollbar-width: thin; scrollbar-color: ${LAND} transparent; scroll-padding-bottom: 26px; }
#map-legend .rows::after { content: ''; position: sticky; bottom: 0; display: block; height: 24px; background: linear-gradient(transparent, ${INK}); pointer-events: none; }
#map-legend .row { display: flex; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 4px; ${LABEL} font-size: 16px; cursor: pointer; }
#map-legend .row:hover { background: ${land(0.14)}; }
#map-legend .row.star, #map-legend .row.star:hover { cursor: default; background: none; }
#map-legend .row.on { background: ${LAND}; color: ${INK}; } /* not orange: that is the route */
#map-legend .row canvas { width: 24px; height: 24px; flex: none; }
#map-legend .label { flex: 1; }
@media (max-height: 880px) { #map-legend .row { padding-top: 2px; padding-bottom: 2px; line-height: 1.15; } #map-legend .title { padding-bottom: 5px; } }
#map-legend .count { opacity: .7; font-variant-numeric: tabular-nums; }
#map-way { position: absolute; left: 50%; top: 18px; transform: translateX(-50%); font-weight: 600; font-variant-numeric: tabular-nums; border: 2px solid ${GUIDE.way}; pointer-events: none; }
#map-note { position: absolute; left: 50%; top: 74px; transform: translateX(-50%); font-weight: 600; pointer-events: none; }
#ui :is(#map-way, #map-note) { background: ${ink(0.94)}; }

#radar { position: absolute; left: 18px; bottom: 18px; width: 208px; height: 208px; pointer-events: none; }
#radar canvas { width: 100%; height: 100%; display: block; }
#hud.arcade:not(.in-world) #radar { display: none; }
`;
