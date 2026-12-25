#!/usr/bin/env python3
"""A sum over everything the survey of the far world (tools/far.mjs) reads, so that a build can reuse the
survey's result while nothing of it has changed.

  python3 tools/far_key.py --src <source tree of the build> --world <joined world>

In the sum: of the joined world the manifest's tile list (without the entry `far`, which the survey itself
writes) and, for every tile, the three files the survey opens (data.json, height.bin, buildings_col.bin), by
content and through links; of the code tools/far.mjs, src/world/far.ts, src/world/heightgrid.ts and every
file they import (`@region/…` = the folder of the region, tools/region.py), followed from import to import (imports of types only are left out: they are gone when
the code is built), and pnpm-lock.yaml for the packages. An import that cannot
be found makes the whole of src count: too many survey runs are harmless, a stale survey is not.
Prints the sum and, on the second line, how many files went into it.
"""
import argparse
import hashlib
import json
import os
import re

from region import region_dir

IMPORT = re.compile(r"""(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]""")
TYPE_ONLY = re.compile(r'(?:import|export)\s+type\s')
ROOTS = ['tools/far.mjs', 'src/world/far.ts', 'src/world/heightgrid.ts']
READ = ['data.json', 'height.bin', 'buildings_col.bin']


def closure(src):
    """The files the survey's code is made of, relative to the source tree; None if an import was not found."""
    seen, todo = set(), list(ROOTS)
    while todo:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        if not f.endswith(('.ts', '.mjs', '.js')):
            continue
        text = open(os.path.join(src, f), encoding='utf8').read()
        for m in IMPORT.finditer(text):
            if TYPE_ONLY.match(m.group(0)):
                continue  # gone when the code is built: nothing of that file runs in the survey
            s = (m.group(1) or m.group(2) or m.group(3)).split('?')[0]
            if s.startswith('/src/'):
                base = s[1:]
            elif s.startswith('@region/'):
                base = os.path.join(os.path.relpath(region_dir(src), src), s[len('@region/'):])
            elif s.startswith('.'):
                base = os.path.normpath(os.path.join(os.path.dirname(f), s))
            else:
                continue  # a package: pnpm-lock.yaml stands for those
            for c in (base, base + '.ts', base + '/index.ts', base + '.json', base + '.mjs', base + '.js'):
                if os.path.isfile(os.path.join(src, c)):
                    todo.append(c)
                    break
            else:
                return None
    return sorted(seen)


def whole(src):
    out = []
    for r, _, fs in os.walk(os.path.join(src, 'src')):
        out += [os.path.relpath(os.path.join(r, f), src) for f in fs]
    if os.path.isdir(os.path.join(src, 'regions')):  # builds from before the regions have none
        region = region_dir(src)
        out.append(os.path.relpath(region / 'region.json', src))
        for r, _, fs in os.walk(region / 'content'):
            out += [os.path.relpath(os.path.join(r, f), src) for f in fs]
    return sorted(out + ['tools/far.mjs'])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', required=True)
    ap.add_argument('--world', required=True)
    a = ap.parse_args()
    h = hashlib.md5()
    n = 0

    def add(label, path):
        nonlocal n
        h.update(label.encode() + b'\0')
        with open(path, 'rb') as f:
            while chunk := f.read(1 << 20):
                h.update(chunk)
        h.update(b'\0')
        n += 1

    code = closure(a.src) or whole(a.src)
    for f in code + ['pnpm-lock.yaml']:
        add(f, os.path.join(a.src, f))
    m = json.load(open(os.path.join(a.world, 'manifest.json'), encoding='utf8'))
    h.update(json.dumps({'tileSize': m['tileSize'], 'samples': m['samples'], 'tiles': m['tiles']}, sort_keys=True).encode())
    for t in sorted(m['tiles'], key=lambda t: t['id']):
        for name in READ:
            if name in t['files']:
                add(f"{t['id']}/{name}", os.path.join(a.world, 'tiles', t['id'], name))
    print(h.hexdigest())
    print(n)


if __name__ == '__main__':
    main()
