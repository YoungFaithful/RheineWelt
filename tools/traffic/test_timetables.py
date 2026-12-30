#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pyproj", "shapely"]
# ///
"""Tests for timetables.py: the text form of the minutes, names, and a small feed. Run: uv run --script tools/traffic/test_timetables.py"""
import tempfile
import unittest
import zipfile
from pathlib import Path

from timetables import Feed, flat, of_2005, pack, shown, unpack

FEED = {
    "feed_info": "feed_publisher_name,feed_version\nX,1\n",
    "stops": "stop_id,stop_name,stop_lat,stop_lon\na1,D-Alpha Bstg 1,0,0\nb1,D-Beta Bstg 1,0,100\nc1,D-Gamma S Bstg 11,0,200\nc2,D-Gamma S Bstg 3,0,210\n",
    "routes": "route_id,route_short_name,route_type\nr,730,3\nt,S6,2\n",
    "calendar": "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nw,1,1,1,1,1,0,0,20270101,20270331\nx,0,0,0,0,0,0,0,20270101,20270331\n",
    "calendar_dates": "service_id,date,exception_type\nw,20270115,2\nx,20270116,1\n",
    "trips": "route_id,service_id,trip_id\nr,w,1\nr,x,2\nt,w,3\n",
    "stop_times": "trip_id,departure_time,stop_id,stop_sequence,pickup_type\n1,07:05:00,b1,2,0\n1,07:00:30,a1,1,0\n1,07:09:00,c1,3,0\n1,07:10:00,c2,4,0\n"
                  "2,24:10:00,a1,1,1\n2,24:15:00,b1,2,0\n2,24:19:00,c1,3,0\n3,08:00:00,a1,1,0\n3,08:10:00,c1,2,0\n",
}


class Timetables(unittest.TestCase):
    def test_text_form_loses_nothing(self):
        times = [(4 * 60 + 54, ""), (5 * 60 + 12, ""), (5 * 60 + 32, "a"), (6 * 60 + 12, ""), (6 * 60 + 32, "a"), (24 * 60 + 5, "")]
        self.assertEqual(pack(times), "4:54;5-6:12,32a;24:05")
        self.assertEqual(unpack(pack(times)), times)
        self.assertEqual((pack([]), unpack("")), ("", []))

    def test_names_of_map_and_feed_meet(self):
        for a, b in [("Orangerie", "D-Orangerie Bstg 1"), ("Benrath Betriebshof", "D-Benrath Btf"), ("Südallee", "D-Josef-Kürten-Platz"), ("Kesselstraße", "D-Kesselstr."), ("Benrath S", "D-Benrath S Bstg 11")]:
            self.assertEqual(flat(a), flat(b))
        self.assertNotEqual(flat("Hauptbahnhof"), flat("Bahnhof"))
        self.assertEqual(shown("D-Orangerie Bstg 1"), "Orangerie")
        self.assertEqual(shown("Monheim, Monheim Mitte"), "Monheim Mitte")

    def test_trips_that_begin_further_on_are_left_out(self):
        early = [of_2005("784", "Wuppertal-Vohwinkel", [("Benrath S", off)])[0] for off in (-660, 0)]
        self.assertEqual([min(t) // 60 for t in early], [19, 4])  # before Benrath S only the evening trips from Südallee

    def test_feed(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "feed.zip"
            with zipfile.ZipFile(f, "w") as z:
                for k, v in FEED.items():
                    z.writestr(f"{k}.txt", v)
            feed = Feed(f, ["20270113", "20270115", "20270116"], (-50, -50, 150, 50), lambda lon, lat: (lon, lat))
        calls = feed.calls["730"]
        # rows out of order are sorted, the last bay of the stop where it ends is none, no boarding is none, trains are none
        self.assertEqual([(c[0], c[1], c[2], c[4]) for c in calls["alpha"]], [("a1", 420, {0}, "c2")])
        self.assertEqual([(c[1], c[2]) for c in calls["beta"]], [(425, {0}), (24 * 60 + 15, {2})])
        self.assertEqual((calls["gamma"], "S6" in feed.calls), ([], False))


if __name__ == "__main__":
    unittest.main()
