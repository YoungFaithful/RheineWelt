# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=11", "numpy>=2", "scipy>=1.14"]
# ///
"""Puts the far pictures that grow.py rendered into one sheet per season, with the rows of the older species that stay.

  uv run tools/assets/trees/far_sheet.py <work folder>

8 views side by side make a row; the rows stand in blocks side by side. Colour at full size, normals at half. Writes the row
of every tree into trees/manifest.json.
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

WORK = Path(sys.argv[1]); VEG = Path(__file__).parents[3] / 'public/vegetation'
CELL, VIEWS, BLOCKS = 192, 8, 3
own = json.loads((VEG / 'trees/manifest.json').read_text()); common = json.loads((VEG / 'manifest.json').read_text())
srgb = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 1e-9, None) ** (1 / 2.4) - 0.055)
lin = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

kept, rows = {}, []          # old rows first: the sheet's bits for evergreens reach only to row 31
for id, s in common['species'].items():
    if id in own['species']: continue
    for v in s['variants']:
        if 'impostor' not in v: continue
        old = v['impostor']['row']
        if ('old', old) not in rows: rows.append(('old', old))
        kept[v['id']] = rows.index(('old', old))
for s in own['species'].values():
    for v in s['variants']:
        if not (WORK / 'far' / f"{v['id']}_bare_c.npy").exists(): sys.exit(f"{v['id']}: no far picture")
        v['impostor']['row'] = len(rows); rows.append(('new', v['id']))
R = -(-len(rows) // BLOCKS)
OLD = {'bare': ('impostors_twigs', 'impostors_twigs_n'), 'leaf': ('impostors', 'impostors_n')}
for season in ('bare', 'leaf'):
    C = np.zeros((R * CELL, BLOCKS * VIEWS * CELL, 4), 'float32'); N = np.zeros((R * CELL // 2, BLOCKS * VIEWS * CELL // 2, 3), 'float32') + (0.5, 1.0, 0.5)
    oc, on = (np.asarray(Image.open(VEG / f'textures/{f}.webp').convert(m), 'float32') / 255 for f, m in zip(OLD[season], ('RGBA', 'RGB')))
    k = oc.shape[1] // VIEWS; kn = on.shape[1] // VIEWS
    for i, (kind, what) in enumerate(rows):
        for view in range(VIEWS):
            if kind == 'old':
                c = oc[what * k:(what + 1) * k, view * k:(view + 1) * k].copy(); c[..., :3] = lin(c[..., :3]) * c[..., 3:]
                c = np.dstack([np.asarray(Image.fromarray(c[..., j]).resize((CELL, CELL), Image.Resampling.BOX)) for j in range(4)])
                n = np.asarray(Image.fromarray((on[what * kn:(what + 1) * kn, view * kn:(view + 1) * kn] * 255).astype('uint8')).resize((CELL // 2, CELL // 2), Image.Resampling.BOX), 'float32') / 255
            else:
                if view == 0: strip, normals = (np.load(WORK / 'far' / f'{what}_{season}_{p}.npy').astype('float32') for p in 'cn')
                c = strip[:, view * CELL:(view + 1) * CELL]; n = normals[:, view * CELL:(view + 1) * CELL]
                n = n.reshape(CELL // 2, 2, CELL // 2, 2, 4).mean((1, 3)); solid = n[..., 3] > 0.02
                n = n[..., :3] / np.maximum(n[..., 3:], 0.02)
                if solid.any(): j = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True); n = n[j[0], j[1]]
            a = c[..., 3]; rgb = srgb(np.clip(c[..., :3] / np.maximum(a[..., None], 0.004), 0, 1)); solid = a > 0.04
            # the colour spreads inside its own cell, or neighbours show in the small levels
            if solid.any(): j = nd.distance_transform_edt(~solid, return_distances=False, return_indices=True); rgb = rgb[j[0], j[1]]
            a = a.copy(); a[:, [0, -1]] = 0; a[0] = 0
            y, x = (i % R) * CELL, (i // R * VIEWS + view) * CELL
            C[y:y + CELL, x:x + CELL] = np.dstack([rgb, np.clip(a, 0, 1)]); N[y // 2:(y + CELL) // 2, x // 2:(x + CELL) // 2] = n
    Image.fromarray((C * 255 + 0.5).astype('uint8'), 'RGBA').save(VEG / f'trees/textures/far_{season}.webp', quality=86, alpha_quality=92, exact=True, method=4)
    Image.fromarray((np.clip(N, 0, 1) * 255 + 0.5).astype('uint8')).save(VEG / f'trees/textures/far_{season}_n.webp', quality=80, method=4)
    print(season, C.shape, len(rows), 'rows')
own['far'] = dict(color='trees/textures/far_*.webp', normal='trees/textures/far_*_n.webp', views=VIEWS, rows=R, blocks=BLOCKS, kept=kept)
(VEG / 'trees/manifest.json').write_text(json.dumps(own, indent=1))
