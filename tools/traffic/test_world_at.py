"""python3 tools/traffic/test_world_at.py: a surface that lies in the file of the next tile is found from this side of the border."""
import tempfile
import unittest
from pathlib import Path

import numpy as np

import world_at as W


def deck(path, corners, y):
    """A collision file with one flat triangle."""
    path.parent.mkdir(parents=True)
    path.write_bytes(np.array([3, 1], "<u4").tobytes() + np.array([(x, y, z) for x, z in corners], "<f4").tobytes() + np.array([0, 1, 2], "<u4").tobytes())


class OverTheBorder(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        W.world = Path(self.dir.name)
        W.solid.forget()
        # its middle, so its file, is in tile 0_0; it reaches 100 m over the border at x = 500
        deck(W.world / "roads" / "0_0" / "collision.bin", [(400, 100), (400, 140), (600, 120)], 50.0)

    def tearDown(self):
        W.solid.forget()
        self.dir.cleanup()

    def heights(self, x):
        return [round(h, 3) for _, h, _ in W.tops(W.solid, x, 120, 49, [(0.02, 0.01)], 5, 5)]

    def test_both_sides(self):
        self.assertEqual(self.heights(490), [50.0])
        self.assertEqual(self.heights(505), [50.0])
        self.assertEqual(self.heights(590), [50.0])

    def test_nothing_beyond_its_end(self):
        self.assertEqual(self.heights(610), [])


if __name__ == "__main__":
    unittest.main()
