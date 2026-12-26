"""Two guards for tools that write: an output folder is emptied only if the tool made it itself and it is no input (check, fresh), and
a tool that repairs a finished world in place never writes through a link into another world (no_links).

A tool leaves an empty file `.made-by-<tool>` in the folder it makes; a folder without it is not deleted.
"""
import os
import shutil
import sys


def check(out, inputs, tool):
    """Stops the program unless `out` is new, empty or made by `tool`, and apart from every input."""
    here = out.resolve()
    for p in inputs:
        q = p.resolve()
        if here == q or here in q.parents or q in here.parents:
            sys.exit(f"--out {out} and the input {p} are the same folder or lie in each other: nothing written or removed")
    if out.is_symlink():
        sys.exit(f"--out {out} is a link: name a folder of its own. Nothing written or removed")
    if out.exists() and not (out / f".made-by-{tool}").is_file() and (not out.is_dir() or any(out.iterdir())):
        sys.exit(f"--out {out} exists and carries no mark of {tool} (.made-by-{tool}): nothing written or removed. "
                 "Name a new folder; if it is an old output of this tool that you no longer need, remove it by hand first")


def fresh(out, inputs, tool):
    """Makes `out` an empty folder with the tool's mark; what the tool made there before is deleted."""
    check(out, inputs, tool)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    (out / f".made-by-{tool}").touch()


def no_links(world, files):
    """Stops the program if one of `files`, which it is about to write in `world`, is a link or lies behind one that leads out of `world`.

    A joined world (mix_world.py) consists of links: writing there would change the world it was joined from."""
    if world.is_symlink():
        sys.exit(f"{world} is a link to {os.path.realpath(world)}: nothing written there. Name the real folder of a copy of your own")
    real = os.path.realpath(world)
    for f in files:
        if f.is_symlink() or os.path.commonpath([real, os.path.realpath(f.parent)]) != real:
            link = next((p for p in (f, *f.parents) if p.is_symlink()), f)
            sys.exit(f"{f} not written: {link} is a link to {os.path.realpath(link)}, and the original there would change. "
                     "Copy the file into the world first, in place of the link (if the link is a folder, the whole folder), or make the change "
                     'in a copy of the original and join again: docs/extending-the-world.md, "c4) Join worlds" and "c5) Lay an addition over a world"')
