"""Garden shrubs as plants: stems from the ground, branches, twigs, and on the twigs small cards with a few leaves each.
  blender -b --python tools/assets/finer/shrubs.py      -> public/models/finer/shrubs.glb, shrub_leaves.webp
The leaves are modelled here one by one (outline, midrib, size in metres), laid out as twigs and pictured flat, without light,
into one sheet; no photograph. Four plants of each kind from different seeds. Names `<kind>_<n>.<level>.<bark|leaf>`:
bark = wood, soil at the foot and the dark inside of evergreens; leaf = the cards, left out in winter where the kind is bare."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
import numpy as np

clear()
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../../public/models/finer/shrubs.glb')
SHEET = os.path.join(HERE, '../../../public/models/finer/shrub_leaves.webp')
V = Vector
unit = lambda v: v.normalized() if v.length > 1e-9 else V((0, 1, 0))

# leaf: length, width (m), where it is widest, point; twig: leaves near / dense, how they sit; card: metres across near / dense
KINDS = {
    'forsythia': dict(leaf=(.085, .026, .45, 1.3), sit='pairs', card=(.22, .42), n=(13, 78), green=(.155, .235, .050), rib=1.25,
                      wood=(.36, .27, .14), high=2.0, wide=1.05, stems=11, lean=.42, arch=.38, cards=760, bare=True),
    'lilac': dict(leaf=(.085, .062, .30, 1.5), sit='pairs', card=(.26, .46), n=(10, 54), green=(.100, .185, .060), rib=1.3,
                  wood=(.25, .22, .18), high=2.7, wide=1.05, stems=7, lean=.24, arch=.10, cards=900, bare=True),
    'dogwood': dict(leaf=(.080, .045, .42, 1.4), sit='pairs', card=(.24, .44), n=(11, 62), green=(.125, .215, .060), rib=1.35,
                    wood=(.42, .055, .035), high=1.9, wide=1.0, stems=16, lean=.36, arch=.16, cards=700, bare=True),
    'rhododendron': dict(leaf=(.115, .036, .50, 1.1), sit='rosette', card=(.25, .46), n=(10, 60), green=(.040, .088, .030), rib=1.7,
                         wood=(.20, .16, .12), high=1.55, wide=1.05, stems=7, lean=.62, arch=.05, cards=860, core=.44, bare=False),
    'laurel': dict(leaf=(.115, .044, .50, 1.2), sit='turns', card=(.27, .48), n=(11, 62), green=(.075, .165, .032), rib=1.35,
                   wood=(.18, .17, .10), high=1.9, wide=.95, stems=8, lean=.34, arch=.06, cards=900, core=.48, bare=False),
    'box': dict(leaf=(.021, .012, .50, .9), sit='turns', card=(.095, .20), n=(30, 170), green=(.080, .150, .030), rib=1.15,
                wood=(.20, .18, .12), high=.95, wide=.47, stems=9, lean=.50, arch=0, cards=1050, core=.80, ball=True, bare=False),
    'yew': dict(leaf=(.028, .0036, .50, 1.0), sit='comb', card=(.17, .32), n=(52, 380), green=(.034, .075, .022), rib=1.1,
                wood=(.24, .13, .09), high=1.9, wide=.85, stems=8, lean=.30, arch=.04, cards=1250, core=.46, bare=False),
    'thuja': dict(leaf=(.040, .0075, .55, .8), sit='fan', card=(.20, .36), n=(56, 330), green=(.060, .120, .034), rib=1.05,
                  wood=(.26, .16, .10), high=2.3, wide=.46, stems=4, lean=.08, arch=0, cards=860, core=.72, cone=True, bare=False),
}
ORDER = list(KINDS)
CELL = 0.25                                              # four by four; two upper rows a few leaves, two lower rows whole boughs


# ---------------------------------------------------------------- the leaf sheet
def leaf_at(b, layer, x, y, a, size, spec, tone, z, shade=False):
    """One leaf from its stalk at (x, y) along direction a, pointed, a lighter midrib, darker towards the stalk; under it its own shade."""
    if not shade:
        leaf_at(b, layer, x, y, a, size * 1.05, spec, .34, z - .0003, True)
    long, wide, belly, point = spec['leaf']
    long, wide = long * size, wide * size * (1.10 if shade else 1)
    ca, sa = math.cos(a), math.sin(a)
    outline = []
    for k in range(9):
        t = k / 8
        w = math.sin(math.pi * t ** (math.log(.5) / math.log(belly))) ** (.85 if t < belly else point) if 0 < t < 1 else 0
        outline.append((t * long, w * wide / 2))
    put = lambda u, v, c: (b.verts.new((x + ca * u - sa * v, y + sa * u + ca * v, z)), c)
    g = spec['green']
    for k in range(8):
        (u0, w0), (u1, w1) = outline[k], outline[k + 1]
        for s in (1, -1):
            t = (u0 + u1) / 2 / long
            c = [q * tone * (.72 + .36 * t) * (1.07 if s > 0 else .93) for q in g]
            q = [put(u0, 0, c), put(u1, 0, c), put(u1, s * w1, c), put(u0, s * w0, c)]
            pts = [q[0], q[1], q[2], q[3]] if s > 0 else [q[0], q[3], q[2], q[1]]
            f = b.faces.new([p for p, _ in pts])
            for loop in f.loops:
                loop[layer] = (*c, 1)
    if wide > .008 and not shade:
        r = max(.0007, wide * .022)
        f = b.faces.new([b.verts.new((x + ca * u - sa * v, y + sa * u + ca * v, z + .0004)) for u, v in ((0, -r), (long * .93, 0), (0, r))])
        for loop in f.loops:
            loop[layer] = (*[min(1, q * spec['rib'] * 1.5 * tone + .012) for q in g], 1)


def line(b, layer, x0, y0, x1, y1, w0, w1, colour, z):
    n = V((-(y1 - y0), x1 - x0, 0)).normalized()
    f = b.faces.new([b.verts.new(q) for q in ((x0 - n.x * w0, y0 - n.y * w0, z), (x1 - n.x * w1, y1 - n.y * w1, z), (x1 + n.x * w1, y1 + n.y * w1, z), (x0 + n.x * w0, y0 + n.y * w0, z))])
    for loop in f.loops:
        loop[layer] = (*colour, 1)


def sprig(b, layer, r, spec, cx, y0, reach, across, count):
    """A twig that grows up from (cx, y0), its leaves as the kind carries them."""
    wood = tuple(q * .8 for q in spec['wood'])
    bend = r.uniform(-.25, .25)
    spine = lambda t: (cx + across * bend * t * t, y0 + reach * t)
    long = spec['leaf'][0]
    main = max(1, count)
    for k in range(5):
        (xa, ya), (xb, yb) = spine(k / 6), spine((k + 1) / 6)
        line(b, layer, xa, ya, xb, yb, .0016, .0012, wood, 0)
    sit = spec['sit']
    for k in range(main):
        t = .06 + .92 * (k + .5) / main
        x, y = spine(t)
        s = 1 if k % 2 else -1
        tone, size = r.uniform(.62, 1.34), r.uniform(.72, 1.08) * (1 - .25 * t * (sit != 'rosette'))
        if sit == 'rosette':                                  # a whorl round the end of the twig
            x, y = spine(.42)
            a = math.pi / 2 + (k - (main - 1) / 2) * (4.6 / main) + r.uniform(-.12, .12)
        elif sit == 'comb':
            a = math.pi / 2 + s * r.uniform(.85, 1.15)
        elif sit == 'fan':
            a = math.pi / 2 + s * r.uniform(.25, .75)
        else:
            a = math.pi / 2 + s * (r.uniform(.55, 1.15) * (1 - .5 * t)) + bend
        leaf_at(b, layer, x, y, a, size, spec, tone, .001 + .0006 * k)


def draw_sheet():
    s = bpy.context.scene
    m, b = bpy.data.meshes.new('sheet'), bmesh.new()
    layer = b.loops.layers.float_color.new('c')
    for i, (kind, spec) in enumerate(KINDS.items()):
        for dense in (0, 1):
            r, unit_ = rng(100 + i * 7 + dense), 1 / spec['card'][dense]        # metres to cells
            part = bmesh.new()
            pl = part.loops.layers.float_color.new('c')
            w = spec['card'][dense]
            if not dense:
                sprig(part, pl, r, spec, w / 2, 0, w * (.80 if spec['sit'] != 'rosette' else .9), w * .5, spec['n'][0])
                if spec['sit'] in ('comb', 'fan', 'turns') and spec['leaf'][0] < .06:   # small leaves: side twigs as well
                    for side, y in ((-1, .10), (1, .22), (-1, .38), (1, .52)):
                        sub = bmesh.new()
                        sl = sub.loops.layers.float_color.new('c')
                        sprig(sub, sl, r, spec, 0, 0, w * .42, w * .2, spec['n'][0] // 2)
                        merge(part, pl, sub, sl, side * .85, w / 2, w * y, .002 * (1 + y))
            else:
                k = 9 if spec['leaf'][0] > .05 else 13
                line(part, pl, w / 2, 0, w / 2, w * .8, .0018, .0010, tuple(q * .7 for q in spec['wood']), 0)
                for j in range(k):
                    t = j / (k - 1)
                    sub = bmesh.new()
                    sl = sub.loops.layers.float_color.new('c')
                    sprig(sub, sl, r, spec, 0, 0, w * .46 * (1 - .25 * t), w * .3, max(4, spec['n'][1] // k + 1))
                    merge(part, pl, sub, sl, (0 if j == k - 1 else (1 if j % 2 else -1) * (1.15 - .6 * t)), w / 2, w * (.04 + .50 * t), .03 * j / k)
            col, row = i % 4, i // 4 + 2 * dense
            merge(b, layer, part, pl, 0, (col + .5) * CELL, 1 - (row + 1) * CELL + .010, .1 * dense, unit_ * CELL * .92, w / 2)
    b.to_mesh(m)
    b.free()
    o = bpy.data.objects.new('sheet', m)
    s.collection.objects.link(o)
    mat = bpy.data.materials.new('flat')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    c, e, out = nt.nodes.new('ShaderNodeVertexColor'), nt.nodes.new('ShaderNodeEmission'), nt.nodes.new('ShaderNodeOutputMaterial')
    c.layer_name = 'c'
    nt.links.new(c.outputs[0], e.inputs[0])
    nt.links.new(e.outputs[0], out.inputs[0])
    m.materials.append(mat)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type, cam.data.ortho_scale = 'ORTHO', 1
    cam.location = (.5, .5, 5)
    s.collection.objects.link(cam)
    s.camera = cam
    engines = [e.identifier for e in type(s.render).bl_rna.properties['engine'].enum_items]
    s.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in engines else 'BLENDER_EEVEE_NEXT'
    s.render.resolution_x = s.render.resolution_y = 1024
    s.render.film_transparent = True
    s.view_settings.view_transform = 'Standard'
    s.render.image_settings.file_format, s.render.image_settings.color_mode = 'PNG', 'RGBA'
    raw = os.path.join(bpy.app.tempdir, 'sheet.png')
    s.render.filepath = raw
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(raw)
    px = np.array(im.pixels[:], dtype=np.float32).reshape(1024, 1024, 4)
    # colour runs on under the clear part, so that no rim of another colour shows at the edges
    solid = px[..., 3] > .5
    rgb, have = np.where(solid[..., None], px[..., :3], 0), solid.astype(np.float32)
    for _ in range(12):
        s_, h_ = np.zeros_like(rgb), np.zeros_like(have)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            s_ += np.roll(rgb * have[..., None], (dy, dx), (0, 1))
            h_ += np.roll(have, (dy, dx), (0, 1))
        new = (have == 0) & (h_ > 0)
        rgb[new] = s_[new] / h_[new][:, None]
        have[new] = 1
    for col in range(4):
        for row in range(4):
            q = np.s_[row * 256:(row + 1) * 256, col * 256:(col + 1) * 256]
            mean = px[q][solid[q]][:, :3].mean(0)
            rgb[q][have[q] == 0] = mean
    out_ = bpy.data.images.new('leaves', 1024, 1024, alpha=True)
    out_.alpha_mode = 'CHANNEL_PACKED'
    out_.pixels = np.dstack([rgb, px[..., 3]]).ravel()
    out_.filepath_raw, out_.file_format = SHEET, 'WEBP'
    out_.save(filepath=SHEET, quality=92)
    for x in (o, cam):
        bpy.data.objects.remove(x)
    for col in range(4):
        print('  sheet cover', [round(float(solid[(3 - row) * 256:(4 - row) * 256, col * 256:(col + 1) * 256].mean()), 2) for row in range(4)])


def merge(into, il, part, pl, turn, x, y, z, scale=1.0, mid=0.0):
    ct, st = math.cos(turn), math.sin(turn)
    new = {v: into.verts.new((x + ((v.co.x - mid) * ct + v.co.y * st) * scale, y + (-(v.co.x - mid) * st + v.co.y * ct) * scale, z + v.co.z * .1)) for v in part.verts}
    for f in part.faces:
        g = into.faces.new([new[v] for v in f.verts])
        for a, q in zip(g.loops, f.loops):
            a[il] = q[pl]
    part.free()


# ---------------------------------------------------------------- the plants
def rod(part, pts, r0, r1, sides, colour, high):
    """A bough along points; with two sides a flat sliver, for twigs."""
    rings = []
    for i, p in enumerate(pts):
        d = unit(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
        a = unit(d.cross(V((.31, .2, .93)) if abs(d.z) < .8 else V((1, 0, 0))))
        c = d.cross(a)
        w = r0 + (r1 - r0) * i / (len(pts) - 1)
        rings.append([(p + (a * math.cos(math.tau * k / sides) + c * math.sin(math.tau * k / sides)) * w, a * math.cos(math.tau * k / sides) + c * math.sin(math.tau * k / sides)) for k in range(sides)])
    base = len(part.v)
    for i, ring_ in enumerate(rings):
        for k in range(sides + (sides > 2)):
            p, n = ring_[k % sides]
            y = max(0, p.y / high)
            tone = (.55 + .45 * min(1, y * 2)) * (1 + .18 * rough(tuple(p), 9))
            part.v.append(B(p))
            part.nor.append(B(n))
            part.col.append((*[min(1, q * tone) for q in colour], 1))
            part.uv.append((k / sides, p.y * 1.5))
            part.wind.append((min(1, .55 * y ** 1.4), 0, 0))
    row = sides + (sides > 2)
    for i in range(len(pts) - 1):
        for k in range(sides if sides > 2 else 1):
            a, c = base + i * row + k, base + (i + 1) * row + k
            part.f.append((a, a + 1, c + 1, c))


def soil(part, r, rad, near):
    """A low bed of earth with bits of bark on it; its rim lies under the ground."""
    n, base = (18 if near else 9), len(part.v)
    rings = ((0, .035), (.55, .030), (.88, .012), (1.12, -.10)) if near else ((0, .03), (1.05, -.08))
    for i, (q, y) in enumerate(rings):
        for k in range(n):
            a = math.tau * k / n
            w = rad * q * (1 + .16 * math.sin(a * 2 + rad * 9) + .09 * math.sin(a * 5 + 2))
            h = y + (.010 * rough((math.cos(a) * q * 3, 0, math.sin(a) * q * 3), 2, rad * 7) if y > 0 else 0)
            t = r.uniform(.75, 1.2)
            part.v.append(B((w * math.cos(a), h, w * math.sin(a))))
            part.nor.append(B(unit(V((math.cos(a) * .3 * q, 1, math.sin(a) * .3 * q)))))
            part.col.append((.085 * t, .058 * t, .036 * t, 1))
            part.uv.append((w * math.cos(a) * 3, w * math.sin(a) * 3))
            part.wind.append((0, 0, 0))
        if i:
            for k in range(n):
                a, b_ = base + (i - 1) * n + k, base + (i - 1) * n + (k + 1) % n
                part.f.append((a, b_, b_ + n, a + n))
    if near:
        for _ in range(26):
            a, d, t, w = r.uniform(0, math.tau), rad * .95 * math.sqrt(r.random()), r.uniform(0, math.tau), r.uniform(.010, .026)
            c = V((d * math.cos(a), .038 - .012 * (d / rad) ** 2, d * math.sin(a)))
            u, v = V((math.cos(t), r.uniform(-.2, .3), math.sin(t))) * w, V((-math.sin(t), r.uniform(-.2, .2), math.cos(t))) * w * .45
            g, i0 = r.uniform(.6, 1.7), len(part.v)
            for q in (c - u - v, c - u + v, c + u + v, c + u - v):
                part.v.append(B(q))
                part.nor.append(B((0, 1, 0)))
                part.col.append((.12 * g, .075 * g, .042 * g, 1))
                part.uv.append((q.x * 3, q.z * 3))
                part.wind.append((0, 0, 0))
            part.f.append((i0, i0 + 1, i0 + 2, i0 + 3))


def core(part, seed, spec, H, W, level):
    """What one sees between the leaves of an evergreen: its own dark."""
    k = spec['core']
    m, b = bpy.data.meshes.new('core'), bmesh.new()
    bmesh.ops.create_icosphere(b, subdivisions=(2, 1, 1)[level], radius=1)
    for v in b.verts:
        q = G(v.co)
        t = .5 + .5 * q[1]
        s = form(spec, t) if not spec.get('ball') else 1
        f = k * (1 + .22 * rough(q, 2.4, seed))
        y = (.5 + .5 * q[1] * (.93 if k < .75 else .97)) * H * (.90 if not spec.get('ball') else .98)
        v.co = B((q[0] * W * f * s, max(.02, y - (.06 if spec.get('ball') else 0) * (1 - k)), q[2] * W * f * s))
    b.to_mesh(m)
    b.free()
    part.put(m, tuple(q * .17 for q in spec['green']), None, None, angle=180, uvs=lambda q, n: (q[0] * 2, q[1] * 2))


def form(spec, t):
    """Half width of the outline at height t, 0 … 1."""
    if spec.get('cone'):
        return max(.05, (1 - t) ** .75 * (1 - .35 * max(0, .15 - t) / .15) * 1.05)
    return 1


def card(part, r, at, grow, normal, size, light, sway, cell, spin=None):
    """A leaf card whose lower edge sits on the twig at `at`."""
    grow = unit(grow)
    side = unit(grow.cross(V((r.uniform(-1, 1), r.uniform(-1, 1), r.uniform(-1, 1)))))
    a, b = at, at + grow * size
    w = side * size / 2
    col, row = cell
    u0, u1, v0, v1 = (col + .01) * CELL, (col + .99) * CELL, (row + .995) * CELL, (row + .02) * CELL
    if r.random() < .5:
        u0, u1 = u1, u0
    face = unit(grow.cross(side))
    n0 = unit(normal * .8 + face * (.35 if face.dot(normal) > 0 else -.35))
    c, ph = (light, light, light * r.uniform(.86, 1.02)), r.random()
    lo = tuple(q * .72 for q in c)
    part.raw([tuple(a - w), tuple(a + w), tuple(b + w), tuple(b - w)], [tuple(n0 - side * .25), tuple(n0 + side * .25), tuple(n0 + side * .25 + grow * .2), tuple(n0 - side * .25 + grow * .2)],
             [lo, lo, c, c], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], [(sway, .12, ph), (sway, .12, ph), (sway, .55, ph), (sway, .55, ph)])


def shrub(kind, number):
    spec, i = KINDS[kind], ORDER.index(kind)
    seed = 500 + i * 37 + number * 101
    r0 = rng(seed)
    H = spec['high'] * (.90, 1.04, .97, 1.10)[number]
    W = spec['wide'] * (1.05, .92, 1.10, .98)[number]
    oval, turn = r0.uniform(.84, 1), r0.uniform(0, math.tau)
    lumps = [(unit(V((r0.uniform(-1, 1), r0.uniform(-.2, 1), r0.uniform(-1, 1)))), r0.uniform(-.17, .20)) for _ in range(6)]

    def swell(q):
        """Free-growing shrubs are uneven: some sides reach out, some stay behind."""
        if spec.get('ball'):
            return 1 + .035 * rough(tuple(q), 2.2, seed)
        return 1 + sum(k * max(0, q.dot(d)) ** 4 for d, k in lumps) * (.45 if spec.get('cone') else 1) + .07 * rough(tuple(q), 2.0, seed)
    # the frame: stems from the foot, branches on them, twigs on those; the same for all levels
    r = rng(seed + 1)
    stems, branches, twigs = [], [], []
    n = spec['stems'] + (-1, 0, 1, 1)[number]
    for k in range(n):
        a = turn + math.tau * k * .618 + r.uniform(-.3, .3)
        out = V((math.cos(a), 0, math.sin(a) * oval))
        inner = (k + .5) / n
        lean = spec['lean'] * (.25 + 1.1 * inner) * r.uniform(.8, 1.15)
        tall = H * (1.0 - .42 * inner * min(1, spec['lean'] * 1.8)) * r.uniform(.88, 1.0)
        foot = out * r.uniform(.03, .10) * (.5 + inner) + V((0, -.05, 0))
        reach = W * min(1, lean * 1.75)
        pts = []
        for j in range(6):
            t = j / 5
            curve = spec['arch'] * max(0, t - .45) ** 2 * 3.0
            p = foot + out * (reach * (t ** .9) * (1 + curve * .5)) + V((0, tall * (t - curve * .25), 0))
            pts.append(p + V((r.uniform(-1, 1), 0, r.uniform(-1, 1))) * .022 * H * math.sin(math.pi * t))
        thick = (.0085 + .0045 * r.random()) * (H / 2) ** .7 * (1.5 if spec['stems'] < 9 else 1)
        stems.append((pts, thick))
        for j in range(5 if not spec.get('ball') else 4):
            t = .26 + .70 * (j + r.random() * .8) / 5
            q = min(4, int(t * 5))
            at = pts[q].lerp(pts[q + 1], t * 5 - q)
            b_ = a + r.uniform(-1.5, 1.5)
            d = unit(V((math.cos(b_), r.uniform(.35, 1.1), math.sin(b_))) + out * .35)
            long = (.18 + .26 * (1 - t)) * H * r.uniform(.6, 1.05) * (.55 if spec.get('cone') or spec.get('ball') else 1)
            e = at + d * long
            if spec.get('cone') or spec.get('ball'):                 # clipped: nothing reaches out of the outline
                e.y = min(e.y, H * .93)
                far_ = W * (form(spec, e.y / H) if spec.get('cone') else math.sqrt(max(.04, 1 - (2 * e.y / H - 1) ** 2))) * .80
                k_ = math.hypot(e.x, e.z)
                if k_ > far_:
                    e.x, e.z = e.x * far_ / k_, e.z * far_ / k_
            m = at.lerp(e, .5) + V((0, .06 * long, 0))
            branches.append(([at, m, e], thick * .48))
            for l in range(3):
                s = at.lerp(e, .38 + .28 * l)
                g = unit(d + V((r.uniform(-1, 1), r.uniform(-.2, .8), r.uniform(-1, 1))) * .75)
                twigs.append(([s, s + g * r.uniform(.10, .22) * min(1.2, H / 1.7) * (.35 if spec.get('cone') or spec.get('ball') else 1)], thick * .24))
    middle = V((0, H * (.5 if spec.get('ball') or spec.get('cone') else .55), 0))
    ends = [t[0][1] for t in twigs] + [b_[0][2] for b_ in branches] + [s[0][5] for s in stems]
    for level in range(3):
        wood, leaf = Part(f'{kind}_{number}.{level}.bark'), Part(f'{kind}_{number}.{level}.leaf')
        r = rng(seed + 2)
        soil(wood, r, max(.24, W * (.42 if not spec.get('ball') else .72)), level == 0)
        if 'core' in spec:
            core(wood, seed, spec, H, W, level)
        for pts, w in stems:
            rod(wood, pts if level == 0 else [pts[0], pts[2], pts[5]] if level == 1 else [pts[0], pts[3], pts[5]], w, w * .22, (5, 3, 2)[level], spec['wood'], H)
        if 'core' not in spec or level == 0:
            for pts, w in branches:
                rod(wood, pts if level == 0 else [pts[0], pts[2]], w * (1, 1.2, 1.6)[level], w * .45, 3 if level == 0 else 2, spec['wood'], H)
            for k, (pts, w) in enumerate(twigs):
                if level == 0 or (level == 1 and k % 2 == 0) or (level == 2 and k % 4 == 0):
                    rod(wood, pts, w * (1, 1.5, 2.4)[level], w * .4, 2, spec['wood'], H)
        # leaves: most on the twigs, for evergreens also all over the outside where many twigs end
        count = (spec['cards'], int(spec['cards'] * .30), int(spec['cards'] * .085))[level]
        size = (spec['card'][0], spec['card'][1], spec['card'][1] * 1.75)[level]
        cell = (i % 4, i // 4 + (0 if level == 0 else 2))
        shell = (.96 if spec.get('ball') or spec.get('cone') else .72) if 'core' in spec else 0
        for k in range(count):
            r = rng(seed * 1000 + k)
            if r.random() < shell:
                if spec.get('cone'):
                    t, a = r.random() ** 1.25, r.uniform(0, math.tau)
                    q = V((math.cos(a), .25, math.sin(a)))
                    f = form(spec, t) * swell(unit(q)) * r.uniform(.84, 1.0)
                    at = V((math.cos(a) * W * f, .05 + t * H * .95, math.sin(a) * W * f * oval))
                    out, grow = unit(q), unit(q * .55 + V((0, 1, 0)))
                    deep = f / max(.05, form(spec, t))
                else:
                    q = unit(V((r.gauss(0, 1), r.gauss(-.12 if not spec.get('ball') else 0, 1), r.gauss(0, 1))))
                    deep = r.uniform(.80, 1.0) if spec.get('ball') else 1 - .50 * r.random() ** 1.5
                    f = swell(q) * deep
                    high = H - middle.y
                    at = V((q.x * W * f, middle.y + q.y * (high if q.y > 0 else middle.y * .96) * f, q.z * W * f * oval))
                    out, grow = q, unit(q + V((r.uniform(-1, 1), r.uniform(.1, .9), r.uniform(-1, 1))) * .55)
                at = at - grow * size * (.62 if not spec.get('ball') else .72)
            else:
                e = ends[k % len(ends)]
                src = twigs[k % len(twigs)][0] if k % len(ends) < len(twigs) else [branches[k % len(branches)][0][1], e]
                at = src[0].lerp(src[1], r.uniform(.15, 1.0)) if src[1] is e or r.random() < .8 else e
                rel = at - middle
                deep = min(1, max(abs(rel.y) / (H * .5), V((rel.x, 0, rel.z)).length / W))
                out = unit(V((rel.x / W, rel.y / H * 1.2 + .15, rel.z / W)))
                grow = unit(src[1] - src[0]) + V((r.uniform(-1, 1), r.uniform(-.5, .8), r.uniform(-1, 1))) * .7
            at.y = max(at.y, .03)
            y = min(1.1, at.y / H)
            light = (.40 + .60 * max(0, min(1, (deep - .35) / .6))) * (.74 + .26 * min(1, y * 1.3)) * r.uniform(.86, 1.12)
            card(leaf, r, at, grow, out, size * r.uniform(.80, 1.15), min(1, light), min(1, .5 * y ** 1.4 + .04), cell)
        pack(wood)
        pack(leaf)
    print(f"    '{kind}_{number}': [{H:.2f}, {W:.2f}],")


PACK = []
pack = PACK.append
draw_sheet()
for kind in KINDS:
    for number in range(4):
        shrub(kind, number)
export_small(OUT, PACK)
