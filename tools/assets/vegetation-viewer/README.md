# Vegetation: generator, baker and test viewer

Grows the trees, bakes foliage atlases and far cards, and shows them in a test park and in the real
Benrath tiles. Output (not committed): `$GAME_DATA/assets/vegetation/`.

```
pnpm install --ignore-workspace
uv run --python 3.12 pipeline/prepare_sources.py   # download and cut the CC0 sources
node pipeline/bake.mjs                             # all species, or: node pipeline/bake.mjs lime oak
node scripts/shoot.mjs <folder> [name ...]         # pictures; names are listed in the script
node scripts/bench.mjs                             # frame times
npx vite                                           # walk around: ?scene=real, W A S D, drag to look
```

Pictures and timings run without a window, so they never take the mouse.

| File | Role |
|---|---|
| `pipeline/species.js` | proportions, leaf size and colour, card budgets per species |
| `pipeline/skeleton.js`, `mesher.js` | crown-filling branches; bark tubes and foliage cards per level |
| `pipeline/bake-page.js` | leaf sprays, hedge face, ground cover, impostors (on the graphics card) |
| `pipeline/rules.js` | height + crown + setting → model; copied into `manifest.json` |
| `src/foliage.ts` | loader and materials (wind, backlight, dither) — **for the game** |
| `src/forest.ts` | instanced levels, far cards, shadow casters — **for the game** |
| `src/grass.ts`, `scatter.ts` | grass and small plants round the camera — **for the game** |
| `src/pick-tree.ts` | applies the rule table — **for the game** |
| `src/real.ts`, `main.ts`, `compare.ts` | test scenes only |
