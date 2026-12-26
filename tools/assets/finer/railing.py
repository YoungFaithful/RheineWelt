"""Cast-iron park railing: turned posts, three round rails, and a sheet of upright bars for the higher sort.
  blender -b --python tools/assets/finer/railing.py      -> public/models/finer/railing.glb
A rail panel runs from x = 0 to 2 at y = 0 … 1; a post stands on its own at 0 and reaches 0.22 m into the ground."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

clear()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../public/models/finer/railing.glb')
GREEN, WORN, RUST, DIRT = (0.012, 0.050, 0.030), (0.045, 0.092, 0.066), (0.105, 0.040, 0.016), (0.030, 0.032, 0.022)
mix = lambda a, b, t: tuple(x + (y - x) * max(0, min(1, t)) for x, y in zip(a, b))


def worn(joints=(), foot=True):
    """Dark green paint: chalky where rain and hands wear it, rust at joints, dirt at the foot."""
    def at(p, n):
        c = mix(GREEN, WORN, 0.55 * max(0, n[1]) + 0.35 * max(0, rough(p, 5.0, 3)))
        rust = max(0, rough(p, 17.0, 9) - 0.22) * 1.6
        for j in joints:
            rust += 0.45 * max(0, 1 - abs(p[1] - j) / 0.035) * max(0, 0.5 + rough(p, 23.0, 1))
        if foot:
            rust += 0.4 * max(0, 1 - max(0, p[1]) / 0.12) * max(0, 0.25 + rough(p, 14.0, 5))
            c = mix(c, DIRT, 0.7 * max(0, 1 - p[1] / 0.2))
        return mix(c, RUST, rust)
    return at


RAILS = [(0.90, 0.024), (0.57, 0.017), (0.24, 0.017)]
post = [(0.075, -0.22), (0.075, 0.018), (0.068, 0.034), (0.052, 0.045), (0.050, 0.10), (0.056, 0.112), (0.056, 0.128), (0.040, 0.145), (0.033, 0.20)]
for y, r in reversed(RAILS):  # a boss where each rail goes through
    post += [(0.032, y - 0.052), (0.043, y - 0.036), (0.047, y), (0.043, y + 0.036), (0.031, y + 0.052)]
post += [(0.031, 0.975), (0.046, 0.985), (0.046, 1.0), (0.026, 1.012), (0.024, 1.028), (0.043, 1.052), (0.047, 1.075), (0.040, 1.10), (0.020, 1.118), (0, 1.122)]
parts = [Part('post.near').put(lathe(post, 12), worn([y for y, _ in RAILS]), angle=50, part=None)]
parts.append(Part('post.far').put(lathe([(0.055, -0.1), (0.036, 0.15), (0.034, 1.0), (0.045, 1.07), (0, 1.12)], 4), GREEN, angle=30, part=None))
# broad foot plate, square, set in the ground so that it holds on a slope
parts[0].put(box((0.17, 0.14, 0.17), (0, -0.056, 0), 0.006, 1), worn(), part=None)

rails, far = Part('rails.near'), Part('rails.far')
for y, r in RAILS:
    n = 8
    rails.put(tube([(2 * i / n, y, 0) for i in range(n + 1)], r, 8), worn([], False), angle=60, part=None)
    far.put(tube([(0, y, 0), (2, y, 0)], r * 1.1, 4), GREEN, angle=30, part=None)
bars, bars_far = Part('bars.near'), Part('bars.far')
for y, r in [(0.90, 0.024), (0.12, 0.018)]:
    bars.put(tube([(2 * i / 8, y, 0) for i in range(9)], r, 8), worn([], False), angle=60, part=None)
    bars_far.put(tube([(0, y, 0), (2, y, 0)], r * 1.1, 4), GREEN, angle=30, part=None)
for i in range(15):
    x = (i + 0.5) * 2 / 15
    bars.put(tube([(x, 0.12, 0), (x, 0.51, 0), (x, 0.90, 0)], 0.0085, 6), worn([0.135, 0.885], False), angle=60, part=None)
for i in range(8):
    x = (i + 0.5) / 4
    bars_far.raw([(x - 0.014, 0.12, 0), (x + 0.014, 0.12, 0), (x + 0.014, 0.9, 0), (x - 0.014, 0.9, 0)], (0, 0, 1), GREEN, [(0, 0)] * 4, [(0, 0, 0)] * 4)
export(OUT, parts + [rails, far, bars, bars_far])
