#!/usr/bin/env python3
"""Where the large folders outside the repository lie; the Python half of tools/paths.mjs (same rules, same result).

    from game_paths import GAME_DATA, GAME_RAW, GAME_WORLD, GAME_AREA_WORLD
    python3 tools/game_paths.py        # prints the table: name, folder, where the value came from

Each value is looked up in this order: the process environment, <repo>/.env.local, ~/.config/rheinewelt/paths.env,
the default inside the repository. GAME_PATHS_FILE=<file> is read instead of the two files. paths.example.env explains
the variables. AREA_HOME, AREA_WORLD, AREA_LIVE and BAKE_RAW are not among them: some bake tools behave differently as
soon as those exist, so they are given per run and never read from a file.
"""
import os
import re
from pathlib import Path

from region import REGION

ROOT = Path(__file__).resolve().parents[1]
DEFAULTS = {  # in this order: a value may name HOME and the variables above it
    "GAME_DATA": "data",  # working data of the bake tools: layers, landmarks, assets, full/ ...
    "GAME_RAW": "$GAME_DATA/raw",  # downloaded state files of the first square kilometre
    "GAME_WORLD": f"worlds/{REGION}/world",  # the baked centre, four tiles
    "GAME_AREA_WORLD": "data/world-full",  # the baked larger world
}


def _read(file):
    """NAME=value lines; an `export` in front, quotes around the value and lines starting with # are allowed."""
    out = {}
    for line in file.read_text(encoding="utf-8").splitlines():
        m = re.match(r"\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$", line)
        if m:
            out[m[1]] = m[2][1:-1] if re.fullmatch(r"\"[^\"]*\"|'[^']*'", m[2]) else m[2]
    return out


def resolve():
    """{name: (folder, where the value came from)}"""
    one = os.environ.get("GAME_PATHS_FILE")
    files = [Path(one)] if one else [f for f in (ROOT / ".env.local", Path.home() / ".config/rheinewelt/paths.env") if f.is_file()]
    sources = [("environment", os.environ), *((str(f), _read(f)) for f in files), ("default", DEFAULTS)]
    known, out = {"HOME": str(Path.home())}, {}

    def fill(m):
        name = m[1] or m[2]
        if name not in known:
            raise SystemExit(f"game paths: ${name} is not known here (HOME and the variables before this one are)")
        return known[name]

    for name in DEFAULTS:
        where, value = next((w, s[name]) for w, s in sources if s.get(name))
        value = re.sub(r"\$(?:\{(\w+)\}|(\w+))", fill, re.sub(r"^~(?=/|$)", "$HOME", value))
        known[name] = os.path.normpath(os.path.join(ROOT, value))
        out[name] = (Path(known[name]), where)
    return out


PATHS = resolve()
GAME_DATA, GAME_RAW, GAME_WORLD, GAME_AREA_WORLD = (folder for folder, _ in PATHS.values())

if __name__ == "__main__":
    for name, (folder, where) in PATHS.items():
        print(f"{name:<16} {folder}  ({where})")
