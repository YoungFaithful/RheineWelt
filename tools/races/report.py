"""The figures of docs/race-candidates.md of the region between its two marks, from the list and the report of the last search.

    python3 tools/races/report.py <work folder>/report.json
"""
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from region import region_dir  # noqa: E402

DOC = region_dir(ROOT) / "docs/race-candidates.md"
courses = json.loads((region_dir(ROOT) / "content/races/candidates.json").read_text())
r = json.loads(Path(sys.argv[1]).read_text())
KINDS = ["sprint", "circuit", "checkpoint", "speedtrap", "duel", "drift"]

out = [f"{len(courses)} courses: " + ", ".join(f"{n} {k}" for k, n in Counter(c["size"] for c in courses).most_common()) + f". {sum(not c['reach'] for c in courses)} cannot be reached by road from the palace forecourt.", ""]
out += ["| District (of the start) | " + " | ".join(KINDS) + " | all | wide |", "|---" * (len(KINDS) + 3) + "|"]
for d in sorted({c["district"] for c in courses}):
    own = [c for c in courses if c["district"] == d]
    out.append(f"| {d} | " + " | ".join(str(sum(c["kind"] == k for c in own) or "") for k in KINDS) + f" | {len(own)} | {sum(c['size'] == 'wide' for c in own) or ''} |")
out.append("| **all** | " + " | ".join(f"**{sum(c['kind'] == k for c in courses)}**" for k in KINDS) + f" | **{len(courses)}** | **{sum(c['size'] == 'wide' for c in courses)}** |")

out += ["", "Districts with fewer than two wide courses, main roads in km:", "", "| District | wide courses | main roads | usable | wide | not usable because of |", "|---|---|---|---|---|---|"]
for q, v in sorted((r.get("quarterRoads") or {}).items()):
    n = sum(c["district"] == q and c["size"] == "wide" for c in courses)
    if n < 2:
        why = ", ".join(f"{k} {m / 1000:.1f}" for k, m in sorted(v["bad"].items(), key=lambda e: -e[1]) if m >= 50)
        out.append(f"| {q} | {n} | {v['main'] / 1000:.1f} | {v['usable'] / 1000:.1f} | {v['wide'] / 1000:.1f} | {why} |")

out += ["", "Courses that miss a rule and stay all the same:", ""]
out += [f"- `{c['id']}`: {c.get('misses') or '; '.join(c['failsIn'].values())}" for c in courses if c.get("misses") or c.get("failsIn")]
a, b = "<!-- figures -->", "<!-- /figures -->"
t = DOC.read_text()
DOC.write_text(t[: t.index(a) + len(a)] + "\n" + "\n".join(out) + "\n" + t[t.index(b):])
