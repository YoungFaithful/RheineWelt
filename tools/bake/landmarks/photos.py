"""Reference photos for the landmark models, from Wikimedia Commons, open licences only. To look at, never shipped.

  python3 photos.py list "Category:Rheinturm Düsseldorf" [more categories] [--search "words"]     titles, year, size, licence
  python3 photos.py sheet OUT.jpg <the same arguments>                                             small pictures to choose from (needs pillow)
  python3 photos.py get NAME "File:A.jpg=short-name" ...                                            into reference-photos/landmarks/NAME with CREDITS.txt"""
import html
import io
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[2]))
from game_paths import GAME_DATA  # noqa: E402

OUT = GAME_DATA / "reference-photos/landmarks"
API = "https://commons.wikimedia.org/w/api.php?"
OPEN = re.compile(r"^(cc0|cc by(-sa)?[ -]\d|public domain|pd|no restrictions|attribution)", re.I)


def load(url):
    for wait in (3, 10, 30, 60):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "reference-photo-fetch/1.0 (python-urllib)"}), timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503):
                raise
            time.sleep(wait)
    raise SystemExit("the server asks for a pause: try later")


def ask(**q):
    time.sleep(0.6)
    return json.loads(load(API + urllib.parse.urlencode({"action": "query", "format": "json", "formatversion": 2, **q})))


INFO = {"prop": "imageinfo", "iiprop": "url|size|extmetadata|mime", "iiextmetadatafilter": "Artist|LicenseShortName|LicenseUrl|DateTimeOriginal"}
text = lambda m, k: " ".join(html.unescape(re.sub(r"<[^>]+>", " ", m.get(k, {}).get("value", ""))).split())  # noqa: E731


def rows(q):
    out = []
    for p in q.get("query", {}).get("pages", []):
        i = p.get("imageinfo", [None])[0]
        if i and i["mime"].startswith("image/") and "svg" not in i["mime"]:
            m = i["extmetadata"]
            out.append({"title": p["title"], "w": i["width"], "h": i["height"], "thumb": i.get("thumburl"), "page": i["descriptionurl"], "author": text(m, "Artist"),
                        "licence": text(m, "LicenseShortName"), "licenceUrl": text(m, "LicenseUrl"), "date": text(m, "DateTimeOriginal")})
    return out


def find(args, width=320):
    out, words = {}, False
    for a in args:
        if a == "--search":
            words = True
            continue
        gen = {"generator": "search", "gsrsearch": a, "gsrnamespace": 6, "gsrlimit": 50} if words else {"generator": "categorymembers", "gcmtitle": a, "gcmtype": "file", "gcmlimit": 200}
        words, more = False, {}
        for _ in range(4):
            q = ask(**gen, **INFO, iiurlwidth=width, **more)
            out |= {r["title"]: r for r in rows(q)}
            more = q.get("continue")
            if not more:
                break
    return [r for r in out.values() if OPEN.match(r["licence"])]


def main():
    what, *a = sys.argv[1:]
    if what == "list":
        for r in find(a):
            print(f"{r['date'][:10]:10} {r['w']}x{r['h']} {r['licence'][:12]:12} {r['title']}")
    elif what == "sheet":
        from PIL import Image, ImageDraw
        L = find(a[1:])
        cols, size = 8, 240
        im = Image.new("RGB", (cols * size, (len(L) + cols - 1) // cols * (size + 14)))
        d = ImageDraw.Draw(im)
        for k, r in enumerate(L):
            p = Image.open(io.BytesIO(load(r["thumb"]))).convert("RGB")
            p.thumbnail((size - 4, size - 4))
            x, y = k % cols * size, k // cols * (size + 14)
            im.paste(p, (x, y))
            d.text((x + 2, y + size - 2), f"{k} {r['date'][:10]}", fill=(255, 255, 0))
            print(k, r["date"][:10], r["licence"], r["title"])
            time.sleep(0.25)
        im.save(a[0], quality=85)
    else:
        d = OUT / a[0]
        d.mkdir(parents=True, exist_ok=True)
        f = d / "CREDITS.txt"
        done = f.read_text() if f.exists() else "Reference only: looked at while modelling, not used as textures, not shipped.\n"
        for pair in a[1:]:
            title, name = pair.rsplit("=", 1)
            r = rows(ask(titles=title, **INFO, iiurlwidth=1600))[0]
            if not OPEN.match(r["licence"]):
                raise SystemExit(f"{title}: licence {r['licence']}")
            (d / f"{name}.jpg").write_bytes(load(r["thumb"]))
            done += (f"\n{name}.jpg\n  Title: {title.removeprefix('File:')}\n  Author: {r['author']}\n  Taken: {r['date']}\n  Licence: {r['licence']} {r['licenceUrl']}\n"
                     f"  Page: {r['page']}\n  Fetched: {time.strftime('%Y-%m-%d')}, resized to max 1600 px wide by Wikimedia\n")
            f.write_text(done)
            print(name, r["w"], r["h"], r["date"], r["licence"])


if __name__ == "__main__":
    main()
