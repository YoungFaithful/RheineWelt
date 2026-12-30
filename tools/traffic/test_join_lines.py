"""python3 tools/traffic/test_join_lines.py"""
import math
import unittest

from join_lines import join_lanes, joint


def lane(*p, broken=False, way="w1"):
    return {"way": way, "broken": broken, "line": [c for q in p for c in q]}


def points(l):
    return list(zip(l["line"][::2], l["line"][1::2]))


class JoinLines(unittest.TestCase):
    # the stop Orangerie in Benrath: 45 cm of gap, 42 cm to the side
    A = lane((247.12, -545.86), (247.11, -548.87), (246.88, -555.9), (246.86, -559.91))
    B = lane((246.44, -560.36), (246.83, -563.36), (247.03, -565.37), (247.45, -571.44), (247.63, -573.45), (248.19, -577.48), way="w2")

    def test_two_ways_give_one_line_without_a_kink(self):
        got = join_lanes([self.A, self.B])
        self.assertEqual(len(got), 1)
        p = points(got[0])
        self.assertEqual((p[0], p[-1]), ((247.12, -545.86), (248.19, -577.48)))
        turn = [abs((math.atan2(c[0] - b[0], b[1] - c[1]) - math.atan2(b[0] - a[0], a[1] - b[1]) + math.pi) % (2 * math.pi) - math.pi) for a, b, c in zip(p, p[1:], p[2:])]
        self.assertLess(math.degrees(max(turn)), 4)

    def test_ways_that_run_against_each_other(self):
        back = lane(*points(self.B)[::-1], way="w2")
        self.assertEqual(len(join_lanes([self.A, back])), 1)

    def test_stays_open(self):
        far = lane((0, 14), (0, 30), way="w2")  # the mouth of a street
        aside = lane((3, 10), (3, 30), way="w2")  # the other side of the road
        corner = lane((0, 10.2), (20, 10.2), way="w2")
        other = lane((0, 10.2), (0, 30), broken=True, way="w2")
        for b in (far, aside, corner, other):
            self.assertEqual(len(join_lanes([lane((0, 0), (0, 10)), b])), 2, b)

    def test_nothing_to_join_changes_only_by_thinning(self):
        self.assertEqual(join_lanes([lane((0, 0), (0, 10))])[0]["line"], [0, 0, 0, 10])
        self.assertIsNone(joint([(0, 0), (0, 10)], [(0, 14), (0, 30)]))


if __name__ == "__main__":
    unittest.main()
