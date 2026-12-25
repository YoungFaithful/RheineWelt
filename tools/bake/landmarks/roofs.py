# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely"]
# ///
"""Makes the solid shape of the landmarks fit the drawn one from above, so that a helicopter can stand on their roofs.

  uv run roofs.py --world W --old MODELS --out DIR [NAME ...]        reads MODELS/NAME/collision.bin, writes DIR/NAME/collision.bin
  uv run roofs.py --world W --old MODELS --new DIR --lay ADDITION    puts the new ones in place of the old ones in W's tiles

Seen from above on a grid: the highest drawn face of the near model and the highest solid face of the world. Solid tops that stand over
the drawing go (walls are lowered to it). Where the drawing is higher, at least LOW above the ground and part of a piece of roof larger
than PIECE, its own drawn faces become solid, with a strip down to the old solid roof along the edge. The cables of the bridges stay air."""
import argparse
import hashlib
import json
import os
import struct
from pathlib import Path

import numpy as np
from clearance import read_col, read_glb
from scipy import ndimage
from shapely.geometry import LineString

CELL, GAP, LOW, PIECE, STRIP = .25, .15, 4.6, 6.0, 8.0
SKIP = {"rheinkniebruecke", "oberkasseler", "triton"}
HULL = {"rheinturm": 45.0}  # round towers without a solid shaft: from this height on


def cover(T, box, keep=None):
    """Highest face over every cell; with keep: which faces are the highest somewhere in the wanted cells (share of their own cells)."""
    x0, z0, nx, nz = box
    Z = np.full((nz, nx), -1e9) if keep is None else keep[0]
    share = np.zeros(len(T))
    lo, hi = T[:, :, [0, 2]].min(1), T[:, :, [0, 2]].max(1)
    a, b, c = T[:, 0], T[:, 1], T[:, 2]
    D = (b[:, 2] - c[:, 2]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 2] - c[:, 2])
    for k in np.flatnonzero((np.abs(D) > 1e-4) & (hi[:, 0] > x0) & (lo[:, 0] < x0 + nx * CELL) & (hi[:, 1] > z0) & (lo[:, 1] < z0 + nz * CELL)):
        i0, i1 = max(0, int((lo[k, 0] - x0) / CELL - .5)), min(nx, int((hi[k, 0] - x0) / CELL + 1.5))
        j0, j1 = max(0, int((lo[k, 1] - z0) / CELL - .5)), min(nz, int((hi[k, 1] - z0) / CELL + 1.5))
        if i1 <= i0 or j1 <= j0:
            continue
        x, z = np.meshgrid(x0 + (np.arange(i0, i1) + .5) * CELL, z0 + (np.arange(j0, j1) + .5) * CELL)
        u = ((b[k, 2] - c[k, 2]) * (x - c[k, 0]) + (c[k, 0] - b[k, 0]) * (z - c[k, 2])) / D[k]
        w = ((c[k, 2] - a[k, 2]) * (x - c[k, 0]) + (a[k, 0] - c[k, 0]) * (z - c[k, 2])) / D[k]
        e = -1e-6
        ok = (u >= e) & (w >= e) & (u + w <= 1 - e)
        y = u * a[k, 1] + w * b[k, 1] + (1 - u - w) * c[k, 1]
        S = Z[j0:j1, i0:i1]
        if keep is None:
            S[ok] = np.maximum(S[ok], y[ok])
        elif ok.any():
            q = (ok & (y > S - .04) & keep[1][j0:j1, i0:i1]).sum()
            share[k] = max(q / ok.sum(), q * CELL * CELL > .4)  # its share, or a good piece of a great face
        else:  # smaller than a cell: the cell under its middle
            i, j = int((T[k, :, 0].mean() - x0) / CELL), int((T[k, :, 2].mean() - z0) / CELL)
            if 0 <= i < nx and 0 <= j < nz:
                share[k] = keep[1][j, i] and T[k, :, 1].mean() > Z[j, i] - .3
    return Z if keep is None else share


def ground(world, box):
    x0, z0, nx, nz = box
    G = np.zeros((nz, nx))
    x, z = np.meshgrid(x0 + (np.arange(nx) + .5) * CELL, z0 + (np.arange(nz) + .5) * CELL)
    ix, iz = np.floor(x / 500).astype(int), np.floor(z / 500).astype(int)
    for t in {(int(p), int(q)) for p, q in zip(ix[::40].ravel(), iz[::40].ravel())} | {(int(p), int(q)) for p, q in zip(ix[-1], iz[-1])}:
        h = np.fromfile(world / f"tiles/{t[0]}_{t[1]}/height.bin", "<f4")
        n = int(round(len(h) ** .5))
        k = (ix == t[0]) & (iz == t[1])
        G[k] = h.reshape(n, n)[np.clip(((z[k] - t[1] * 500) / 500 * (n - 1)).astype(int), 0, n - 1), np.clip(((x[k] - t[0] * 500) / 500 * (n - 1)).astype(int), 0, n - 1)]
    return G


def strips(T, S, box):
    """From the free edges of the new faces straight down to the old solid roof, if there is one close below."""
    x0, z0, nx, nz = box
    q = np.round(T / .02).astype(int)
    E = {}
    for t, r in zip(T, q):
        for i in range(3):
            a, b = tuple(r[i]), tuple(r[(i + 1) % 3])
            E.setdefault((min(a, b), max(a, b)), []).append((t[i], t[(i + 1) % 3]))
    out = []
    for v in E.values():
        a, b = v[0]
        if len(v) > 1 or np.hypot(*(b - a)[[0, 2]]) < .4:
            continue
        m = (a + b) / 2
        i, j = int((m[0] - x0) / CELL), int((m[2] - z0) / CELL)
        y = S[max(0, j - 2):j + 3, max(0, i - 2):i + 3].max(initial=-1e9)
        if .5 < m[1] - y < STRIP:
            c, d = a.copy(), b.copy()
            c[1], d[1] = min(y, a[1]), min(y, b[1])
            out += [[a, c, b], [b, c, d]]
    return np.array(out).reshape(-1, 3, 3)


def lowered(O, D, S, G, box):
    """Own solid faces without the tops that stand over the drawing; walls no higher than the drawing beside them."""
    x0, z0, nx, nz = box
    n = np.cross(O[:, 1] - O[:, 0], O[:, 2] - O[:, 0])
    flat = np.abs(n[:, 1]) > .3 * np.maximum(np.linalg.norm(n, axis=1), 1e-9)
    high = (S - D > .25) & (D > G + LOW)
    if high.sum() * CELL * CELL < 1:
        return O
    gone = flat & (cover(O, box, (S, high)) > .1)
    near = ndimage.maximum_filter(np.where(D > G + LOW, D, -1e9), 7)
    O = O.copy()
    i, j = np.clip(((O[:, :, 0] - x0) / CELL).astype(int), 0, nx - 1), np.clip(((O[:, :, 2] - z0) / CELL).astype(int), 0, nz - 1)
    y = near[j, i]
    k = ~flat[:, None] & (y > 0) & (O[:, :, 1] > y + .05)
    O[:, :, 1] = np.where(k, y, O[:, :, 1])
    return O[~gone]


def hull(T, A, low):
    """Twelve-sided shell round a tower: its greatest radius over every metre of height, straight pieces joined."""
    P = T.reshape(-1, 3)
    P = P[P[:, 1] > low]
    r = np.hypot(P[:, 0] - A[0], P[:, 2] - A[2])
    ys = np.arange(low, P[:, 1].max(), 1.0)
    R = [r[(P[:, 1] >= y) & (P[:, 1] < y + 1)].max(initial=0) for y in ys]
    for k, q in enumerate(R):  # a height without a corner of the drawing: between its neighbours
        if not q:
            R[k] = min(R[k - 1], next((v for v in R[k:] if v), 0))
    R = [min(R[max(0, k - 1)], q) for k, q in enumerate(R)]
    top = max(k for k, q in enumerate(R) if q > .9 * max(R))  # above its widest place the drawn roofs do it
    ys, R = ys[:top + 1], R[:top + 1]
    line = list(LineString(np.stack([ys, R], 1)).simplify(.12).coords)
    ys, R = [q[0] for q in line], [q[1] for q in line]
    a = np.arange(13) * np.pi / 6
    ring = [np.stack([A[0] + q * np.cos(a), np.full(13, y), A[2] + q * np.sin(a)], 1) for y, q in zip(ys, R)]
    return np.array([t for u, v in zip(ring, ring[1:]) for i in range(12) for t in ([u[i], v[i], v[i + 1]], [u[i], v[i + 1], u[i + 1]])])


def pack(T):
    P, i = np.unique(np.round(T.reshape(-1, 3) * 1000).astype(int), axis=0, return_inverse=True)
    i = i.reshape(-1, 3)
    i = i[(i[:, 0] != i[:, 1]) & (i[:, 1] != i[:, 2]) & (i[:, 0] != i[:, 2])]
    return len(i), struct.pack("<II", len(P), len(i)) + (P / 1000).astype("<f4").tobytes() + i.astype("<u4").tobytes()


def without(C, O, sure=True):
    """Which faces of C are not in O (sure: all of O must be there)."""
    q, i = np.round(C.mean(1) * 20).astype(int), {}
    for k, v in enumerate(map(tuple, q)):
        i.setdefault(v, []).append(k)
    out = np.ones(len(C), bool)
    for t in O:
        a = np.round(t.mean(0) * 20).astype(int)
        c = [k for d in np.ndindex(3, 3, 3) for k in i.get(tuple(a + d - 1), ()) if np.abs(np.sort(C[k], 0) - np.sort(t, 0)).max() < .02]
        assert c or not sure, ("an old solid face is not in the world", t)
        out[c] = False
    return out


def lay(o):
    m = json.loads((o.world / "manifest.json").read_text())
    raw, tiles, rows = (o.world / "manifest.json").read_text(), {}, []
    for mark in json.loads((o.world / "landmarks.json").read_text()):
        if (o.new / mark["name"] / "collision.bin").exists():
            A = np.array(mark["anchor"], float)
            tiles.setdefault(f"{int(A[0] // 500)}_{int(A[2] // 500)}", []).append((mark["name"], A))

    def put(rel, b):
        f = o.lay / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b)
        rows.append((rel, len(b), hashlib.md5(b).hexdigest(), hashlib.md5((o.world / rel).read_bytes()).hexdigest()))
    for t, marks in sorted(tiles.items()):
        rel = f"tiles/{t}/buildings_col.bin"
        b = (o.world / rel).read_bytes()
        v, k = struct.unpack("<II", b[:8])
        P, I = np.frombuffer(b, "<f4", v * 3, 8).reshape(-1, 3), np.frombuffer(b, "<u4", k * 3, 8 + v * 12).reshape(-1, 3)
        add, n = [], 0
        for name, A in marks:
            old, new = (read_col(d / name / "collision.bin") + A for d in (o.old, o.new))
            # only the difference: others may have cut into the rest of the landmark (tunnel ceilings)
            I = I[without(P[I].astype(float), old[without(old, new, False)])]
            add.append(new[without(new, old, False)])
        used, J = np.unique(I, return_inverse=True)
        P, J = P[used], J.reshape(-1, 3)
        for q in add:
            u, i = np.unique(q.reshape(-1, 3).astype("<f4"), axis=0, return_inverse=True)
            J, P = np.vstack([J, i.reshape(-1, 3) + len(P)]), np.vstack([P, u])
        out = struct.pack("<II", len(P), len(J)) + P.astype("<f4").tobytes() + J.astype("<u4").tobytes()
        put(rel, out)
        e = next(x for x in m["tiles"] if x["id"] == t)
        e["files"]["buildings_col.bin"], e["tris"] = len(out), len(J)
        print(rel, k, "->", len(J), "faces", [x[0] for x in marks])
    sep = (", ", ": ") if '": ' in raw[:300] else (",", ":")
    put("manifest.json", json.dumps(m, ensure_ascii=False, separators=sep, indent=1 if raw[1:2] == "\n" else None).encode())
    (o.lay / "FILES.txt").write_text("file\tbytes\tmd5\tmd5 of the file it replaces\n" + "".join("\t".join(map(str, r)) + "\n" for r in sorted(rows)))
    print(len(rows), "files", os.path.getsize(o.lay / "manifest.json"), "bytes manifest, was", len(raw.encode()))


def report(D, S, G, roof):
    """Square metres of drawn roof whose solid lies more than 0.3 m lower / higher, and by how much at most (99 of 100 cells)."""
    d = (D - S)[roof]
    f = CELL * CELL
    none = S[roof] < G[roof] + 2
    return dict(roof=int(roof.sum() * f), lower=int((d > .3).sum() * f), open=int(none.sum() * f), higher=int((d < -.3).sum() * f), by=round(float(np.percentile(np.where(none, 0, d), 99)), 1), over=round(float(-np.percentile(d, 1)), 1))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--world", type=Path, required=True)
    p.add_argument("--old", type=Path, required=True)
    p.add_argument("--out", type=Path)
    p.add_argument("--new", type=Path)
    p.add_argument("--lay", type=Path)
    p.add_argument("names", nargs="*")
    o = p.parse_args()
    if o.lay:
        return lay(o)
    for mark in json.loads((o.world / "landmarks.json").read_text()):
        n, A = mark["name"], np.array(mark["anchor"], float)
        if o.names and n not in o.names:
            continue
        T = np.vstack([read_glb(o.world / mark["path"] / f, A) for f in mark["near"]])
        x0, z0 = np.floor(T[:, :, [0, 2]].min((0, 1))) - 1
        nx, nz = (np.ceil((T[:, :, [0, 2]].max((0, 1)) + 1 - (x0, z0)) / CELL)).astype(int)
        box = (x0, z0, int(nx), int(nz))
        C = np.vstack([read_col(f) for i in range(int(x0 // 500) - 1, int((x0 + nx * CELL) // 500) + 2) for j in range(int(z0 // 500) - 1, int((z0 + nz * CELL) // 500) + 2) if (f := o.world / f"tiles/{i}_{j}/buildings_col.bin").exists()])
        k = (C[:, :, 0].max(1) > x0) & (C[:, :, 0].min(1) < x0 + nx * CELL) & (C[:, :, 2].max(1) > z0) & (C[:, :, 2].min(1) < z0 + nz * CELL)
        C = C[k]
        D, S, G = cover(T, box), cover(C, box), ground(o.world, box)
        roof = D > G + LOW
        lab, c = ndimage.label(roof, np.ones((3, 3)))
        size = ndimage.sum(roof, lab, np.arange(c + 1)) * CELL * CELL
        roof &= size[lab] > PIECE  # no poles, wires, lone figures
        if not roof.any():
            print(f"{n:20s} no roof higher than {LOW} m")
            continue
        before = report(D, S, G, roof)
        if n in SKIP:
            print(f"{n:20s} left as it is: {before}", flush=True)
            continue
        old = read_col(o.old / n / "collision.bin") + A
        rest = C[without(C, old)]
        own = lowered(old, D, S, G, box)
        if n in HULL:
            own = np.vstack([own, hull(T, A, HULL[n])])
        S = cover(np.vstack([rest, own]), box)
        want = roof & (D - S > GAP)
        lab, c = ndimage.label(want, np.ones((3, 3)))
        size = ndimage.sum(want, lab, np.arange(c + 1)) * CELL * CELL
        want &= size[lab] > .5
        share = cover(T, box, (D, want))
        new = T[(share > .08)]
        N = np.vstack([new, strips(new, S, box)])
        after = report(D, np.maximum(S, cover(N, box)), G, roof)
        k, b = pack(np.vstack([own, N]) - A)
        (o.out / n).mkdir(parents=True, exist_ok=True)
        (o.out / n / "collision.bin").write_bytes(b)
        print(f"{n:20s} {len(old)} -> {k} solid faces (drawn {len(T)})\n   before {before}\n   after  {after}", flush=True)


if __name__ == "__main__":
    main()
