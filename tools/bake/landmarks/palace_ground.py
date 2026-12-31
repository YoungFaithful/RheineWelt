"""Ground round the terrace of Schloss Benrath, laid right where the published height grid cannot hold it.

The bake (schloss.py, `cx.pads`) wrote the height of the terrace floor into the 2 m grid. The wall runs between two grid points, so
the ground fell from floor to garden outside the wall: grey wedges at the corners, and pits where a point was put too low. Here
every point below the terrace and its three garden flights goes to the height of the garden beside it; terrace and flights
are solid by themselves. The entrance side stays: there the forecourt really rises to the floor.

  python3 tools/bake/landmarks/palace_ground.py public/world-full regions/<region>/content/ground/mend.json

Writes the list `heights` of its tile, [x, z, metres above sea], and leaves the rest of the file alone.
"""
import json
import math
import struct
import sys
from pathlib import Path

TILE, X0, Z0, N, STEP = "0_-2", 0, -1000, 251, 2
C, A = (98.6, -890.4), math.radians(1.97)  # as in schloss.py
# half sizes in the palace's own axes: the terrace, its two wings, the flights (schloss.py `terrace`)
BOXES = [(-24.95, 24.95, -15.3, 15.3), (-27.2, 27.2, -5.6, 5.6), (-19.6, 19.6, 13, 26.7), (-35.4, 35.4, -9.2, 9.2)]
NORTH = -13.3  # the forecourt rises to the floor up to here; one grid row behind the wall keeps its height, or a notch opens before it
ROUND = 3.0  # so far outside the bake moved points too, metres


def local(x, z):
    dx, dz = x - C[0], z - C[1]
    return dx * math.cos(A) + dz * math.sin(A), -dx * math.sin(A) + dz * math.cos(A)


def outside(u, v):
    """Metres to the nearest box, 0 inside."""
    return min(math.hypot(max(a - u, 0, u - b), max(c - v, 0, v - d)) for a, b, c, d in BOXES)


def main(world, out):
    raw = (Path(world) / "tiles" / TILE / "height.bin").read_bytes()
    h = struct.unpack(f"<{N * N}f", raw)
    pts = [(X0 + i * STEP, Z0 + j * STEP, h[j * N + i]) for j in range(N) for i in range(N)]
    near = [(x, z, y, *local(x, z)) for x, z, y in pts if abs(x - C[0]) < 60 and abs(z - C[1]) < 50]
    garden = [(u, v, y) for x, z, y, u, v in near if v > NORTH and ROUND < outside(u, v) < ROUND + 6]
    heights = []
    for x, z, y, u, v in near:
        if v < NORTH or outside(u, v) > ROUND:
            continue
        w = [(1 / ((u - a) ** 2 + (v - b) ** 2) ** 2, g) for a, b, g in garden]
        to = round(sum(k * g for k, g in w) / sum(k for k, _ in w), 2)
        if abs(to - y) > 0.05:
            heights.append([x, z, to])
    path = Path(out)
    data = json.loads(path.read_text())
    data["tiles"][TILE]["heights"] = heights
    text = json.dumps(data, indent=2, ensure_ascii=False)
    rows = ",\n        ".join(", ".join(json.dumps(p) for p in heights[k : k + 8]) for k in range(0, len(heights), 8))
    flat = json.dumps(heights, indent=2).replace("\n", "\n      ")
    path.write_text(text.replace(flat, f"[\n        {rows}\n      ]") + "\n")
    print(len(heights), "points", min(p[2] for p in heights), "to", max(p[2] for p in heights))


main(*sys.argv[1:])
