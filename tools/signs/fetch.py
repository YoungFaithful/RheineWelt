#!/usr/bin/env python3
"""Fetches the official sign drawings (StVO catalogue, set of 1992 to 2013) from Wikimedia Commons.

    python3 tools/signs/fetch.py --out $GAME_DATA/signs/svg

One file per sign number in faces.json, and sources.json with the licence line, page and author of
each. Slow on purpose, and as pictures 500 px wide: Commons asks batch readers
to take its standard thumbnail sizes instead of the drawings themselves. A file whose page does not say "public domain" is not taken. Files that are
there already are not fetched again.
"""
import argparse, json, pathlib, re, time, unicodedata, urllib.error, urllib.parse, urllib.request

ap = argparse.ArgumentParser(); ap.add_argument("--out", type=pathlib.Path, required=True)
a = ap.parse_args(); a.out.mkdir(parents=True, exist_ok=True)
faces = json.loads((pathlib.Path(__file__).parent / "faces.json").read_text())
UA = {"User-Agent": "sign-atlas-fetch/1.0 (one small batch, low rate)"}


def get(url):
    for wait in (60, 180, 300, 0):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or not wait:
                raise
            time.sleep(max(wait, int(e.headers.get("Retry-After") or 0)))


src = a.out / "sources.json"
have = json.loads(src.read_text()) if src.exists() else {}
want = {unicodedata.normalize("NFC", f["file"].replace("_", " ")): k for k, f in faces.items() if k not in have or have[k]["file"] != f["file"] or not list(a.out.glob(f"{k}.[sp][vn]g"))}
names = list(want)
for i in range(0, len(names), 25):
    q = urllib.parse.urlencode({"action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|extmetadata", "iiurlwidth": 500, "titles": "|".join("File:" + n for n in names[i:i + 25])})
    for page in json.loads(get("https://commons.wikimedia.org/w/api.php?" + q))["query"]["pages"].values():
        key = want[unicodedata.normalize("NFC", page["title"][5:])]
        info = page["imageinfo"][0]
        meta = {k: re.sub(r"<[^>]+>", "", v["value"]).strip() for k, v in info["extmetadata"].items() if k in ("LicenseShortName", "Artist", "Credit")}
        if not re.search(r"public domain|^pd|cc0", meta.get("LicenseShortName", ""), re.I):
            print(f"{key}: not taken, licence is {meta}; atlas.py must draw it", flush=True)
            continue
        time.sleep(6)
        (a.out / f"{key}.png").write_bytes(get(info["thumburl"]))
        have[key] = {"file": faces[key]["file"], "page": info["descriptionurl"], "licence": meta["LicenseShortName"], "author": meta.get("Artist", "")[:120]}
        src.write_text(json.dumps(have, ensure_ascii=False, indent=1))
    time.sleep(3)
print(f"{len(have)} signs in {a.out}")
