"""Shared by the full-area scripts: tile list, raw files, guards for disk and load. Not a script."""
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))  # bake.py, layers_common.py, osm_layer.py
sys.path.append(str(HERE.parents[1]))
from game_paths import GAME_AREA_WORLD, GAME_DATA, GAME_RAW  # noqa: E402
# AREA_HOME, AREA_WORLD: working data and world of another area (city.py); without them the four southern districts
FULL = Path(os.environ.get("AREA_HOME", GAME_DATA / "full"))
WORLD = Path(os.environ.get("AREA_WORLD", GAME_AREA_WORLD))
OWN_RAW = FULL / "raw"  # only what these scripts downloaded: the only place clean-up may delete from
RAW_LINKS = FULL / "raw-links"  # links to every raw file, wherever it lies
RAW_SOURCES = [GAME_RAW, GAME_DATA / "raw-next", GAME_DATA / "raw-extra", OWN_RAW] if "AREA_HOME" not in os.environ else [OWN_RAW]
MIN_FREE = float(os.environ.get("AREA_MIN_FREE", 8e9))


def tiles_doc():
    return json.loads((FULL / "tiles.json").read_text())


def free():
    return shutil.disk_usage(FULL).free


def free_memory():
    """Percent: as macOS reports it, from /proc/meminfo on Linux, 100 where neither is there."""
    if shutil.which("memory_pressure"):
        text = subprocess.run(["memory_pressure"], capture_output=True, text=True).stdout.strip().splitlines()[-1]
        return int(re.sub(r"\D", "", text))
    try:
        kb = {l.split(":")[0]: int(l.split()[1]) for l in Path("/proc/meminfo").read_text().splitlines()}
    except OSError:
        return 100
    return 100 * kb["MemAvailable"] // kb["MemTotal"]


def clone(src, dst):
    """Copies a file or a folder to a new place; takes no extra space where the file system can share the blocks, else a plain copy."""
    if os.path.lexists(dst):
        raise FileExistsError(dst)
    fast = "-c" if sys.platform == "darwin" else "--reflink=auto"
    if subprocess.run(["cp", "-R", fast, src, dst], stderr=subprocess.DEVNULL).returncode:
        if os.path.lexists(dst):  # what the first try left
            shutil.rmtree(dst) if os.path.isdir(dst) and not os.path.islink(dst) else os.unlink(dst)
        subprocess.run(["cp", "-R", src, dst], check=True)


def guard(need=0.0, memory=20):
    """Stops when the disk would fall under the floor, waits while less than `memory` percent is free."""
    if free() - need < MIN_FREE:
        sys.exit(f"STOP: {free() / 1e9:.1f} GB free, {need / 1e9:.2f} GB needed, {MIN_FREE / 1e9:.0f} GB must stay free")
    while free_memory() < memory:
        print(f"  {free_memory()} % memory free, waiting", flush=True)
        time.sleep(60)


def link_raw():
    """Refreshes the folder of links; returns the names of the raw files present."""
    RAW_LINKS.mkdir(parents=True, exist_ok=True)
    for l in RAW_LINKS.iterdir():
        if not l.exists():  # its file was deleted
            l.unlink()
    for d in RAW_SOURCES:
        for f in d.glob("*") if d.is_dir() else []:
            if f.name.startswith(("dgm1_", "dop10rgbi_", "LoD2_", "ndom50_")) and not (RAW_LINKS / f.name).exists():
                (RAW_LINKS / f.name).symlink_to(f)
    return {f.name for f in RAW_LINKS.iterdir()}
