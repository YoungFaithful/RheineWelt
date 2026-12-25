"""An output folder that a tool empties before it writes: only one it made itself, never one of its inputs.

A tool leaves an empty file `.made-by-<tool>` in the folder it makes; a folder without it is not deleted.
"""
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
