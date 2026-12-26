# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "pillow==12.0.0", "shapely==2.1.2"]
# ///
"""uv run tools/bake/test_lane_lines.py"""
import unittest

import numpy as np

from lane_lines import FREE, SOLID_LEN, WARN, WARN_LEN, lay, smooth, stretches


class LaneLines(unittest.TestCase):
    def test_long_rhythm_keeps_its_gaps(self):
        for length in (30, 47.3, 200):
            at = lay(length, *FREE)
            self.assertTrue(np.allclose(np.diff(at), sum(FREE)))
            self.assertGreaterEqual(at[0], 1.5)
            self.assertLessEqual(at[-1] + FREE[0], length - 1.5)

    def test_warning_line_fits_exactly(self):
        self.assertEqual(lay(WARN_LEN, *WARN), [0.75 + 4.5 * i for i in range(5)])

    def test_solid_then_warning_before_a_stop_line(self):
        # rests under a metre are never painted (lane_lines)
        got = [q for q in stretches(100, [(80, 1)], [(80, 84, False)], [], False) if q[2] - q[1] >= 1]
        self.assertEqual([k for k, *_ in got], ["free", "warn", "solid", "open", "free"])
        self.assertAlmostEqual(got[2][2] - got[2][1], SOLID_LEN, delta=0.6)

    def test_lane_line_is_dense_only_on_the_way_in(self):
        got = lambda both: [k for k, *_ in stretches(200, [], [(90, 110, True)], [], both)]
        self.assertEqual(got(False), ["free", "warn", "open", "free"])
        self.assertEqual(got(True), ["free", "warn", "open", "warn", "free"])

    def test_smooth_keeps_ends_and_straight_lines(self):
        p = np.stack([np.arange(50.0), np.arange(50.0) * 2], 1)
        self.assertTrue(np.allclose(smooth(p, 5), p))


if __name__ == "__main__":
    unittest.main()
