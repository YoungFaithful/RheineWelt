#!/usr/bin/env python3
"""Packs a region's baked world into parts for download (format and publishing steps: tools/world/README.md).

    python3 tools/world/pack.py --id de-0211-duesseldorf --version 2026.12.31 --out <folder> \\
        --centre <world> --overview <far view> --sounds <sound pack> [--full <joined whole city>]
        [--linked <folder>] [--previous <pack.json>] [--only <part or pattern>] [--dry-run] [--upload <owner/repository>]

Names and content are searched for what is private with tools/publish/scan.py and its lists. A copy of the repository
without that tool or without a private list can pack for itself with --without-private-list, but not upload.
The sources are only read. The same files give the same archives, byte for byte: names sorted, no dates, no owners.
Needs nothing beyond Python; --upload also needs the GitHub command line `gh`.
"""
import argparse
import fnmatch
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
from io import BytesIO
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
PACK_FORMAT = 1
BLOCK = 8  # tiles along each side of a block
PER_TILE = {"tiles", "houses", "roads", "bridges", "barriers"}
TILE = re.compile(r"(-?\d+)_(-?\d+)(\.json)?")
LEAST_FREE = 1_500_000_000
LARGEST_PART = 300_000_000
PRIVATE = b"/Users/"  # a path of somebody's computer has no business in a public file
KINDS = {".bin", ".glb", ".js", ".json", ".m4a", ".md", ".ogg", ".png", ".txt", ".webp"}  # what a world consists of
SOURCES = {  # option: what the part of that name says; --full becomes many parts (city_parts)
    "centre": {"root": "world", "contains": "the first four tiles"},
    "overview": {"root": "overview", "contains": "the far view"},
    "sounds": {"root": "audio", "contains": "sound pack", "licence": "per file: CC0, CC BY 3.0/4.0, own work; see licences.json"},
    "ready": {"id": "full-ready", "root": "world-ready", "contains": "pavements, drives and ground of the city worked out before"},
    "full": {},
}
WORLD_LICENCE = "ODbL-1.0"
EXCEPTIONS = ROOT / "tools/publish/world-exceptions.txt"
sys.path.insert(0, str(ROOT / "tools/publish"))
try:
    import scan
except ModuleNotFoundError:  # not part of the public repository
    scan = None
WORLD_CREDITS = ["© OpenStreetMap contributors, ODbL 1.0", "Geobasis NRW, dl-de/zero-2-0"]


class Stop(Exception):
    """Something about the sources or the disk that must not end in a published pack."""


def stop_if(wrong, why):
    if wrong:
        raise Stop(why)


def block_of(rel):
    """`(tile, block)` of a file of the whole city, or None when it belongs to the base part."""
    p = rel.split("/")
    m = TILE.fullmatch(p[1]) if len(p) > 1 and p[0] in PER_TILE else None
    if not m or bool(m[3]) != (len(p) == 2):  # a folder per tile, or one .json per tile
        return None
    x, z = int(m[1]), int(m[2])
    return f"{x}_{z}", f"{x // BLOCK}_{z // BLOCK}"


def files_of(top, roots=()):
    """`{relative path: real file}` below a folder. Links are followed within it and `roots`; any other link stops."""
    out = {}
    roots = [Path(r).resolve() for r in (top, *roots)]

    def walk(folder, rel, above):
        st = os.stat(folder)
        here = (st.st_dev, st.st_ino)
        stop_if(here in above, f"link loop: {folder} leads back to a folder above it")
        for name in sorted(os.listdir(folder)):
            if name == ".DS_Store" or name.startswith(("._", ".made-by-")):  # .made-by-<tool>: tools/own_folder.py
                continue
            path, r = os.path.join(folder, name), f"{rel}{name}"
            if os.path.islink(path):
                real = Path(os.path.realpath(path))
                stop_if(not any(real.is_relative_to(x) for x in roots), f"link out of the sources: {path} leads to {real}; if that is a world this one was joined from, name its folder with --linked")
            if os.path.isdir(path):
                walk(path, r + "/", above | {here})
            else:
                stop_if(not os.path.isfile(path), f"link to nothing, or not a file: {path}")
                out[r] = path

    walk(str(top), "", frozenset())
    stop_if(not out, f"no files in {top}")
    return out


def public_sounds(files, rules):
    """The sound pack without what `rules` (public-sounds.json) leaves out; its three lists are rewritten to match."""
    read = lambda n: Path(files[n]).read_text(encoding="utf8")
    m, lic = json.loads(read("manifest.json")), json.loads(read("licences.json"))
    sounds, licences = ({x["id"]: x for x in rows} for rows in (m["sounds"], lic["licences"]))
    replace, drop = rules["replace"], set(rules["drop"])
    for i in [*replace, *replace.values(), *drop]:
        stop_if(i not in sounds or i not in licences, f"public-sounds.json names a sound the pack does not have: {i}")
    gone = set(rules["leaveOut"]) | {f for i in [*replace, *drop] for f in sounds[i]["files"].values()}
    stop_if(missing := gone - set(files), f"public-sounds.json leaves out files the pack does not have: {sorted(missing)}")

    def public(rows):
        """An entry that is replaced takes over all of the other one but its own id and `variantOf`."""
        keep = lambda x: {k: x[k] for k in ("id", "variantOf") if k in x}
        return [rows[replace[i]] | keep(x) if i in replace else x for i, x in rows.items() if i not in drop]

    urls = lambda: {s.get("url") for x in lic["licences"] for s in x["sources"]}
    before = urls()
    m["sounds"], lic["licences"] = public(sounds), public(licences)
    unused = before - urls()
    sizes = {s["files"][k]: s["bytes"][k] for s in m["sounds"] for k in s["files"]}
    small = {f for s in m["sounds"] if s.get("small") for f in s["files"].values()}
    m["bytes"], m["smallBytes"] = sum(sizes.values()), sum(sizes[f] for f in small)
    stop_if(still := gone & set(sizes), f"still in the list of sounds, but left out: {sorted(still)}")
    credits = "\n".join(l for l in read("CREDITS-audio.md").split("\n") if not any(u and f"( {u} )" in l for u in unused))
    for i in drop:
        credits = re.sub(rf"\b{i}, |, {i}\b", "", credits)
    dump = lambda o: json.dumps(o, indent=1, ensure_ascii=False).encode()
    out = {r: p for r, p in files.items() if r not in gone}
    stop_if(lost := set(sizes) - set(out), f"in the list of sounds, but no such file: {sorted(lost)}")
    return out | {"manifest.json": dump(m), "licences.json": dump(lic), "CREDITS-audio.md": credits.encode()}


def fingerprint(files):
    """Changes when a file comes, goes or is written: decides whether a part built earlier can stay."""
    h = hashlib.sha256()
    for r in sorted(files):
        s = files[r]
        mark = hashlib.sha256(s).hexdigest() if isinstance(s, bytes) else "{0.st_size} {0.st_mtime_ns}".format(os.stat(s))
        h.update(f"{r}\0{mark}\n".encode())
    return h.hexdigest()


def private_patterns(private_list):
    """The patterns of tools/publish. Without them only `private_list=False` goes on."""
    stop_if(private_list and not scan, "tools/publish/scan.py is not here, so private content cannot be looked for; to pack for yourself add --without-private-list")
    try:
        return scan.patterns(private_list) if scan else []
    except scan.NotDone as e:
        raise Stop(f"{e} (to pack for yourself add --without-private-list)") from None


def reviewed_exceptions(path):
    """`{(member, rule of the private list, sha256)}`: hits a person has looked at (tools/publish/world-exceptions.txt)."""
    out = set()
    for n, line in enumerate(path.read_text(encoding="utf8").splitlines() if path.exists() else [], 1):
        if line.strip() and not line.startswith("#"):
            m = re.fullmatch(r"([0-9a-f]{64}) +(\d+) +(\S.*)", line)
            stop_if(not m, f"{path.name}:{n}: not `sha256 rule path`")
            out.add((m[3], int(m[2]), m[1]))
    return out


def private_content(name, data, blocked, credited=(), excepted=(), waived=None):
    """What must not be public in a file or its name, one line each. `credited`: authors whose name is an e-mail address.
    Hits on private rules inside the file that `excepted` names go to the set `waived` instead."""
    out = [f"a path of this computer ({PRIVATE.decode()}…) is written in {name}"] if PRIVATE in data else []
    if not scan:
        return out
    text = scan.text_of(data)
    sums = {(rule, sha) for path, rule, sha in excepted if path == name}
    fine = {rule for rule, sha in sums if sha == hashlib.sha256(data).hexdigest()}

    def reviewed(what):
        m = re.fullmatch(rf"private string \({re.escape(scan.PRIVATE)}:(\d+)\)", what)
        if m and int(m[1]) in fine:
            waived.add((name, int(m[1])))
            return True
        return False

    for _, line, what, found in scan.scan_file(name, b"" if text is None else data, blocked):
        if what != "file over 20 MB" and not (what == "e-mail address" and found in credited) and not reviewed(what):
            out.append(f"{name}:{line}: {what}" + (f": {found[:100]}" if found else ""))
    if text is None:  # general patterns match by chance in models and heights, and would take hours
        out += [f"{name}: picture metadata: {note}" for note in scan.metadata(data)]
        loose = data.decode("utf-8", "replace")
        out += [f"{name}: {what}" for what, p in blocked if scan.is_private(what) and p.search(loose) and not reviewed(what)]
    return out


def write_archive(files, target, blocked=(), credited=(), excepted=(), waived=None):
    """A .tar.gz of `{name: file or bytes}`; returns (sha256, bytes). Nothing in it depends on when, where or by whom."""
    tmp, found = target.with_name(target.name + ".tmp"), []
    try:
        with open(tmp, "wb") as raw, gzip.GzipFile(filename="", mode="wb", compresslevel=6, fileobj=raw, mtime=0) as gz, tarfile.open(fileobj=gz, mode="w|", format=tarfile.PAX_FORMAT) as tar:
            for name in sorted(files):
                src = files[name]
                data = src if isinstance(src, bytes) else Path(src).read_bytes()
                found += private_content(name, data, blocked, credited, excepted, waived)
                info = tarfile.TarInfo(name)
                info.size, info.mode, info.mtime = len(data), 0o644, 0
                tar.addfile(info, BytesIO(data))
        stop_if(found, "\n  ".join([f"{len(found)} private things in {target.name}, nothing of it was packed", *found[:20]]))
        packed = tmp.read_bytes()
        os.replace(tmp, target)
    finally:
        tmp.unlink(missing_ok=True)
    return hashlib.sha256(packed).hexdigest(), len(packed)


def made_from_others(inputs, files):
    """Files of the city that the finished tiles (tools/bake/finished_ground.mjs) were not made from: `{path: sha256}` against `{path: real file}`."""
    return [r for r, sha in inputs.items() if r not in files or hashlib.sha256(Path(files[r]).read_bytes()).hexdigest() != sha]


def city_parts(files):
    """The whole city as blocks of 8 x 8 tiles and one base part, which is unpacked last."""
    blocks = {}
    for r, p in files.items():
        _, block = block_of(r) or ("", "")
        blocks.setdefault(block, {})[r] = p
    base = blocks.pop("", {})
    key = lambda s: tuple(int(n) for n in s.split("_"))
    parts = [
        {"id": f"full-b{b}", "root": "world-full", "block": b, "tiles": sorted({block_of(r)[0] for r in blocks[b]}, key=key), "contains": "city tiles", "from": blocks[b]}
        for b in sorted(blocks, key=key)
    ]
    return parts + [{"id": "full-base", "root": "world-full", "contains": "manifest, far, signs, overview, landmarks, house kit", "from": base}]


def gh(*args, check=True):
    r = subprocess.run(["gh", *args], capture_output=True, text=True)
    stop_if(check and r.returncode, f"gh {' '.join(args[:3])}: {r.stderr.strip()}")
    return r


def open_draft(repo, tag, title):
    """The release to upload to: a draft. One that is public already is never changed."""
    stop_if(not shutil.which("gh"), "--upload needs the GitHub command line (https://cli.github.com); without --upload the parts stay in --out")
    r = gh("release", "view", tag, "--repo", repo, "--json", "isDraft", check=False)
    if r.returncode:
        stop_if("not found" not in r.stderr.lower(), f"gh release view: {r.stderr.strip()}")
        gh("release", "create", tag, "--repo", repo, "--draft", "--title", title, "--notes", "")
    else:
        stop_if(not json.loads(r.stdout)["isDraft"], f"release {tag} is published already: raise --version")


def upload(repo, tag, path):
    gh("release", "upload", tag, str(path), "--repo", repo, "--clobber")
    there = {a["name"]: a["size"] for a in json.loads(gh("release", "view", tag, "--repo", repo, "--json", "assets").stdout)["assets"]}
    stop_if(there.get(path.name) != path.stat().st_size, f"{path.name}: {there.get(path.name)} bytes arrived, {path.stat().st_size} were sent")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--id", required=True, help="region id, for example de-0211-duesseldorf")
    ap.add_argument("--version", required=True)
    ap.add_argument("--region-name", help="shown to people; else `name` or `title` of regions/<id>/region.json")
    for n in SOURCES:
        ap.add_argument(f"--{n}", type=Path)
    ap.add_argument("--linked", type=Path, action="append", default=[], help="a folder outside the sources that links in them may lead to, such as a world the city was joined from; can be given several times")
    ap.add_argument("--without-private-list", action="store_true", help="pack for yourself without tools/publish/blocklist.local.txt; not with --upload")
    ap.add_argument("--sound-rules", type=Path, default=HERE / "public-sounds.json")
    ap.add_argument("--previous", type=Path, help="pack.json of the release before: unchanged parts keep their address there")
    ap.add_argument("--only", help="part id or pattern; the pack.json written then lists only these (for trying out)")
    ap.add_argument("--repo", default="YoungFaithful/RheineWelt-worlds", help="whose releases the addresses in pack.json name")
    ap.add_argument("--out", type=Path)
    ap.add_argument("--dry-run", action="store_true", help="list the parts, write nothing")
    ap.add_argument("--upload", metavar="REPOSITORY", help="send each part to a draft release there, then delete it here")
    a = ap.parse_args()
    named = re.fullmatch(r"[a-z0-9][a-z0-9-]*", a.id) and re.fullmatch(r"[0-9A-Za-z][0-9A-Za-z.-]*", a.version)
    stop_if(not named, "--id: small letters, digits and dashes; --version: letters, digits, dots and dashes")
    stop_if(not a.dry_run and not a.out, "--out is needed")
    stop_if(a.upload and a.only, "--only is for trying out, not for --upload")
    stop_if(a.upload and a.without_private_list, "--without-private-list is for packs of your own, not for --upload")
    blocked = [] if a.dry_run else private_patterns(not a.without_private_list)
    excepted = set() if a.dry_run or a.without_private_list else reviewed_exceptions(EXCEPTIONS)

    # resolved once: a link that is moved to another folder during the run does not mix two worlds
    src = {n: getattr(a, n).resolve(strict=True) for n in SOURCES if getattr(a, n)}
    stop_if(not src, "nothing to pack: give --centre, --overview, --sounds and/or --full")
    manifests = {n: (p / "manifest.json").read_bytes() for n, p in src.items()}
    worlds = [json.loads(manifests[n]) for n in ("centre", "full") if n in src]
    # compared as numbers: one tool writes 351000, another 351000.0
    stop_if(any((w["version"], w["origin"]) != (worlds[0]["version"], worlds[0]["origin"]) for w in worlds), "--centre and --full differ in format or origin")

    stop_if("ready" in src and "full" not in src, "--ready belongs to a city: give --full too")
    parts, credited, inputs = [], set(), {}
    for n, folder in src.items():
        files = files_of(folder, [*src.values(), *a.linked])
        if n == "ready":
            inputs = json.loads(Path(files["inputs.json"]).read_text(encoding="utf8"))
        if n == "full" and inputs:
            changed = made_from_others(inputs, files)
            stop_if(changed, f"--ready was made from other files than --full has, {len(changed)} in all: {', '.join(changed[:5])}. Make it anew (docs/dev/baked-ground.md)")
        if n == "sounds":
            # the licence asks for the author's name, and one of them goes by an e-mail address
            credited = {s.get("author") for x in json.loads(Path(files["licences.json"]).read_text(encoding="utf8"))["licences"] for s in x["sources"]}
            files = public_sounds(files, json.loads(a.sound_rules.read_text(encoding="utf8")))
        parts += city_parts(files) if n == "full" else [{"id": n, **SOURCES[n], "from": files}]
    strange = sorted(f"{p['id']}/{r}" for p in parts for r in p["from"] if Path(r).suffix.lower() not in KINDS)
    stop_if(strange, f"{len(strange)} files of a kind a world does not have (KINDS in pack.py): {', '.join(strange[:10])}")
    if a.only:
        parts = [p for p in parts if fnmatch.fnmatchcase(p["id"], a.only)]
        stop_if(not parts, f"no part is called {a.only}")
    for p in parts:
        p["files"], p["unpackedBytes"] = len(p["from"]), sum(len(s) if isinstance(s, bytes) else os.stat(s).st_size for s in p["from"].values())

    if a.dry_run:
        print(f"{'part':<18}{'files':>8}{'raw MB':>10}{'tiles':>7}")
        for p in parts:
            print(f"{p['id']:<18}{p['files']:>8}{p['unpackedBytes'] / 1e6:>10.1f}{len(p.get('tiles', [])) or '':>7}")
        big = max(parts, key=lambda p: p["unpackedBytes"])
        print(f"{len(parts)} parts, {sum(p['files'] for p in parts)} files, {sum(p['unpackedBytes'] for p in parts) / 1e6:.1f} MB raw; largest {big['id']} {big['unpackedBytes'] / 1e6:.1f} MB raw")
        return

    out = a.out.resolve()
    stop_if(any(out == s or s in out.parents for s in src.values()), "--out lies inside a source folder")
    tag = f"{a.id}/v{a.version}"
    region = ROOT / "regions" / a.id / "region.json"
    known = json.loads(region.read_text(encoding="utf8")) if region.exists() else {}
    name = a.region_name or known.get("name") or known.get("title") or a.id
    if a.upload:
        open_draft(a.upload, tag, f"{name} {a.version}")
    out.mkdir(parents=True, exist_ok=True)
    state_file = out / "pack-state.json"
    state = json.loads(state_file.read_text()) if state_file.exists() else {}
    if state.get("tag") != tag:
        state = {"tag": tag, "parts": {}}
    old = {(p["id"], p["sha256"]): p for p in json.loads(a.previous.read_text(encoding="utf8"))["parts"]} if a.previous else {}

    listed, waived = [], set()
    # part of the mark: a part that was searched with other patterns is built and searched again
    rules = hashlib.sha256(repr([(w, x.pattern) for w, x in blocked]).encode()).hexdigest()
    for p in parts:
        file, mark = f"{p['id']}.tar.gz", fingerprint(p["from"]) + rules
        reviewed = sorted(e for e in excepted if e[0] in p["from"])
        if reviewed:
            mark += hashlib.sha256(repr(reviewed).encode()).hexdigest()
        path, done = out / file, state["parts"].get(p["id"])
        here = path.exists() and done and path.stat().st_size == done["bytes"]
        if done and done["from"] == mark and (here or (a.upload and done.get("uploaded") == a.upload)):
            word = "kept"
        else:
            # what is still to come may be as large as the files themselves
            stop_if(shutil.disk_usage(out).free - p["unpackedBytes"] < LEAST_FREE, f"disk nearly full: {p['id']} could leave less than {LEAST_FREE / 1e9:.1f} GB free")
            let = set()
            sha, size = write_archive(p["from"], path, blocked, credited if p["id"] == "sounds" else (), reviewed, let)
            stop_if(not mark.startswith(fingerprint(p["from"])), f"files of {p['id']} changed while packing: start again")
            done, word = {"from": mark, "sha256": sha, "bytes": size} | ({"waived": sorted(let)} if let else {}), "built"
            state["parts"][p["id"]] = done
        for member, rule in done.get("waived", []):
            waived.add((member, rule))
            print(f"  let through, reviewed: {member}, private rule {rule}")
        for n, folder in src.items():
            stop_if((folder / "manifest.json").read_bytes() != manifests[n], f"{folder / 'manifest.json'} changed while packing: start again")
        same = old.get((p["id"], done["sha256"]))
        if a.upload and not same and done.get("uploaded") != a.upload:
            upload(a.upload, tag, path)
            done["uploaded"], word = a.upload, word + ", uploaded"
        if a.upload:
            path.unlink(missing_ok=True)
        state_file.write_text(json.dumps(state, indent=1))
        url = same["url"] if same else f"https://github.com/{a.upload or a.repo}/releases/download/{quote(tag, safe='')}/{file}"
        entry = {"id": p["id"], "file": same["file"] if same else file, "url": url, "bytes": done["bytes"], "unpackedBytes": p["unpackedBytes"], "files": p["files"], "sha256": done["sha256"], "root": p["root"]}
        listed.append(entry | {k: p[k] for k in ("block", "tiles", "contains", "licence") if k in p})
        print(f"{p['id']:<18}{p['files']:>7} files{done['bytes']:>12} bytes  {done['sha256'][:12]}  {word}{', as before' if same else ''}", flush=True)
        if done["bytes"] > LARGEST_PART:
            print(f"  note: larger than {LARGEST_PART // 1_000_000} MB, a long download to repeat")

    packed = {r for p in parts for r in p["from"]}
    for member, rule, _ in sorted(excepted):
        # without the whole city most of the files are not here, which says nothing about their entries
        if (member, rule) not in waived and (member in packed or ("full" in src and not a.only)):
            print(f"  note: {EXCEPTIONS.name} has an entry that matches nothing: {member}, private rule {rule}")

    code = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
    sets = {"start": [p["id"] for p in listed if not p["id"].startswith("full-")]}
    if any(p["id"].startswith("full-") for p in listed):
        sets["full"] = ["full-*"]
    pack = {"packFormat": PACK_FORMAT, "id": a.id, "region": name, "version": a.version}
    if worlds:
        pack |= {"worldFormat": worlds[0]["version"], "origin": worlds[0]["origin"]}
    # `builtFrom`: the names of the worlds, never where they lie
    pack |= {"licence": WORLD_LICENCE, "attribution": WORLD_CREDITS, "builtFrom": {n: p.name for n, p in src.items()} | {"code": code}, "sets": sets, "parts": listed}
    text = json.dumps(pack, indent=1, ensure_ascii=False) + "\n"
    found = private_content("pack.json", text.encode(), blocked)
    stop_if(found, "\n  ".join(["pack.json would hold private things", *found[:20]]))
    (out / "pack.json").write_text(text, encoding="utf8")
    if a.upload:
        upload(a.upload, tag, out / "pack.json")
    print(f"pack.json{' (a selection only)' if a.only else ''}: {len(listed)} parts, sha256 {hashlib.sha256(text.encode()).hexdigest()}")


if __name__ == "__main__":
    try:
        main()
    except (Stop, FileNotFoundError) as e:
        sys.exit(f"stopped: {e}")
