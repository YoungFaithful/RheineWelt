"""python3 -m unittest discover -s tools/world"""
import hashlib
import json
import io
import os
import re
import tarfile
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

import pack


class Blocks(unittest.TestCase):
    def test_which_file_goes_where(self):
        for rel, want in {
            "tiles/0_0/height.bin": ("0_0", "0_0"),
            "tiles/7_-1/a.bin": ("7_-1", "0_-1"),
            "tiles/8_-8/a.bin": ("8_-8", "1_-1"),
            "houses/-1_-9/near/a.glb": ("-1_-9", "-1_-2"),
            "roads/-16_-24/a.glb": ("-16_-24", "-2_-3"),
            "bridges/-17_-25/a.glb": ("-17_-25", "-3_-4"),
            "barriers/-13_3.json": ("-13_3", "-2_0"),
        }.items():
            self.assertEqual(pack.block_of(rel), want, rel)
        for rel in ("manifest.json", "houses/kit/door.glb", "bridges/crossings.json", "far/0_0.bin", "overview/0_0.webp", "signs/signs.json", "landmarks/0_0/near.glb", "tiles/0_0", "tiles/0_0.json/x"):
            self.assertIsNone(pack.block_of(rel), rel)

    def test_every_file_in_exactly_one_part_and_base_last(self):
        files = {r: r for r in ("manifest.json", "far/0_0.bin", "tiles/0_0/a", "tiles/8_0/a", "roads/7_7/a", "barriers/-1_0.json", "houses/kit/a")}
        parts = pack.city_parts(files)
        self.assertEqual([p["id"] for p in parts], ["full-b-1_0", "full-b0_0", "full-b1_0", "full-base"])
        self.assertEqual(sorted(r for p in parts for r in p["from"]), sorted(files))


class Sources(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.dir = Path(t.name)
        (self.dir / "w/sub").mkdir(parents=True)
        (self.dir / "w/sub/a.json").write_text("{}")

    def test_same_files_same_archive(self):
        one = pack.write_archive(pack.files_of(self.dir / "w"), self.dir / "1.tar.gz")
        self.assertEqual(one[0], hashlib.sha256((self.dir / "1.tar.gz").read_bytes()).hexdigest())
        os.utime(self.dir / "w/sub/a.json", (1, 1))
        self.assertEqual(one, pack.write_archive(pack.files_of(self.dir / "w"), self.dir / "2.tar.gz"))
        with tarfile.open(self.dir / "1.tar.gz") as t:
            self.assertEqual(t.getnames(), ["sub/a.json"])

    def test_public_sounds_stand_in_for_private_ones(self):
        sounds = [{"id": i, "files": {"ogg": f"{i}.ogg"}, "bytes": {"ogg": n}, "small": n < 3} for n, i in enumerate(("own", "free", "old", "other"), 1)]
        sounds[0]["variantOf"] = "other"
        licences = [{"id": s["id"], "sources": [{"url": f"http://{s['id']}"}]} for s in sounds]
        texts = {"manifest.json": json.dumps({"sounds": sounds}), "licences.json": json.dumps({"licences": licences}), "CREDITS-audio.md": "a ( http://own )\nb ( http://free )\nfree, old, other"}
        for name, text in (texts | {f"{s['id']}.ogg": "" for s in sounds} | {"notes.md": ""}).items():
            (self.dir / "w" / name).write_text(text)
        rules = {"replace": {"own": "free"}, "drop": ["old"], "leaveOut": ["notes.md"]}
        out = pack.public_sounds(pack.files_of(self.dir / "w"), rules)
        self.assertEqual(sorted(out), ["CREDITS-audio.md", "free.ogg", "licences.json", "manifest.json", "other.ogg", "sub/a.json"])
        m = json.loads(out["manifest.json"])
        self.assertEqual([(s["id"], s["files"]["ogg"], s.get("variantOf")) for s in m["sounds"]], [("own", "free.ogg", "other"), ("free", "free.ogg", None), ("other", "other.ogg", None)])
        self.assertEqual((m["bytes"], m["smallBytes"]), (6, 2))
        self.assertEqual([(x["id"], x["sources"][0]["url"]) for x in json.loads(out["licences.json"])["licences"]], [("own", "http://free"), ("free", "http://free"), ("other", "http://other")])
        self.assertEqual(out["CREDITS-audio.md"].decode(), "b ( http://free )\nfree, other")
        with self.assertRaisesRegex(pack.Stop, "a sound the pack does not have: gone"):
            pack.public_sounds(pack.files_of(self.dir / "w"), rules | {"drop": ["gone"]})

    def test_marks_of_the_joining_tools_stay_out(self):
        before = pack.files_of(self.dir / "w")
        for name in (".made-by-mix_world", "sub/.made-by-other"):
            (self.dir / "w" / name).write_text("")
        self.assertEqual(pack.files_of(self.dir / "w"), before)
        (self.dir / "w/.made").write_text("")
        self.assertIn(".made", pack.files_of(self.dir / "w"))

    def test_a_link_back_stops(self):
        os.symlink(self.dir / "w", self.dir / "w/sub/w")
        with self.assertRaisesRegex(pack.Stop, "link loop"):
            pack.files_of(self.dir / "w")

    def test_a_private_path_stops_and_leaves_nothing(self):
        (self.dir / "w/sub/a.json").write_text('{"from": "/Users/somebody/x"}')
        with self.assertRaisesRegex(pack.Stop, "path of this computer"):
            pack.write_archive(pack.files_of(self.dir / "w"), self.dir / "1.tar.gz")
        self.assertEqual([p.name for p in self.dir.iterdir()], ["w"])

    def test_a_link_out_of_the_sources_stops_unless_its_folder_is_named(self):
        (self.dir / "other").mkdir()
        (self.dir / "other/b.json").write_text("{}")
        for target in ("other", "other/b.json"):
            os.symlink(self.dir / target, self.dir / "w/l.json")
            with self.assertRaisesRegex(pack.Stop, "link out of the sources"):
                pack.files_of(self.dir / "w")
            self.assertEqual(len(pack.files_of(self.dir / "w", [self.dir / "other"])), 2)
            (self.dir / "w/l.json").unlink()

    @unittest.skipUnless(pack.scan, "tools/publish is not here")
    def test_names_and_content_are_searched(self):
        mail = "erika" + "@example.org"
        blocked = [("private string (list:1)", re.compile("mustermann", re.I))]
        for name, data, credited, want in (
            ("a.json", b"{}", (), 0),
            ("mustermann/a.bin", b"\0", (), 1),
            ("a.bin", b"\0\xffMustermann", (), 1),
            ("a.json", b"\n/home/" + b"erika/x", (), 1),
            ("a.json", mail.encode(), (), 1),
            ("a.json", mail.encode(), {mail}, 0),
            ("a.png", b"\x89PNG\r\n\x1a\n\0\0\0\0tEXt\0\0\0\0\0\0\0\0IEND\0\0\0\0", (), 1),
        ):
            self.assertEqual(len(pack.private_content(name, data, blocked, credited)), want, (name, data))
        with self.assertRaisesRegex(pack.Stop, r"a\.json:1: private string"):
            pack.write_archive({"a.json": b"Mustermann"}, self.dir / "1.tar.gz", blocked)
        self.assertFalse((self.dir / "1.tar.gz").exists())

    def run_main(self, *more):
        args = ["pack.py", "--id", "xx-test", "--version", "1", "--centre", str(self.dir / "w"), "--out", str(self.dir / "out"), *more]
        with mock.patch("sys.argv", args), mock.patch.object(pack, "LEAST_FREE", 0), redirect_stdout(io.StringIO()):
            pack.main()

    def test_a_whole_run(self):
        (self.dir / "w/manifest.json").write_text('{"version": 3, "origin": [0, 0]}')
        self.run_main("--without-private-list")
        text = (self.dir / "out/pack.json").read_text()
        self.assertEqual(json.loads(text)["builtFrom"]["centre"], "w")
        self.assertNotIn(str(self.dir), text)
        with self.assertRaisesRegex(pack.Stop, "not for --upload"):
            self.run_main("--without-private-list", "--upload", "a/b")
        with mock.patch.object(pack, "scan", None), self.assertRaisesRegex(pack.Stop, "is not here"):
            self.run_main()
        (self.dir / "w/id_rsa").write_text("")
        with self.assertRaisesRegex(pack.Stop, "of a kind a world does not have"):
            self.run_main("--dry-run")


if __name__ == "__main__":
    unittest.main()
