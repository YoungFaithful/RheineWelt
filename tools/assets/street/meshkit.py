"""Small mesh builder: lathes, tubes, bevelled boxes, plates; writes GLB with the kit's shared
materials (textures are referenced, not embedded, so every model uses the same few files)."""
import json, math, struct
import numpy as np
import mapbox_earcut as earcut
from cells import CELLS, CUT, DECALS, PRINTS, SIGNS, SIZE

def lin(hexcol):
    c = np.array([int(hexcol[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)

SCALE = {"wood": (2.0, None), "paint": (1.2, .6), "galv": (.6, .6), "iron": (.5, .5), "concrete": (1, 1), "plastic": (.8, .8),
         "steel": (.6, .6), "rubber": (.4, .4), "flat": (.4, .4), "brick": (1.4, .7), "render": (1, 1), "granite": (.8, .8)}
MATS = {
    "kit":      {"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicRoughnessTexture": {"index": 1}}, "normalTexture": {"index": 2, "scale": .8}, "occlusionTexture": {"index": 1}},
    "signs":    {"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": .42}},
    "prints":   {"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": .55}},
    "cutout":   {"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": .2, "roughnessFactor": .6}, "alphaMode": "MASK", "alphaCutoff": .4},
    "decal":    {"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": .8}, "alphaMode": "BLEND"},
    "glass":    {"pbrMetallicRoughness": {"baseColorFactor": [.80, .88, .86, .20], "metallicFactor": 0, "roughnessFactor": .08}, "alphaMode": "BLEND", "doubleSided": True},
    "glow":     {"pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": .5}, "emissiveFactor": [0, 0, 0]},
}
TEX = {"kit": ["kit_color.jpg", "kit_orm.jpg", "kit_normal.jpg"], "signs": ["signs.jpg"], "prints": ["prints.jpg"], "cutout": ["cutout.png"], "decal": ["decals.png"], "glass": [], "glow": []}

def rot(ax=0, ay=0, az=0):
    ax, ay, az = [math.radians(v) for v in (ax, ay, az)]; c, s = math.cos, math.sin
    X = np.array([[1, 0, 0], [0, c(ax), -s(ax)], [0, s(ax), c(ax)]]); Y = np.array([[c(ay), 0, s(ay)], [0, 1, 0], [-s(ay), 0, c(ay)]])
    Z = np.array([[c(az), -s(az), 0], [s(az), c(az), 0], [0, 0, 1]]); return Y @ X @ Z

class Mesh:
    """Collects faces per material. Everything in metres, y up, front towards -z."""
    def __init__(self, seed=1):
        self.parts = {}; self.rng = np.random.default_rng(seed); self.M = [(np.eye(3), np.zeros(3))]
    # -- transforms
    def at(self, x=0, y=0, z=0, ax=0, ay=0, az=0):
        mesh = self
        class Ctx:
            def __enter__(s): R0, t0 = mesh.M[-1]; mesh.M.append((R0 @ rot(ax, ay, az), t0 + R0 @ np.array([x, y, z], float)))
            def __exit__(s, *e): mesh.M.pop()
        return Ctx()
    def add(self, mat, P, N, UV, F, col):
        P, N, UV, F = np.asarray(P, float), np.asarray(N, float), np.asarray(UV, float), np.asarray(F, np.int64)
        R0, t0 = self.M[-1]; P = P @ R0.T + t0; N = N @ R0.T
        # wind every triangle so that it agrees with its normals
        g = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); fl = (g * N[F].sum(1)).sum(1) < 0; F[fl] = F[fl][:, ::-1]
        F = F[np.linalg.norm(g, axis=1) > 1e-10]
        col = np.asarray(lin(col) if isinstance(col, str) else col, float); col = np.broadcast_to(col, (len(P), 3))
        self.parts.setdefault(mat, []).append((P, N, UV, F, col))
    # -- texture placing
    def uv(self, tex, u, v, jitter=True):
        """u, v in metres -> atlas coordinates; a random window of the cell, stretched only when the part is larger than the cell"""
        u, v = np.asarray(u, float), np.asarray(v, float); x, y, w, h = CELLS[tex]; m = 3
        if tex == "wood":
            row = int(self.rng.integers(4)); su, sv = 2.0, max(np.ptp(v), .12); y += row * 64; h = 64
        else: su, sv = SCALE[tex]
        def fit(a, s, j):
            a = a - a.min(); r = a.max(); s = max(s, r) if r > 0 else s
            o = self.rng.random() * (1 - r / s) if j else 0; return a / s + o
        jt = jitter and tex != "brick"
        return np.stack([(x + m + fit(u, su, jt) * (w - 2 * m)) / SIZE, (y + m + fit(v, sv, jt) * (h - 2 * m)) / SIZE], 1)
    # -- primitives
    def lathe(self, prof, seg=12, tex="paint", col="#ffffff", mat="kit", crease=35, caps=(False, False), sides=None, phase=0):
        """prof: [(radius, y), ...] bottom to top. sides: polygon with that many flat faces"""
        flat = sides is not None; seg = sides or seg; prof = np.array(prof, float)
        d = np.diff(prof, axis=0); L = np.hypot(*d.T); keep = L > 1e-6; nr = np.stack([d[:, 1], -d[:, 0]], 1) / np.maximum(L, 1e-9)[:, None]
        s = np.concatenate([[0], np.cumsum(L)]); th = phase + np.arange(seg + 1) * 2 * np.pi / seg; rmax = prof[:, 0].max()
        P, N, U, V, F = [], [], [], [], []; b = 0
        nl = [None] * len(d); nh = [None] * len(d)
        for i in range(len(d)):
            for lst, j in ((nl, i - 1), (nh, i + 1)):
                n = nr[i]
                if 0 <= j < len(d) and keep[j] and nr[i] @ nr[j] > math.cos(math.radians(crease)): n = nr[i] + nr[j]; n = n / np.linalg.norm(n)
                lst[i] = n
        for i in range(len(d)):
            if not keep[i]: continue
            for k in range(seg if flat else 1):
                t = th[k:k + 2] if flat else th; tn = np.full(len(t), t.mean()) if flat else t
                for (r, y), n, sv in ((prof[i], nl[i], s[i]), (prof[i + 1], nh[i], s[i + 1])):
                    P.append(np.stack([np.sin(t) * r, np.full(len(t), y), np.cos(t) * r], 1)); N.append(np.stack([np.sin(tn) * n[0], np.full(len(t), n[1]), np.cos(tn) * n[0]], 1))
                    U.append(t * rmax); V.append(np.full(len(t), -sv))
                q = len(t)
                for j in range(q - 1): F += [[b + j, b + j + 1, b + q + j], [b + j + 1, b + q + j + 1, b + q + j]]
                b += 2 * q
        for want, (r, y), ny in ((caps[0], prof[0], -1), (caps[1], prof[-1], 1)):
            if not want: continue
            t = th[:-1]; P.append(np.stack([np.sin(t) * r, np.full(seg, y), np.cos(t) * r], 1)); N.append(np.tile([0, ny, 0], (seg, 1))); U.append(np.sin(t) * r); V.append(np.cos(t) * r)
            F += [[b, b + j, b + j + 1] for j in range(1, seg - 1)]; b += seg
        U, V = np.concatenate(U), np.concatenate(V)
        self.add(mat, np.concatenate(P), np.concatenate(N), self.uv(tex, U, V), F, col)
    def tube(self, pts, r, seg=8, tex="paint", col="#ffffff", mat="kit", caps=True, closed=False):
        pts = np.asarray(pts, float); n = len(pts); r = np.broadcast_to(np.asarray(r, float), (n,))
        T = np.gradient(pts, axis=0) if not closed else np.roll(pts, -1, 0) - np.roll(pts, 1, 0); T /= np.linalg.norm(T, axis=1, keepdims=True)
        a = np.array([0, 0, 1.]) if abs(T[0][2]) < .9 else np.array([1., 0, 0]); X = np.cross(T[0], a); X /= np.linalg.norm(X)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]); th = np.arange(seg + 1) * 2 * np.pi / seg
        P, N, U, V = [], [], [], []
        idx = list(range(n)) + ([0] if closed else [])
        for q, i in enumerate(idx):
            X = X - T[i] * (X @ T[i]); X /= np.linalg.norm(X); Y = np.cross(T[i], X)
            # keep the tube round in bends: widen along the bisector is negligible at these radii
            nn = np.outer(np.cos(th), X) + np.outer(np.sin(th), Y); P.append(pts[i] + nn * r[i]); N.append(nn); U.append(th * r.max())
            V.append(np.full(seg + 1, s[i] if q < n else s[-1] + np.linalg.norm(pts[0] - pts[-1])))
        q = seg + 1; F = [f for i in range(len(idx) - 1) for j in range(seg) for f in ([i * q + j, i * q + j + 1, (i + 1) * q + j], [i * q + j + 1, (i + 1) * q + j + 1, (i + 1) * q + j])]
        b = len(idx) * q
        if caps and not closed:
            for i, sg in ((0, -1), (n - 1, 1)):
                P.append(P[i][:seg].copy()); N.append(np.tile(T[i] * sg, (seg, 1))); U.append(U[i][:seg]); V.append(V[i][:seg]); F += [[b, b + j, b + j + 1] for j in range(1, seg - 1)]; b += seg
        P, N, U, V = map(np.concatenate, (P, N, U, V))
        self.add(mat, P, N, self.uv(tex, V, U) if tex == "wood" else self.uv(tex, U, V), F, col)
    def box(self, c, size, tex="paint", col="#ffffff", bevel=0, mat="kit", skip="", grain=0):
        """bevelled box (44 triangles, 12 without bevel); skip: faces to leave out, e.g. '-y'; grain: axis of the wood grain"""
        c, h = np.array(c, float), np.array(size, float) / 2; b = min(bevel, h.min() * .9)
        for ax in range(3):
            for sg in (-1, 1):
                if ("-" if sg < 0 else "+") + "xyz"[ax] in skip.split(): continue
                u, v = [i for i in range(3) if i != ax]
                if grain == v or (ax != 1 and v == 1 and False): u, v = v, u
                p = np.zeros((4, 3)); p[:, ax] = sg * h[ax]; p[:, u] = np.array([-1, 1, 1, -1]) * (h[u] - b); p[:, v] = np.array([-1, -1, 1, 1]) * (h[v] - b)
                n = np.zeros((4, 3)); n[:, ax] = sg
                if v == 0 and tex != "wood": uu, vv = p[:, v], p[:, u]
                else: uu, vv = p[:, u], p[:, v]
                if tex != "wood" and u == 1: uu, vv = vv, uu
                self.add(mat, p + c, n, self.uv(tex, uu, -vv), [[0, 1, 2], [0, 2, 3]], col)
        if b <= 0: return
        P, N, F = [], [], []
        for ax in range(3):                                  # 12 edge strips with rounded normals
            u, v = [i for i in range(3) if i != ax]
            for su in (-1, 1):
                for sv in (-1, 1):
                    k = len(P)
                    for e in (-1, 1):
                        for f in (0, 1):
                            p = np.zeros(3); n = np.zeros(3); p[ax] = e * (h[ax] - b); p[u] = su * (h[u] - b * f); p[v] = sv * (h[v] - b * (1 - f)); n[u] = su * (1 - f * .6); n[v] = sv * (.4 + f * .6)
                            P.append(p); N.append(n / np.linalg.norm(n))
                    F += [[k, k + 1, k + 2], [k + 1, k + 3, k + 2]]
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    k = len(P); s = np.array([sx, sy, sz])
                    for ax in range(3): p = s * (h - b); p = p.astype(float); p[ax] = s[ax] * h[ax]; P.append(p); N.append(s / 3**.5)
                    F.append([k, k + 1, k + 2])
        P = np.array(P); uv = self.uv(tex, P[:, grain] if tex == "wood" else P[:, 0], P[:, (grain + 1) % 3] if tex == "wood" else P[:, 1])
        self.add(mat, P + c, N, uv, F, col)
    def poly(self, pts, depth=0, tex="paint", col="#ffffff", mat="kit", holes=(), z=0, back=True, uvmap=None, edge=None):
        """flat outline in x/y at depth z, front towards -z; depth > 0 gives a plate from z to z + depth"""
        rings = [np.asarray(pts, float)] + [np.asarray(h, float) for h in holes]; V2 = np.concatenate(rings); ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
        F = earcut.triangulate_float64(V2, ends).reshape(-1, 3).astype(np.int64); n = len(V2)
        uv = uvmap(V2) if uvmap else self.uv(tex, V2[:, 0], -V2[:, 1])
        self.add(mat, np.column_stack([V2, np.full(n, z)]), np.tile([0, 0, -1], (n, 1)), uv, F.copy(), col)
        em, et, ec = edge or ("kit", tex, col)
        if back: self.add(em, np.column_stack([V2, np.full(n, z + depth)]), np.tile([0, 0, 1], (n, 1)), self.uv(et, V2[:, 0], -V2[:, 1]), F.copy(), ec)
        if depth > 0:
            for r in rings:
                cw = 1 if np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]) > 0 else -1
                if r is not rings[0]: cw = -cw
                P, N, U, Vv, Fs = [], [], [], [], []; s = 0; m = len(r); smooth = m > 14
                e = np.roll(r, -1, 0) - r; nn = np.stack([e[:, 1], -e[:, 0]], 1) * cw; nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-12
                for i in range(m):
                    j = (i + 1) % m; na, nb = (nn[i] + nn[i - 1], nn[i] + nn[j]) if smooth else (nn[i], nn[i]); L = np.linalg.norm(e[i]); k = len(P)
                    P += [[*r[i], z], [*r[j], z], [*r[j], z + depth], [*r[i], z + depth]]; N += [[*na, 0], [*nb, 0], [*nb, 0], [*na, 0]]; U += [s, s + L, s + L, s]; Vv += [0, 0, depth, depth]; s += L; Fs += [[k, k + 1, k + 2], [k, k + 2, k + 3]]
                N = np.array(N); N /= np.linalg.norm(N, axis=1, keepdims=True); self.add(em, P, N, self.uv(et, U, Vv), Fs, ec)
    def picture(self, cell, x, y, w, h, z=0, atlas="prints", col="#ffffff", inset=1.5):
        """a panel of the picture atlas, centre x/y, front towards -z (seen from the front, +x is on the left)"""
        cx, cy, cw, ch = (PRINTS if atlas == "prints" else CUT)[cell]; i = inset
        uv = np.array([[cx + cw - i, cy + ch - i], [cx + i, cy + ch - i], [cx + i, cy + i], [cx + cw - i, cy + i]]) / SIZE
        P = [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]]
        self.add(atlas, P, np.tile([0, 0, -1], (4, 1)), uv, [[0, 1, 2], [0, 2, 3]], col)
    def ground(self, cell, w, d, y=.004):
        """flat decal on the ground, centre at the origin, picture top towards -z"""
        x, yy, cw, ch = DECALS[cell]; i = 1; uv = np.array([(x + i, yy + i), (x + cw - i, yy + i), (x + cw - i, yy + ch - i), (x + i, yy + ch - i)]) / SIZE
        self.add("decal", [(-w / 2, y, -d / 2), (w / 2, y, -d / 2), (w / 2, y, d / 2), (-w / 2, y, d / 2)], [(0, 1, 0)] * 4, uv, [[0, 1, 2], [0, 2, 3]], "#ffffff")
    def cross(self, cell, w, h, n=2, y=0, col="#ffffff"):
        """upright crossed cut-out pictures (weeds, flowers), lit from above"""
        x, yy, cw, ch = CUT[cell]; i = 2; uv = np.array([(x + i, yy + ch - i), (x + cw - i, yy + ch - i), (x + cw - i, yy + i), (x + i, yy + i)]) / SIZE
        for k in range(n):
            with self.at(ay=k * 180 / n + 20): self.add("cutout", [(-w / 2, y, 0), (w / 2, y, 0), (w / 2, y + h, 0), (-w / 2, y + h, 0)], [(0, .95, -.31)] * 4, uv, [[0, 1, 2], [0, 2, 3]], col); self.add("cutout", [(-w / 2, y, 0), (w / 2, y, 0), (w / 2, y + h, 0), (-w / 2, y + h, 0)], [(0, .95, .31)] * 4, uv, [[0, 1, 2], [0, 2, 3]], col)
    def disc(self, x, y, z, r, seg=14, col="#ffffff", mat="glow", face=-1):
        t = np.arange(seg) * 2 * np.pi / seg; P = np.stack([x + np.cos(t) * r, y + np.sin(t) * r, np.full(seg, z)], 1)
        self.add(mat, P, np.tile([0, 0, face], (seg, 1)), np.zeros((seg, 2)), [[0, i, i + 1] for i in range(1, seg - 1)], col)

    # -- output
    def merged(self, mat):
        P, N, U, F, C = [], [], [], [], []; b = 0
        for p, n, u, f, c in self.parts[mat]: P.append(p); N.append(n); U.append(u); C.append(c); F.append(f + b); b += len(p)
        return [np.concatenate(x) for x in (P, N, U, F, C)]
    def tris(self): return int(sum(len(x[3]) for v in self.parts.values() for x in v))
    def bounds(self):
        P = np.concatenate([x[0] for v in self.parts.values() for x in v]); return P.min(0), P.max(0)

def write_glb(mesh, path, name, dirt=True, texdir="../textures/"):
    """dirt: vertex colours get darker and browner towards the ground and on undersides"""
    js = {"asset": {"version": "2.0", "generator": "street kit", "copyright": "see CREDITS.txt"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"name": name, "mesh": 0}],
          "meshes": [{"name": name, "primitives": []}], "materials": [], "accessors": [], "bufferViews": [], "buffers": [], "textures": [], "images": [], "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]}
    blob = bytearray()
    def acc(arr, ctype, typ, target, norm=False, mm=False):
        while len(blob) % 4: blob.append(0)
        o = len(blob); blob.extend(arr.tobytes()); js["bufferViews"].append({"buffer": 0, "byteOffset": o, "byteLength": arr.nbytes, "target": target})
        a = {"bufferView": len(js["bufferViews"]) - 1, "componentType": ctype, "count": len(arr), "type": typ}
        if norm: a["normalized"] = True
        if mm: a["min"], a["max"] = arr.min(0).tolist(), arr.max(0).tolist()
        js["accessors"].append(a); return len(js["accessors"]) - 1
    for mat in [m for m in MATS if m in mesh.parts]:
        P, N, U, F, C = mesh.merged(mat); C = C.copy()
        if mat in ("kit", "signs", "prints") and dirt:
            y = P[:, 1]; k = np.clip(1 - y / .45, 0, 1) ** 1.6 * .45; u = np.clip(-N[:, 1], 0, 1) * .22
            C = C * (1 - np.maximum(k, u))[:, None] + np.array([.055, .043, .030]) * (k * .9)[:, None]
        # weld equal corners
        key = np.round(np.column_stack([P * 1e4, N * 200, U * 4096, C * 255])).astype(np.int64); _, ix, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        P, N, U, C, F = P[ix], N[ix], U[ix], C[ix], inv.reshape(-1)[F]
        n8 = np.zeros((len(N), 4), np.int8); n8[:, :3] = np.round(N / np.linalg.norm(N, axis=1, keepdims=True) * 127)
        c8 = np.full((len(C), 4), 255, np.uint8); c8[:, :3] = np.clip(np.round(C * 255), 0, 255)
        at = {"POSITION": acc(P.astype("<f4"), 5126, "VEC3", 34962, mm=True)}
        # normals as bytes need KHR_mesh_quantization; floats keep the file plain glTF
        at["NORMAL"] = acc((N / np.linalg.norm(N, axis=1, keepdims=True)).astype("<f4"), 5126, "VEC3", 34962)
        if mat not in ("glass", "glow"): at["TEXCOORD_0"] = acc(np.round(np.clip(U, 0, 1) * 65535).astype("<u2"), 5123, "VEC2", 34962, True)
        at["COLOR_0"] = acc(c8, 5121, "VEC4", 34962, True)
        ind = acc(F.reshape(-1).astype("<u2" if len(P) < 65536 else "<u4"), 5123 if len(P) < 65536 else 5125, "SCALAR", 34963)
        m = json.loads(json.dumps(MATS[mat])); m["name"] = "street-" + mat; base = len(js["textures"])
        for t in TEX[mat]: js["images"].append({"uri": texdir + t}); js["textures"].append({"source": len(js["images"]) - 1, "sampler": 0})
        for q in (m["pbrMetallicRoughness"].get("baseColorTexture"), m["pbrMetallicRoughness"].get("metallicRoughnessTexture"), m.get("normalTexture"), m.get("occlusionTexture")):
            if q: q["index"] += base
        js["materials"].append(m); js["meshes"][0]["primitives"].append({"attributes": at, "indices": ind, "material": len(js["materials"]) - 1})
    for k in ("textures", "images"):
        if not js[k]: del js[k]
    if "textures" not in js: del js["samplers"]
    while len(blob) % 4: blob.append(0)
    js["buffers"] = [{"byteLength": len(blob)}]; j = json.dumps(js, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(j) + len(blob)) + struct.pack("<I4s", len(j), b"JSON") + j + struct.pack("<I4s", len(blob), b"BIN\0") + bytes(blob))
