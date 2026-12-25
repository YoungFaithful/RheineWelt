# /// script
# requires-python = ">=3.12,<3.13"
# ///
"""Joins the house fronts of all square kilometres (<full>/houses-km/{E}_{N}/, one facade_gen.py run each) to the one
folder that bake.py --houses expects: <full>/buildings-detail/. The four live tiles come from game-data/buildings-detail."""
import json
import os
import shutil
import subprocess
from pathlib import Path

import common as c
from game_paths import GAME_DATA, GAME_WORLD

LIVE = Path(os.environ.get("AREA_LIVE", GAME_DATA / "buildings-detail"))  # elsewhere than on the first four tiles: only its kit counts
WORLD = LIVE if "AREA_LIVE" in os.environ else GAME_WORLD / "houses"  # its 0_-2 has the houses removed that the palace model replaces


def main():
    out = c.FULL / "buildings-detail"
    out.mkdir(exist_ok=True)
    lowered, marks, tiles = set(), [], []
    for src in [LIVE, *sorted((c.FULL / "houses-km").glob("*_*"))]:  # a new run of the live square wins over LIVE
        lowered |= set(json.loads((src / "lowered.json").read_text()))
        marks += json.loads((src / "landmarks.json").read_text())
        for d in (WORLD if src == LIVE else src).iterdir():
            if (d / "index.json").exists():
                shutil.rmtree(out / d.name, ignore_errors=True)
                subprocess.run(["cp", "-Rc", d, out / d.name], check=True)  # -c: takes no extra space
                tiles.append(d.name)
    if not (out / "kit").exists():
        shutil.copytree(LIVE / "kit", out / "kit")
    ours = next(iter((c.FULL / "houses-km").glob("*_*/kit/kit.json")), None)
    if ours and json.loads(ours.read_text()) != json.loads((out / "kit/kit.json").read_text()):
        raise SystemExit("the kit of the live houses differs from the one of this generator: parts would be mixed up")
    (out / "lowered.json").write_text(json.dumps(sorted(lowered)))
    (out / "landmarks.json").write_text(json.dumps(marks, indent=1, ensure_ascii=False))
    print(len(tiles), "tiles with house fronts,", len(lowered), "lowered sheds")


if __name__ == "__main__":
    main()
