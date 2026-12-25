# /// script
# requires-python = ">=3.12,<3.13"
# ///
"""Downloads the raw files of the given square kilometres that are not on disk yet, one after the other.

    uv run tools/bake/full_area/fetch.py [--tiles 351_5668,350_5668] [--only dgm1_tiff]

Names and sizes come from the state's listings (tiles.json), so nothing is guessed. Files go to
<full>/raw; log of bytes in <full>/bytes.csv.
"""
import argparse
import time
import urllib.request

import common as c


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles")
    ap.add_argument("--only", help="products, comma-separated")
    a = ap.parse_args()
    doc = c.tiles_doc()
    have = c.link_raw()
    c.OWN_RAW.mkdir(exist_ok=True)
    total = 0
    for k in a.tiles.split(",") if a.tiles else doc["stateTiles"]:
        for p, r in doc["raw"][k].items():
            if r["name"] in have or (a.only and p not in a.only.split(",")):
                continue
            c.guard(r["size"], memory=0)
            t = time.time()
            tmp = c.OWN_RAW / ("part-" + r["name"])
            for attempt in range(3):
                try:
                    q = urllib.request.Request(r["url"], headers={"User-Agent": "open-data-client/1.0"})
                    with urllib.request.urlopen(q, timeout=60) as src, open(tmp, "wb") as dst:
                        while b := src.read(1 << 20):
                            dst.write(b)
                    if tmp.stat().st_size != r["size"]:
                        raise OSError(f"{tmp.stat().st_size} bytes, listing says {r['size']}")
                    break
                except OSError as e:
                    print("  failed:", r["name"], e, flush=True)
                    if attempt == 2:
                        raise
                    time.sleep(20)
            tmp.rename(c.OWN_RAW / r["name"])
            total += r["size"]
            with open(c.FULL / "bytes.csv", "a") as f:
                f.write(f"{time.strftime('%F %T')},download,{r['name']},{r['size']},{c.free() / 1e9:.2f} GB free\n")
            print(f"{r['name']} {r['size'] / 1e6:.0f} MB in {time.time() - t:.0f}s, {c.free() / 1e9:.1f} GB free", flush=True)
            time.sleep(1)
    c.link_raw()
    print(f"{total / 1e6:.0f} MB downloaded")


if __name__ == "__main__":
    main()
