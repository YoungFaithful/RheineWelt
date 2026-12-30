"""One line where two pieces of a street meet. The map draws a street as many short ways, and each way's lane line has its own distance
from its own edge: laid as they are, the next line begins beside the end of the last one (cycle_paths.py, issue #307).

  python3 tools/traffic/join_lines.py <traffic/cycle-paths.json>    joins the lanes of a file that is there already, in place
"""
import json
import math
import sys
from pathlib import Path

GAP = 3.5  # metres: a wider gap is the mouth of a street, there the line stays open
BESIDE = 1.3  # so far to the side the next line may begin
TURN = 0.7  # least cosine between the two directions
EASE = 8.0  # each line moves over to the joint within so many metres, at most half its length
STEP = 0.5
ROUND = 4.0  # the corner that is left at the joint is drawn round over so many metres on either side


def resampled(line):
    """Points at even steps of about STEP."""
    at = [0.0]
    for a, b in zip(line, line[1:]):
        at.append(at[-1] + math.dist(a, b))
    n = max(2, round(at[-1] / STEP))
    out, k = [], 0
    for i in range(n + 1):
        s = at[-1] * i / n
        while k < len(line) - 2 and at[k + 1] < s:
            k += 1
        f = (s - at[k]) / ((at[k + 1] - at[k]) or 1)
        out.append(tuple(p + (q - p) * f for p, q in zip(line[k], line[k + 1])))
    return out


def outward(line):
    """Direction in which a line leaves at its end, over the last three metres."""
    a = line[-1]
    b = next((p for p in reversed(line) if math.dist(p, a) > 3), line[0])
    d = math.dist(a, b) or 1
    return (a[0] - b[0]) / d, (a[1] - b[1]) / d


def eased(line, to):
    """The end of a line moved to `to`: the further back, the less, without a kink."""
    line = resampled(line)
    length = sum(map(math.dist, line, line[1:]))
    reach = min(EASE, length / 2)
    dx, dz = to[0] - line[-1][0], to[1] - line[-1][1]
    out, back = [], length
    for i, (x, z) in enumerate(line):
        if i:
            back -= math.dist(line[i - 1], line[i])
        t = max(0.0, 1 - max(back, 0) / reach)
        w = t * t * (3 - 2 * t)
        out.append((x + dx * w, z + dz * w))
    return out


def rounded(line, at):
    """The corner at `at` drawn round: points near it move towards the middle of their neighbours, the nearer the more."""
    line = resampled(line)
    pull = [max(0.0, 1 - math.dist(p, at) / ROUND) / 2 for p in line]
    for _ in range(40):
        line = [p if not 0 < i < len(line) - 1 else tuple(c + (((a + b) / 2) - c) * pull[i] for a, c, b in zip(line[i - 1], p, line[i + 1])) for i, p in enumerate(line)]
    return line


def thinned(line, off=0.015):
    """Without the points that lie on the way between their neighbours."""
    if len(line) < 3:
        return line
    (ax, az), (bx, bz) = line[0], line[-1]
    l = math.hypot(bx - ax, bz - az) or 1
    far, k = max((abs((bx - ax) * (z - az) - (bz - az) * (x - ax)) / l, i) for i, (x, z) in enumerate(line[1:-1], 1))
    return thinned(line[: k + 1], off)[:-1] + thinned(line[k:], off) if far > off else [line[0], line[-1]]


def joint(a, b):
    """Gap between the end of `a` and the begin of `b` if `b` goes on where `a` ends, else None."""
    d, g = outward(a), outward(b[::-1])
    w = b[0][0] - a[-1][0], b[0][1] - a[-1][1]
    along, across = w[0] * d[0] + w[1] * d[1], abs(w[1] * d[0] - w[0] * d[1])
    goes_on = -(d[0] * g[0] + d[1] * g[1]) > TURN
    return math.hypot(*w) if goes_on and -1 < along < GAP and across < BESIDE else None


def join_lanes(lanes):
    """The lanes with those that go on in one another made one; closest ends first, only lines of the same kind."""
    parts = [(dict(l), list(zip(l["line"][::2], l["line"][1::2]))) for l in lanes]
    while True:
        best = None
        for i, (p, a) in enumerate(parts):
            for k, (q, b) in enumerate(parts):
                if i == k or p["broken"] != q["broken"]:
                    continue
                for ra, rb in ((0, 0), (0, 1), (1, 0)):  # a way of the map may run against the other
                    u, v = a[::-1] if ra else a, b[::-1] if rb else b
                    gap = joint(u, v)
                    if gap is not None and (best is None or gap < best[0]):
                        best = gap, i, k, u, v
        if not best:
            break
        _, i, k, u, v = best
        m = (u[-1][0] + v[0][0]) / 2, (u[-1][1] + v[0][1]) / 2
        line = rounded(eased(u, m) + eased(v[::-1], m)[::-1][1:], m)
        first = parts[i][0]
        parts = [p for n, p in enumerate(parts) if n not in (i, k)] + [(first, line)]
    out = []
    for lane, line in parts:
        lane["line"] = [round(c, 2) for p in thinned(line) for c in p]
        out.append(lane)
    return sorted(out, key=lambda s: (s["way"], s["line"]))


if __name__ == "__main__":
    file = Path(sys.argv[1])
    text = file.read_text(encoding="utf-8")
    head, rest = text.split('"lanes": [\n', 1)
    lanes = join_lanes(json.loads(text)["lanes"])
    body = ",\n  ".join(json.dumps(s, separators=(",", ":")) for s in lanes)
    file.write_text(head + '"lanes": [\n  ' + body + "\n ]\n}\n", encoding="utf-8")
    print(len(lanes), "lanes")
