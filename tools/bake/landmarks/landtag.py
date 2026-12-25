"""Landtag Nordrhein-Westfalen (1988) at the Rhine, state of 2005: rings of offices round the plenary hall, dark metal fronts with rows of
windows, ends, towers and round halls of yellow sandstone, over the hall a stepped copper roof hung from radial beams."""
import numpy as np
from city import WARM, WHITE, lit, lit_parts, revolve
from geom import Frame, Mesh, box, flat, lin, quad, rect, rings_of, shade, tube
from schloss import Ctx
from shapely import contains_xy
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ANCHOR = (-7180.0, 0.0, -7520.0)
BASE, FLOOR = 34.8, 3.7
DOME = (-7193.9, 0.0, -7551.9)
# number, height of the top above the sea, plan (x + 7200, z + 7520), after the state's building model
PARTS = [
    (0, 41.3, "45.2,-51.3 47.2,-51.3 49.6,-50.8 51.9,-49.7 53.4,-48.5 55.0,-46.5 55.1,-46.6 56.2,-44.4 56.7,-41.9 56.6,-39.5 65.7,-46.1 65.4,-47.9 65.7,-49.8 66.4,-51.3 67.8,-52.8 69.0,-53.5 69.1,-53.3 71.7,-54.0 73.5,-53.8 75.4,-52.9 77.3,-50.5 77.5,-50.6 78.1,-48.7 78.1,-46.9 77.5,-45.1 76.5,-43.6 75.2,-42.4 73.3,-41.6 73.2,-39.1 75.7,-32.5 77.6,-31.4 79.1,-29.4 79.6,-27.0 79.9,-27.0 79.7,-25.5 83.1,-23.4 86.4,-22.1 89.8,-21.6 93.2,-21.7 96.4,-22.4 99.8,-24.0 102.7,-26.1 105.0,-28.6 106.7,-31.5 107.9,-34.7 108.4,-38.4 108.3,-41.9 103.5,-41.3 103.6,-37.5 102.5,-33.7 100.4,-30.6 97.2,-28.1 93.2,-26.6 89.7,-26.5 85.9,-27.5 82.8,-29.4 80.7,-31.6 79.2,-34.2 78.3,-37.1 78.2,-40.8 78.9,-43.6 80.3,-46.4 81.9,-48.4 84.7,-50.5 84.8,-50.9 80.7,-57.8 80.9,-58.1 76.2,-61.7 75.9,-61.7 72.5,-58.2 69.8,-56.3 66.4,-54.7 62.7,-53.6 58.9,-53.2 55.2,-53.5 51.1,-54.5 47.5,-56.2 44.4,-51.4 45.2,-51.5"),
    (1, 41.3, "-53.2,13.9 -53.3,13.2 -55.3,12.2 -56.7,11.0 -58.4,8.1 -58.2,8.0 -58.4,5.2 -57.8,2.8 -56.2,0.6 -53.5,-1.1 -53.2,-3.1 -55.3,-4.8 -56.5,-7.0 -56.8,-8.5 -56.6,-8.6 -56.5,-10.4 -55.9,-12.0 -55.1,-13.1 -53.7,-14.2 -52.1,-14.9 -49.9,-15.2 -49.4,-16.7 -49.0,-16.8 -36.4,-11.2 -37.0,-14.0 -36.9,-16.6 -36.1,-19.3 -34.6,-21.6 -32.6,-23.4 -30.1,-24.7 -27.5,-25.2 -25.0,-25.1 -23.1,-37.6 -49.8,-27.9 -49.5,-24.2 -50.1,-20.6 -58.8,-24.9 -64.0,-22.9 -63.2,-18.2 -63.5,-16.1 -64.3,-13.9 -65.4,-12.0 -66.9,-10.4 -71.0,-8.0 -62.8,15.4"),
    (4, 47.3, "79.7,-27.0 79.3,-28.7 78.5,-30.3 77.3,-31.6 75.7,-32.5 76.9,-28.4 79.7,-25.5 79.9,-27.0"),
    (5, 48.0, "66.2,-46.2 67.0,-48.5 74.2,-46.0 74.4,-45.7 73.3,-41.6 75.6,-42.7 77.2,-44.5 78.1,-46.9 78.0,-49.2 77.5,-50.6 77.3,-50.5 76.0,-52.3 74.4,-53.4 72.1,-54.0 69.1,-53.3 69.0,-53.5 67.2,-52.2 65.9,-50.4 65.4,-47.9 65.7,-46.1"),
    (6, 48.0, "16.2,2.9 16.4,1.8 14.3,0.6 10.6,-0.9 7.1,-1.6 4.0,-1.6 0.4,-1.1 -2.8,0.1 -6.2,2.1 -8.7,4.2 -4.6,7.8 -2.7,6.2 -0.4,5.0 3.7,3.9 8.2,4.1 10.8,4.9 12.7,5.9 14.9,7.5 16.6,9.4 18.0,11.7 18.9,14.1 19.3,16.9 19.3,19.4 18.7,22.2 17.8,24.5 18.0,24.6 18.3,24.2 23.5,26.9 23.3,27.3 25.5,28.5 29.0,28.0 28.9,25.7 28.7,25.8 27.8,19.8 27.4,14.2 26.0,8.8 23.9,9.6 22.2,9.8 20.5,9.5 17.8,7.4 16.9,5.9"),
    (7, 48.0, "-14.9,-3.8 -16.7,-4.6 -17.9,-5.6 -19.0,-8.3 -21.1,-6.4 -23.9,-5.1 -27.0,-4.7 -30.0,-5.2 -31.8,-6.0 -33.8,-7.4 -35.1,-8.9 -36.1,-10.7 -38.4,-3.7 -16.0,1.2"),
    (8, 48.0, "-49.9,-15.2 -52.6,-14.7 -54.4,-13.8 -55.7,-12.3 -56.5,-10.4 -56.6,-8.6 -56.8,-8.5 -56.2,-6.3 -55.1,-4.6 -53.2,-3.2 -51.9,-9.3"),
    (9, 48.0, "-53.8,7.9 -53.5,-1.1 -55.9,0.3 -57.6,2.5 -58.4,4.8 -58.2,8.0 -58.4,8.1 -57.7,9.7 -56.5,11.3 -55.3,12.2 -53.3,13.2"),
    (10, 48.7, "42.6,-26.1 47.3,-25.4 46.4,-24.5 47.7,-22.5 48.9,-23.0 48.0,-21.5 57.5,-23.8 56.8,-24.2 57.4,-24.4 56.8,-26.5 54.3,-25.7 53.6,-26.2 56.6,-27.2 55.5,-29.9 55.0,-29.7 55.3,-30.4 60.2,-32.6 56.5,-39.1 55.8,-36.8 54.5,-34.6 52.9,-33.0 50.6,-31.6 47.9,-30.8 45.7,-30.6 43.2,-31.1 41.0,-32.0 40.5,-26.0"),
    (11, 48.7, "-13.6,30.4 -19.0,39.2 -17.6,40.1 -15.4,36.4 -11.2,38.4 -6.6,39.8 -1.9,40.6 2.8,40.7 4.0,32.3 3.8,32.0 1.0,31.4 -1.9,30.1 -4.0,28.6 -5.7,26.9 -10.7,31.1 -10.8,30.9 -12.3,32.1"),
    (12, 48.7, "-13.4,5.0 -11.2,2.3 -33.1,-2.6 -34.0,4.4"),
    (15, 52.0, "76.9,-28.4 77.8,-23.6 78.3,-18.6 75.1,-18.2 75.2,-16.6 78.1,-16.6 77.9,-10.8 75.0,-11.0 74.8,-9.3 77.9,-8.7 77.0,-3.3 75.6,1.5 78.8,-0.6 82.7,-1.7 86.2,-1.6 88.5,-0.9 90.3,0.1 90.6,-0.1 95.7,-9.2 99.8,-10.2 103.2,-11.5 106.6,-13.2 109.6,-15.4 112.9,-18.4 115.0,-20.9 117.0,-23.9 118.7,-27.2 120.0,-30.7 120.9,-35.0 121.2,-39.1 120.9,-43.0 120.1,-47.3 118.9,-50.9 117.3,-54.0 115.1,-57.5 111.1,-61.8 106.3,-65.4 105.9,-65.2 99.7,-54.9 99.8,-54.5 103.8,-51.2 106.0,-48.3 107.7,-44.4 108.5,-40.4 108.1,-35.9 106.7,-31.5 104.2,-27.6 101.4,-25.0 98.5,-23.3 95.5,-22.1 91.8,-21.6 88.6,-21.7 84.8,-22.6 81.9,-24.0 79.0,-26.1"),
    (17, 52.0, "72.7,15.4 72.0,13.2 71.7,10.7 66.9,18.1 68.5,20.7 73.6,17.6 73.7,17.2"),
    (18, 52.0, "63.8,-17.8 62.8,-24.5 60.2,-32.6 55.3,-30.4 57.4,-24.4 58.4,-17.5 58.7,-17.3 64.1,-17.6"),
    (19, 52.0, "60.7,0.2 62.4,-4.8 63.5,-10.0 58.4,-10.7 58.5,-11.2 58.2,-11.3 57.2,-6.2 55.6,-1.7 53.4,2.6 50.4,6.9 50.6,7.1 50.9,6.7 54.9,9.9 57.9,5.6 60.4,0.9 55.7,-1.2 56.0,-1.8"),
    (20, 52.0, "32.3,24.2 36.7,22.9 40.5,21.3 45.1,18.7 49.5,15.5 49.8,15.6 46.3,11.4 46.0,11.4 41.8,14.4 37.6,16.7 33.0,18.4 28.0,19.5 27.8,19.8 28.6,25.2 28.7,24.9"),
    (21, 52.0, "41.7,-13.9 38.6,-15.0 37.2,-16.2 34.9,-12.2 31.9,-8.5 28.4,-5.2 24.7,-2.5 26.0,-1.9 27.4,-0.7 28.2,0.5 28.8,2.2 31.6,1.0 34.1,-0.5 36.1,-2.2 38.3,-4.8 40.2,-8.1 41.3,-11.6"),
    (22, 52.0, "3.9,40.7 -3.5,40.4 -8.1,39.4 -12.0,38.1 -15.4,36.4 -18.3,41.3 -18.0,41.2 -12.2,43.8 -7.2,45.2 -2.1,46.0 4.2,46.1 4.4,46.3 4.1,40.9"),
    (23, 52.0, "-32.1,28.5 -31.6,28.6 -31.7,29.1 -28.9,32.6 -24.4,36.8 -21.2,32.8 -20.8,33.2 -20.6,33.0 -23.8,30.1 -26.6,26.8 -29.6,22.1 -32.0,16.8 -32.3,16.9 -32.1,17.4 -36.9,19.1 -34.8,23.9"),
    (24, 52.0, "-33.8,1.6 -33.1,-2.6 -38.4,-3.7 -39.3,3.0 -39.3,7.4 -38.9,11.5 -39.2,11.6 -39.1,11.8 -37.8,11.6 -37.5,13.1 -34.0,12.3 -34.3,11.0 -33.5,10.7 -33.9,6.8"),
    (25, 52.7, "-6.0,-1.6 -9.6,0.9 -8.6,2.1 -8.8,3.2 -8.2,3.8 -4.2,0.8 -0.2,-0.9 -0.6,-2.3 0.1,-2.5 0.4,-1.1 4.0,-1.6 7.7,-1.5 7.9,-3.1 8.4,-1.4 12.0,-0.4 15.1,1.0 15.8,-0.1 15.4,-0.5 16.1,-1.9 12.8,-3.3 9.6,-4.2 6.7,-4.6 2.8,-4.5 -0.4,-3.9 -3.1,-3.0"),
    (26, 52.7, "-5.7,26.9 -8.0,22.8 -8.7,20.3 -8.7,15.9 -7.4,11.6 -4.6,7.8 -10.9,2.5 -11.9,21.6 -7.9,28.9"),
    (27, 53.3, "-11.2,2.3 -13.4,5.0 -15.4,8.6 -16.7,12.4 -17.4,17.1 -17.1,21.6 -16.2,25.2 -14.4,29.1 -12.3,32.1 -7.9,28.9 -11.8,21.6 -10.9,2.5"),
    (29, 54.0, "37.5,-22.8 36.7,-20.4 36.9,-18.4 37.6,-17.1 37.2,-16.2 38.6,-15.0 40.7,-14.1 43.0,-13.9 42.9,-14.6 45.4,-15.8 46.9,-17.5 47.5,-19.9 48.2,-19.9 47.8,-22.2 47.0,-23.8 45.6,-25.1 44.0,-25.9 42.2,-26.2 40.5,-26.0 40.3,-25.0 38.8,-24.2"),
    (30, 55.3, "66.2,-17.9 65.2,-24.5 63.8,-29.8 61.2,-35.8 58.3,-40.7 56.6,-39.5 56.5,-39.1 59.9,-33.3 61.3,-29.8 63.0,-23.6 63.8,-17.8 66.5,-17.8"),
    (31, 55.3, "63.6,-10.6 62.4,-4.8 60.4,0.9 57.9,5.6 54.9,9.9 56.6,11.5 59.1,8.2 61.3,4.6 64.2,-2.6 65.9,-10.3 66.3,-10.4"),
    (32, 55.3, "29.1,27.2 36.7,25.4 41.5,23.5 47.1,20.3 51.0,17.3 51.3,17.4 49.5,15.5 45.1,18.7 39.8,21.6 34.1,23.7 28.7,24.9 28.9,27.5"),
    (33, 55.3, "-2.1,46.0 -6.4,45.4 -10.5,44.3 -14.8,42.7 -18.0,41.2 -19.4,43.4 -19.1,43.3 -15.0,45.2 -10.9,46.7 -4.2,48.2 2.0,48.6 1.9,46.9 4.5,46.9 4.2,46.1"),
    (34, 55.3, "-39.4,19.4 -36.9,25.0 -33.6,30.5 -29.5,35.4 -25.7,38.7 -24.4,36.8 -28.3,33.2 -31.7,29.1 -32.3,29.5 -32.7,28.9 -32.1,28.5 -34.8,23.9 -37.1,18.6 -39.7,19.3"),
    (35, 55.3, "-39.3,5.6 -39.1,1.3 -38.5,-3.3 -36.1,-10.7 -36.4,-11.2 -38.2,-12.0 -40.2,-6.4 -41.3,-1.1 -41.8,5.0 -41.2,11.9 -41.5,12.1 -38.9,11.5"),
    (36, 57.3, "28.8,2.2 28.2,0.5 27.4,-0.7 25.3,-2.3 22.4,-2.9 19.7,-2.3 28.0,6.2 28.6,4.5"),
    (38, 58.7, "45.2,-51.5 42.4,-50.8 40.3,-49.7 37.6,-47.0 36.5,-45.0 35.9,-42.9 36.0,-39.1 37.6,-39.4 38.0,-43.8 39.6,-46.6 42.5,-49.1 45.4,-49.9 45.5,-49.6 47.6,-49.6 49.3,-49.1 52.1,-47.4 53.5,-45.7 53.7,-45.8 54.6,-44.1 55.0,-41.7 55.0,-39.8 56.6,-39.5 56.7,-41.9 56.2,-44.4 55.1,-46.6 55.0,-46.5 53.4,-48.5 51.9,-49.7 49.6,-50.8 47.2,-51.3 45.2,-51.3"),
    (39, 58.7, "16.2,2.6 16.6,5.2 17.6,7.1 18.6,8.1 20.5,9.5 21.8,9.8 24.6,9.4 26.5,8.4 28.1,6.5 28.9,4.2 28.8,2.2 28.6,4.5 28.0,6.2 19.7,-2.3 17.5,-0.4 16.7,1.0"),
    (40, 60.0, "55.1,-41.3 54.2,-44.9 53.7,-45.8 53.5,-45.7 51.8,-47.7 48.9,-49.3 45.1,-49.8 42.5,-49.1 39.6,-46.6 38.0,-43.8 37.6,-39.4 36.0,-39.1 37.5,-35.4 40.0,-32.7 41.9,-31.6 43.8,-30.9 47.4,-30.7 49.8,-31.2 51.7,-32.2 53.3,-33.4 54.8,-35.1 56.0,-37.4 56.6,-39.5 55.0,-39.8"),
    (41, 60.0, "-37.1,-15.4 -36.6,-11.9 -35.9,-12.1 -36.4,-11.2 -34.2,-7.9 -32.8,-6.6 -30.9,-5.5 -27.0,-4.7 -23.4,-5.3 -20.0,-7.3 -18.3,-9.1 -17.5,-10.6 -16.8,-12.4 -16.5,-14.4 -16.6,-16.3 -17.1,-18.4 -17.6,-19.4 -18.9,-19.8 -18.1,-20.3 -19.3,-22.0 -21.3,-23.6 -24.0,-24.8 -25.0,-25.1 -25.2,-23.7 -25.6,-23.8 -25.4,-25.1 -26.1,-25.2 -28.2,-25.1 -30.1,-24.7 -32.2,-23.7 -33.7,-22.5 -36.1,-19.3"),
    (43, 61.3, "61.4,18.1 59.1,20.4 61.6,22.8 63.8,20.4 62.1,18.9 63.2,17.6 65.8,19.5 69.5,14.4 71.7,10.7 71.9,8.2 72.7,5.6 73.9,3.5 75.6,1.5 77.0,-3.3 75.6,-6.2 77.7,-6.9 77.9,-8.7 74.8,-9.3 75.0,-11.0 77.9,-10.8 78.1,-16.6 75.2,-16.6 75.1,-18.2 78.3,-18.6 77.8,-23.6 76.9,-28.4 75.7,-32.7 73.4,-38.6 70.9,-43.5 68.2,-47.6 66.1,-46.4 66.0,-46.1 65.7,-46.1 58.6,-40.9 58.4,-41.0 58.3,-40.7 61.2,-35.8 63.8,-29.8 65.4,-23.6 66.2,-17.9 66.5,-18.0 66.5,-17.8 62.7,-17.5 62.8,-16.0 58.5,-16.0 58.4,-12.8 62.6,-12.4 62.5,-10.9 66.3,-10.4 65.9,-10.3 64.5,-3.4 62.5,2.1 59.6,7.5 56.4,11.8 56.6,12.1 53.6,9.7 52.6,10.9 49.4,8.0 47.1,10.4 50.1,13.5 48.9,14.5 51.2,17.5 51.0,17.3 44.7,21.8 40.0,24.2 34.0,26.2 29.1,27.2 28.9,27.5 29.7,32.7 30.4,32.6 31.0,36.5 30.5,36.5 30.5,36.8 38.2,35.1 44.6,32.8 51.5,29.0 57.3,24.7 54.7,21.3 55.9,20.5 52.2,16.2 55.3,13.0"),
    (44, 61.3, "-41.3,-13.3 -49.4,-16.7 -49.9,-15.2 -47.6,-14.6 -50.1,-6.9 -50.9,-2.6 -51.4,2.2 -51.5,6.7 -50.8,13.4 -50.0,13.4 -49.8,15.1 -52.6,15.7 -51.1,21.4 -48.4,20.5 -47.9,22.1 -48.5,22.6 -48.5,23.4 -50.5,24.1 -48.2,29.7 -44.5,36.0 -41.0,40.7 -37.6,44.5 -36.1,43.0 -35.8,43.2 -35.6,43.0 -31.6,46.6 -31.0,46.1 -29.6,47.1 -31.4,49.4 -29.6,50.8 -26.2,52.8 -25.0,50.2 -23.5,51.0 -23.7,51.8 -23.1,52.5 -24.1,54.3 -22.9,54.9 -16.8,57.4 -9.4,59.4 -2.2,60.4 5.1,60.5 5.4,60.2 5.2,57.8 4.4,57.9 4.1,53.1 4.9,53.0 4.4,48.4 2.0,48.6 2.1,51.2 0.2,51.2 -8.0,50.2 -16.1,47.7 -15.0,45.2 -19.1,43.3 -19.4,43.4 -17.6,40.1 -19.0,39.2 -16.7,35.7 -19.4,33.9 -21.9,37.3 -23.1,36.4 -25.5,39.4 -25.5,39.0 -31.2,33.6 -34.2,29.6 -36.9,25.0 -39.4,19.4 -39.7,19.3 -36.1,18.0 -36.6,16.6 -32.5,15.4 -33.3,12.2 -37.5,13.1 -37.8,11.6 -41.5,12.1 -41.2,11.9 -41.8,5.0 -41.3,-1.1 -40.2,-6.4 -38.2,-12.0 -38.4,-12.3 -41.2,-13.5"),
    (45, 62.0, "56.9,25.1 50.6,29.6 43.7,33.1 36.1,35.7 30.5,36.8 30.3,36.6 30.6,38.9 30.9,39.2 33.7,38.7 39.1,37.4 44.8,35.3 49.1,33.2 53.7,30.5 58.2,27.1 56.9,25.5 57.1,25.2"),
    (46, 62.0, "2.0,48.6 -3.3,48.3 -7.5,47.6 -15.0,45.2 -16.1,47.7 -11.5,49.4 -7.2,50.4 -2.7,51.1 2.1,51.2"),
    (48, 62.0, "-53.5,-1.1 -53.8,7.0 -53.3,13.2 -53.0,13.3 -53.2,13.4 -52.9,13.9 -50.5,13.5 -50.8,13.4 -51.4,8.5 -51.4,1.3 -50.1,-6.9 -47.6,-14.6 -48.1,-14.8 -49.9,-15.2 -50.1,-14.9 -52.2,-8.4"),
    (51, 66.0, "74.1,-16.6 66.2,-16.4 66.0,-11.9 73.9,-11.0"),
    (52, 66.0, "61.4,18.1 55.3,13.0 52.2,16.2 57.4,22.2"),
    (53, 66.0, "-29.1,46.2 -24.3,49.3 -20.3,42.5 -24.4,39.8"),
    (54, 66.0, "-39.7,18.0 -40.9,13.2 -48.7,14.8 -47.3,20.3"),
    (99, 55.5, "30.1,-43.8 32.1,-45.1 31.8,-45.7 29.3,-49.5 27.0,-52.2 24.1,-54.8 21.3,-56.8 18.4,-58.2 12.0,-60.3 7.8,-60.8 4.1,-60.7 -0.1,-60.0 -3.9,-58.9 -4.8,-61.4 -5.2,-61.6 -10.9,-58.7 -15.9,-54.7 -20.3,-49.3 -22.1,-46.2 -23.6,-42.8 -23.3,-42.5 -15.9,-39.8 -16.9,-35.3 -17.1,-30.2 -16.4,-25.7 -14.6,-21.0 -17.6,-19.4 -16.6,-16.3 -16.6,-13.6 -17.5,-10.6 -19.1,-8.3 -18.6,-6.8 -17.7,-5.4 -16.4,-4.3 -15.0,-3.7 -16.1,1.3 -11.0,2.4 -8.1,-0.2 -4.5,-2.4 -0.3,-3.9 4.0,-4.6 7.4,-4.5 11.2,-3.8 14.4,-2.6 17.8,-0.8 19.4,-2.0 21.0,-2.7 22.8,-2.9 24.7,-2.5 30.3,-6.8 34.4,-11.5 37.7,-17.0 36.8,-19.0 36.9,-21.2 38.0,-23.5 40.3,-25.0 41.0,-30.4 41.0,-32.1 39.3,-33.4 37.8,-35.0 36.7,-37.0 36.0,-39.1 32.1,-38.2 31.3,-41.1"),    (13, 51.3, "64.4,20.5 64.7,20.8 65.8,19.5 63.2,17.6 62.1,18.9 64.2,20.7"),
    (14, 51.3, "59.9,25.1 60.1,24.9 58.2,22.9 57.0,24.0 58.9,26.6 60.1,25.4"),
    (16, 52.0, "69.1,-47.4 68.8,-46.8 69.9,-45.1 71.0,-45.8 72.0,-45.0 74.2,-46.0 68.7,-48.1"),
    (28, 53.3, "-20.6,33.3 -21.2,32.8 -24.4,36.8 -24.0,37.1 -24.2,37.4 -23.1,36.4 -21.9,37.3 -19.9,34.5 -20.9,33.7"),
    (37, 58.0, "72.0,7.8 71.7,10.7 73.9,6.1 75.6,1.5 73.4,4.3"),
    (42, 60.0, "-24.9,53.9 -24.9,53.6 -23.5,51.0 -25.0,50.2 -26.4,53.1"),
    (47, 62.0, "-31.9,46.3 -35.6,43.0 -35.8,43.2 -36.1,43.0 -37.6,44.5 -33.8,47.9 -32.4,46.3 -32.1,46.5"),
    (49, 62.7, "-33.8,47.9 -31.8,49.5 -31.5,49.2 -31.3,49.4 -29.6,47.1 -31.0,46.1 -31.6,46.6 -32.4,46.3"),
    (50, 64.7, "57.4,22.2 55.7,20.4 54.7,21.3 57.0,24.0 58.2,22.9 59.8,24.6 61.6,22.8 59.1,20.4"),
    (101, 58.5, "-41.7,11.8 -33.6,12.0 -32.7,15.3 -39.8,18.7 -40.6,13.9"),
    (102, 58.5, "-19.1,33.9 -16.9,35.6 -19.1,43.1 -24.4,38.9"),
    (103, 58.5, "58.7,-16.1 66.2,-17.2 66.7,-10.6 58.4,-12.4"),
    (104, 58.5, "49.4,8.1 56.7,12.2 52.8,17.2 47.4,10.6"),
]
ROUND = {29: 1.2, 39: 2.6, 40: 3.6, 41: .4}  # round halls: direction of their glazed half (radians, east over north)
TERRACE, HALL, TOWERS, LINKS = {0, 1}, {25, 26, 27}, {51, 52, 53, 54}, {101, 102, 103, 104}
STONE, JOINT, METAL, METAL2, FIN = lin("#CBB58A"), lin("#A8936B"), lin("#3A3F40"), lin("#4A5152"), lin("#2C3031")
COPPER, COPING, ROOF, BEAM = lin("#9DB5A9"), lin("#A7B3AC"), lin("#605F5B"), lin("#A9BDB4")
GLASS = [lin(c) for c in ("#46585C", "#54686C", "#3C4C51", "#6A7F83", "#7F9497")]
# Ways that lead through the building: middle line, half the width, height of the passage's ceiling.
PASSAGES = [
    ([(-7253.0, -7484.0), (-7248.5, -7490.4), (-7246.8, -7492.9), (-7242.8, -7494.4), (-7237.5, -7496.2), (-7235.4, -7497.2), (-7226.0, -7501.8)], 2.7, 41.3),  # gate of the west court
    ([(-7152.0, -7528.1), (-7143.4, -7524.3), (-7138.4, -7521.8), (-7126.5, -7515.8), (-7116.0, -7511.6)], 2.7, 42.4),  # gate of the east court
    ([(-7184.0, -7502.4), (-7166.0, -7506.3)], 1.7, 42.2),  # from the forecourt into the east court
    ([(-7231.0, -7561.6), (-7177.0, -7583.1)], 2.4, 39.2),  # promenade by the river, under the hall
]
WAYS = [(LineString(q).buffer(w, cap_style="flat", join_style="mitre"), y) for q, w, y in PASSAGES]
REPLACED = "rPcY rPcW rPfA rPfd rPf7 H9Rn rPeg rPeD rPem rPen rPfh rPff rPcr rPcq rPdD rPfG rPev rPcX rPfE rPfD rPf8 rPfb rPfC rPes rPei rPcP rPfy rPeF rPfc rPf9 rPdC rPcD rPeo rPcR rPfs rPcZ rPef rPeE rPcQ rPfi rPeG rPep rPfa rPfB H9Rm rPeC rPd4 rPfF rPeN rPd2 rPcS rPfz rPer rPfq rPdB rPeh rPco rPd6 rPfj rPd7 rPeO"


class Part:
    def __init__(self, k, y, plan):
        self.k, self.y = k, y
        self.poly = Polygon([(float(a) - 7200, float(b) - 7520) for a, b in (q.split(",") for q in plan.split())]).buffer(0)
        self.tight = self.poly.buffer(-.15)


def stretches(p, parts):
    """Outer walls of a part: point lists (left to right seen from outside) with the height where they come out of their neighbours."""
    for ring in rings_of(p.poly):
        ring = [np.array(q) for q in ring]
        for way, _ in WAYS:  # corners where a passage begins and ends
            out = []
            for a, b in zip(ring, ring[1:] + ring[:1]):
                out.append(a)
                x = LineString([a, b]).intersection(way.boundary)
                hits = [np.array(q.coords[0]) for q in (x.geoms if hasattr(x, "geoms") else [x]) if not q.is_empty]
                out += sorted((h for h in hits if min(np.hypot(*(h - a)), np.hypot(*(h - b))) > .03), key=lambda h: np.hypot(*(h - a)))
            ring = out
        ring = np.array(ring)
        n = len(ring)
        e = np.roll(ring, -1, 0) - ring
        ln = np.maximum(np.hypot(*e.T), 1e-9)
        w = np.degrees(np.arctan2(e[:, 1], e[:, 0]))
        turn = np.abs((w - np.roll(w, 1) + 180) % 360 - 180)
        out = np.column_stack([-e[:, 1], e[:, 0]]) / ln[:, None]
        mid = ring + e / 2 + out * .55
        low = np.array([max([q.y for q in parts if q is not p and contains_xy(q.tight, *c)], default=BASE) for c in mid])
        for way, y in WAYS:
            inside = contains_xy(way, *(ring + e / 2).T)
            low = np.where(inside, np.maximum(low, y), low)
        new = (turn > 32) | (np.abs(low - np.roll(low, 1)) > .1)
        start = np.flatnonzero(new)
        if not len(start):
            yield np.vstack([ring, ring[:1]]), low[0], True
            continue
        for i, j in zip(start, np.r_[start[1:], start[0] + n]):
            if low[i] < p.y - .4:
                yield ring[np.arange(i, j + 1) % n], low[i], False


def moved(line, d):
    e = np.diff(line, axis=0)
    n = np.column_stack([-e[:, 1], e[:, 0]]) / np.maximum(np.hypot(*e.T), 1e-9)[:, None]
    q = np.vstack([n[:1], n[:-1] + n[1:], n[-1:]])
    return line + d * q / np.maximum(np.hypot(*q.T), 1e-9)[:, None]


def resample(line, step):
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(line, axis=0).T))]
    k = max(1, int(round(s[-1] / step)))
    u = np.linspace(0, s[-1], k + 1)
    return np.column_stack([np.interp(u, s, line[:, 0]), np.interp(u, s, line[:, 1])])


def band(m, mat, line, y0, y1, col, off=0.0, q=None):
    line = moved(line, off) if off else line
    for a, b in zip(line, line[1:]):
        rect(q or m, mat, Frame.edge(a, b, 0)[0], 0, np.hypot(*(b - a)), y0, y1, 0, col)


def ledge(m, line, y, d, col, up):
    """Flat strip between a line and its shifted copy."""
    o = moved(line, d)
    for a, b, c, e in zip(line, line[1:], o[1:], o):
        P = [(v[0], y, v[1]) for v in (a, b, c, e)]
        T = [P[0], P[1], P[2], P[0], P[2], P[3]]
        m.add("trim", T if not up else [P[0], P[2], P[1], P[0], P[3], P[2]], col)


def curtain(m, line, y0, y1, rng, far, tall, on=.24):
    """Dark metal front: rows of windows, fins between them; the two top floors of the tall rings stand out."""
    grid = resample(line, 7.5 if far else 2.45)
    floors = max(1, int(round((y1 - y0) / (FLOOR * (1.9 if far and not tall else 1)))))
    h = (y1 - y0) / floors
    for i in range(floors):
        y = y0 + i * h
        d = 1.0 if tall and i >= floors - 2 else 0.0
        q = moved(grid, d) if d else grid
        band(m, "trim", q, y, y + 1.0, METAL2 if i % 2 else METAL)
        band(m, "trim", q, y + h - .5, y + h, METAL)
        room, bright = np.repeat(rng.random(len(q)), 2), np.repeat(rng.uniform(.4, 1.1, len(q)), 2)
        for j, (a, b) in enumerate(zip(q, q[1:])):
            f, L = Frame.edge(a, b, 0)
            hue = WARM if room[j] < on * .6 else WHITE
            m.add("glass", f([0, L, L, 0, L, 0], [y + 1, y + 1, y + h - .5, y + 1, y + h - .5, y + h - .5], 0), GLASS[rng.integers(5)], uv=lit(6, hue, -(bright[j] if room[j] < on else .03)))
            if not far:
                box(m, "trim", f, -.05, .05, y + .5, y + h - .3, 0, .34 if d or not tall else .2, FIN, "flr")
        if d and i == floors - 2:
            ledge(m, grid, y, d, METAL, False)
        if d and i == floors - 1:
            ledge(m, grid, y1, d, ROOF, True)


def ashlar(m, line, y0, y1, far, glow=.55):
    """Sandstone, lit from the ground at night."""
    top = lambda h: glow * np.exp(-(h - max(y0, 38)) / 11)  # noqa: E731
    with lit_parts(m, WARM, top) as q:
        k = 1 if far else max(1, int(np.ceil((y1 - y0) / 6)))
        t = np.linspace(y0, y1, k + 1)
        for a, b in zip(t, t[1:]):
            band(m, "x", line, a, b, STONE, q=q)
    if far:
        return
    for y in np.arange(y0 + 1.2, y1 - .3, 1.2):
        band(m, "trim", line, y, y + .035, JOINT, .012)
    if len(line) == 2 and np.hypot(*(line[1] - line[0])) > 5 and y1 - y0 > 9:  # slits in the ends of the rings
        f, L = Frame.edge(line[0], line[1], 0)
        for i, y in enumerate(np.arange(y1 - 4.2, max(y0, 39) + 2, -FLOOR)):
            x = L * (.62 if i % 2 else .55)
            rect(m, "glass", f, x - .4, x + .4, y, y + 2.4, .02, GLASS[2], np.tile([[WHITE, -.03]], (4, 1)))


def dome(m, far):
    seg = 24 if far else 60
    P = [(28.0, 55.4), (27.0, 57.2), (23.8, 57.3), (23.6, 59.0), (19.2, 58.0), (18.3, 58.0), (17.9, 60.9), (11.4, 58.8), (10.0, 58.8), (9.4, 60.7), (7.6, 59.5), (6.2, 59.5), (5.6, 62.4), (.05, 62.7)]
    for i, (a, b) in enumerate(zip(P, P[1:])):
        riser = b[1] - a[1] > 1.2
        if riser:
            revolve(m, "glass", DOME, [a, b], seg, lin("#7F9A97"), hue=WARM, power=-.55)
        else:
            revolve(m, "trim", DOME, [a, b], seg, shade(COPPER, 1.0 if i % 2 else .9))
    for k in range(12):  # the hall's roof hangs from these beams
        a = np.radians(k * 30 + 1)
        d = np.array([np.cos(a), 0, -np.sin(a)])
        f = Frame(np.array(DOME), d)
        box(m, "trim", f, 3.5, 29.5, 61.6, 62.4, -.4, .4, BEAM, "fbrtd")
        if not far:
            for r in (12.0, 19.5, 25.5):
                for s in (-1.4, 1.4):
                    tube(m, "trim", [f(r + s, 58.6 if r < 25 else 57.2, 0), f(r, 61.7, 0)], .17, BEAM, 4, caps=False)
        box(m, "trim", f, 28.7, 29.4, 55, 61.6, -.4, .4, BEAM, "fblr")
    revolve(m, "trim", DOME, [(3.6, 62.0), (3.6, 63.2), (.05, 63.6)], 12 if far else 24, BEAM)


def build(far, ground, lod):
    cx = Ctx(far, ground, lod)
    m = cx.m
    m.group, m.eave, m.base = "landtag", 70, BASE
    rng = np.random.default_rng(1988)
    parts = [Part(*p) for p in PARTS]
    walls = Mesh()
    for p in parts:
        if far:
            p.poly = p.poly.simplify(.9)
        tall = p.y > 61 and p.k not in TOWERS
        for line, low, closed in stretches(p, parts):
            if not far:
                for a, b in zip(line, line[1:]):
                    rect(walls, "x", Frame.edge(a, b, 0)[0], 0, np.hypot(*(b - a)), low if low not in {q.y for q in parts} else low - .5, p.y, 0, STONE)
            L = float(np.hypot(*np.diff(line, axis=0).T).sum())
            e = np.diff(line, axis=0)
            w = np.unwrap(np.arctan2(e[:, 1], e[:, 0]))
            bent = L > 5 and abs(w[-1] - w[0]) > np.radians(6)
            if p.k in ROUND:
                c = np.array(p.poly.centroid.coords[0])
                side = [np.cos(np.arctan2(-(q[1] - c[1]), q[0] - c[0]) - ROUND[p.k]) > 0 for q in (line[:-1] + line[1:]) / 2]
                i = 0
                while i < len(side):
                    j = i
                    while j < len(side) and side[j] == side[i]:
                        j += 1
                    piece = line[i:j + 1]
                    if side[i]:
                        curtain(m, piece, low, p.y, rng, far, False, .4)
                    else:
                        ashlar(m, piece, low, p.y, far)
                    i = j
            elif p.k in TERRACE:
                curtain(m, line, max(low, p.y - 4.4), p.y, rng, far, False, .6)
            elif p.k in LINKS:
                curtain(m, line, low, p.y, rng, far, False, .8)
            elif bent and p.k not in TOWERS:
                curtain(m, line, low, p.y, rng, far, tall and low < 50, .5 if p.k in HALL else .24)
            else:
                ashlar(m, line, low, p.y, far)
            band(m, "trim", line, p.y - .05, p.y + .4, COPING, .04 if not (tall and bent and low < 50) else 1.03)
        if p.k == 99:
            flat(m, "stone", p.poly, p.y, ROOF)
        elif p.k in ROUND:
            c = p.poly.centroid
            r = np.sqrt(p.poly.area / np.pi)
            revolve(m, "trim", (c.x, 0, c.y), [(r, p.y + .1), (r * .45, p.y + 1.0)], 16 if far else 36, COPPER)
            revolve(m, "trim", (c.x, 0, c.y), [(r * .45, p.y + 1.0), (.05, p.y + 1.2)], 16 if far else 36, lin("#454B4B"))
        else:
            flat(m, "stone", p.poly, p.y, ROOF if p.k not in TERRACE else lin("#8D8A82"))
        flat(walls, "x", p.poly, p.y, STONE)
    dome(m, far)
    whole = unary_union([p.poly.buffer(.05) for p in parts])
    for way, y in WAYS if not far else []:
        with lit_parts(m, WHITE, .5) as q:
            flat(q, "x", way.intersection(whole), y, lin("#B5B2A8"), up=False)
        flat(walls, "x", way.intersection(whole), y, STONE, up=False)
        inner = way.intersection(whole)
        for g in inner.geoms if hasattr(inner, "geoms") else [inner]:
            r = rings_of(g)[0][::-1]
            for a, b in zip(r, np.roll(r, -1, 0)):
                c = (a + b) / 2
                if way.boundary.distance(Point(c)) > .05 or not contains_xy(whole.buffer(-.2), *c):
                    continue  # the open ends
                for k, mat in ((m, "stone"), (walls, "x")):
                    rect(k, mat, Frame.edge(a, b, 0)[0], 0, np.hypot(*(b - a)), BASE, y, 0, shade(STONE, .7))
    # glass roof over the entrance
    k = np.radians(np.linspace(35, 175, 6 if far else 15))
    c = np.array([-7194.6, -7503.7])
    ring = lambda r: np.column_stack([c[0] + r * np.cos(k), c[1] - r * np.sin(k)])  # noqa: E731
    flat(m, "water", Polygon(np.vstack([ring(14.3), ring(7.5)[::-1]])), 44.6, lin("#93A6A6"))
    if not far:
        for a, b in zip(ring(14.3), ring(7.2)):
            tube(m, "trim", [(a[0], 45.2, a[1]), (b[0], 44.5, b[1])], .09, COPING, 4)
        q = ring(7.5)
        tube(m, "trim", [(x, 44.6, z) for x, z in q], .1, COPING, 4)
    # round steel sculpture in the forecourt, a slanting disc
    t = np.radians(np.linspace(0, 360, 13 if far else 41))[:-1]
    disc = Polygon(np.column_stack([-7176.1 + 7.05 * np.cos(t), -7468.6 + 7.05 * np.sin(t)]))
    rust = lin("#6B4238")
    top = lambda x, z: 40.0 + (np.asarray(x) + 7176.1) * .11  # noqa: E731
    flat(m, "trim", disc, top, rust)
    r = rings_of(disc)[0]
    for a, b in zip(r, np.roll(r, -1, 0)):
        f, L = Frame.edge(a, b, 0)
        quad(m, "trim", f, (0, 38.6, 0), (L, 38.6, 0), (L, float(top(b[0], b[1])), 0), (0, float(top(a[0], a[1])), 0), shade(rust, .7))
    cx.solid(disc, 38.4, 40.2)
    cx.col += [q[0] for v in walls.b.values() for q in v]
    cx.replaced += ["DENW20AL0000" + i for i in REPLACED.split()] + ["DENW20AL00018pmY"]
    return cx


NOTES = {"farDistance": 380}
CREDITS = """Landtag Nordrhein-Westfalen, state of 2005. Own model, built in code (tools/bake/landmarks/landtag.py).
Plans and heights: building model LoD2, terrain model DGM1, surface model nDOM50, aerial photo DOP of Geobasis NRW, Datenlizenz Deutschland - Zero - 2.0.
Proportions, divisions and colours after open photos from Wikimedia Commons (list: game-data/reference-photos/landmarks/landtag/CREDITS.txt); no photo is part of the model.
"""
