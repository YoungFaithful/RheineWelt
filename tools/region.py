"""The region the tools work for: the folder regions/<REGION>/ (regions/README.md); twin of region.mjs."""
import os
from pathlib import Path

REGION = os.environ.get("REGION") or "de-0211-duesseldorf"


def region_dir(root):
    """The folder of the region in the repository (or a copy of it) at `root`."""
    d = Path(root) / "regions" / REGION
    if not (d / "region.json").is_file():
        raise SystemExit(f'no region "{REGION}": {d / "region.json"} is missing')
    return d
