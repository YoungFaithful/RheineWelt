#!/bin/sh
# Hand-over of a baked part: only what the game reads, with FILES.txt (sha256, path) and BASE.txt (what of the base worlds it needs unchanged).
#   pack.sh <part> <out folder> <base world> [<base world> ...]
set -eu
[ $# -ge 3 ] || { echo "usage: pack.sh <part> <out folder> <base world> [<base world> ...]" >&2; exit 2; }
P=$1; O=$2; shift 2
for w in "$P" "$@"; do [ ! "$O" -ef "$w" ] || { echo "$O is an input too: nothing written or removed" >&2; exit 1; }; done
# only a package of this script has both files
[ ! -e "$O" ] || [ -f "$O/BASE.txt" -a -f "$O/FILES.txt" ] || { echo "$O exists and is no package: nothing written or removed. Name a new folder, or remove it by hand first" >&2; exit 1; }
rm -rf "$O"; mkdir -p "$O"
for d in tiles bridges roadside structures weeds graffiti overview houses roads barriers; do [ ! -d "$P/$d" ] || cp -R "$P/$d" "$O/$d"; done
if [ -L "$O/houses/kit" ]; then rm "$O/houses/kit"; cp -RL "$P/houses/kit" "$O/houses/kit"; fi  # the files, not the link: mix_world.py compares them
[ -d "$O/houses/kit" ] || { echo "no houses/kit in $P: it could not be joined"; exit 1; }
cp "$P/manifest.json" "$P/alignment.json" "$O/"
python3 - "$O" "$@" <<'EOF'
import hashlib, json, sys
from pathlib import Path
out, bases = Path(sys.argv[1]), [Path(p) for p in sys.argv[2:]]
sha = lambda f: hashlib.sha256(f.read_bytes()).hexdigest()
m = json.loads((out / "manifest.json").read_text())
own = {t["id"] for t in m["tiles"]}
rows, need = [], []
for w in bases:
    ids = {t["id"] for t in json.loads((w / "manifest.json").read_text())["tiles"]}
    if own & ids:
        sys.exit(f"{w} has squares of this part: {sorted(own & ids)}")
    for t in sorted(ids):  # the neighbours whose ground and roads the part was fitted to
        a, b = map(int, t.split("_"))
        if any(f"{a + i}_{b + j}" in own for i in (-1, 0, 1) for j in (-1, 0, 1)):
            need += [f"{sha(f)}  {w.name}/{f.relative_to(w)}" for f in (w / "tiles" / t / "height.bin", w / "roads" / t / "collision.bin") if f.exists()]
files = sorted(f for f in out.rglob("*") if f.is_file())
(out / "FILES.txt").write_text(f"# baked by {m.get('motorwayBuild')}: serve only with code that contains this commit\n" + "".join(f"{sha(f)}  {f.relative_to(out)}\n" for f in files))
(out / "BASE.txt").write_text("# read, not changed\n" + "\n".join(need) + "\n")
print(len(files), "files,", round(sum(f.stat().st_size for f in files) / 1e6, 1), "MB,", len(own), "new squares, fitted to", len(need), "base files, baked by", m.get("motorwayBuild"))
EOF
