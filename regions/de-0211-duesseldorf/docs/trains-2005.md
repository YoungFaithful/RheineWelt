# Trains of 2005: what ran, and what the shapes are made from

What the bodies in `src/traffic/stock/` show. Trams and buses: `docs/research/public-transport-looks.md`.
The photographs were looked at only: they are not part of the game and not used as textures.
**[L]** = concluded, not stated by a source.

## S 6

**Electric engine of class 143 with S-Bahn coaches ("x-Wagen"), pushed or pulled.**

- The engines of class 143 took over from class 111 in the middle of the 1990s; the coaches left the S 6 in December 2014,
  when class 422 took over the whole line [T1]. So both ran in 2005.
- Class 422: in service from November 2008 [T2]. Not in 2005.
- Class 420: on this line from 1974 [T2], then replaced by the coaches from 1981 on [T1]. It came back to the network in 2004 [T2],
  but the network's page of 2007 names it only for S 7 and S 9 (`transit-2005.md`, S10). Not used here **[L]**.
- Paint: the coaches ended in traffic red with light grey doors [T1]. A photograph of December 2006 shows such a cab car on
  the S 6 at Düsseldorf-Hellerhof [T4]. How many coaches still wore the older colours in 2005 is not known; the game has red ones only.
- Number of coaches: three to five in the network [T2]. The game keeps three, one of them with the cab.

| | In the game | Source |
|---|---|---|
| Engine | 16.64 m, bogies 8.5 m apart with 3.3 m between the axles, wheels 1.22 m, ribbed sides, two collectors with one arm | [T3] |
| Coach | 24.5 m, 2.87 m wide, floor 1 m, bogies 17.5 m apart with 2.5 m between the axles, three double doors a side | [T1] |
| Coach with cab | 25.26 m, the rest as above | [T1] |
| Colours, windows, lamps, mask of the cab, doors | read off the photographs | [T4, T5, T6] |

The engine's place at the Cologne end, the colour of the seats and the boxes under the floor are the game's own choice. The
railway's emblem is left out; the panel on the engine's front where it sits is plain red.

## U lines

**Two coupled high-floor cars of the type B80D** (`src/traffic/stock/lightrail.ts`, formation `PAIR`).

- The type ran on U70 and U75 to U79 [T7, T8]; cars 4001 to 4012 date from 1981, 4101 to 4104 from 1986, 4201 to 4288 from 1984 to 1993 [T7]
  ([T8] gives slightly other years). A photograph of June 2006 shows two coupled ones on the U78 [T9].
- The older GT8SU (eight axles, 32 to 36 cars) ran as well, mostly on U75 and one or two more lines; sources differ [T10]. Not in the game.
- Paint: white band on dark red, darker than elsewhere in the state [T7], as on the second car of [T9]. Many cars wore
  advertising all over; the game has none.

| | In the game | Source |
|---|---|---|
| Car | 28 m, 2.65 m wide, three bogies 10 m apart with 2.1 m between the axles, 80 km/h by type | [T7] |
| Roof | 3.35 m, its covers up to 3.6 m, collector up to the wire at 5.42 m in the open and down to 4.35 m in the tubes | [T7] says 3.36 m; how far a real one comes down is own choice |
| Doors | two folding double doors on each side of each half, steps in the skirt | [T9, T11] |
| Front | one wide pane with a cloth sign behind it, red bumper with square lamps, automatic coupling | [T9, T11] |

The operator's name stands small on the skirt, through `src/core/names.ts`: the default build leaves it out. Badges are left out in every build.
The colour of the seats and the boxes under the floor are the game's own choice.

## How they sound

Everything is worked out in code from speed, pull and brake (`src/traffic/rails/sound/`); no recording of a real vehicle was used
or measured. The drives are from the sources, every pitch and loudness beside them is **[L]**.

| Kind | Drive | So in the game |
|---|---|---|
| U car B80D | three-phase motors, 2 x 220 kW; brakes with its motors, with spring brakes let go by air, and magnets on the rail [T7] | an inverter that sings upwards in steps as it pulls away, and downwards as it brakes |
| Low-floor trams | three-phase motors with an inverter **[L]** | one steady high note with others gliding away from it |
| Articulated tram of the seventies | motors with brushes, resistors switched step by step **[L]** | growl, whine of the gears, clicks of the switch, a humming machine set at rest |
| S 6, engine of class 143 | four single-phase motors, step switch with 30 steps, fans for motors, transformer and resistors, air brake with blocks [T3] | hum of 33 and 100 hertz, steps, fans that follow slowly; in the coaches and in the far cab almost only wheels |

Horn, warning tone and chime are the game's own; the chime is not that of any operator. Doors, bell and beeps are from the
sound pack in `CREDITS.md`.

## The driver's cabs

Made in code (`src/traffic/rails/cabin/`). Walls and panes follow the bodies above; the photographs were looked at only. No lettering of a maker anywhere.

| Cab | From a source | Own choice **[L]** |
|---|---|---|
| Engine of class 143 | desk on the right in pale brown; from left to right a screen, two large round dials with small lamps under them, a double and a small pressure gauge; drum with a lever at the left hand, toggles beside a tray, telephone and more toggles on the left wing, two brake valves on a console at the right wall, microphone on a bent neck [T12, T13] | scales; which dial shows what; screen shows line and stops; blue, yellow and red lamp of the train protection |
| S-Bahn coach with cab | two panes, driver's window [T4, T5] | the same desk as in the engine: no photograph of it found |
| U car B80 | the driver sits in the left half, wide pane divided in the middle [T14: a car of the same family in Bonn] | the whole desk: one lever for power and brake, volts, amperes, speed, air; no photograph of it found |
| Tram of the seventies | crank with a wooden knob over a round plate with notches for power and brake [T15]; black plate with three round instruments and rows of lit buttons, wooden front, pale green shelf, box for line and stops, wheel at the side [T16: an older tram of the same maker in Frankfurt] | measures and colours; where each thing is |
| Low-floor trams | round speed dial to 80 beside lit buttons and a screen, in one dark panel [T17: a later one of the same family in Budapest] | lever, wings with buttons, volts and amperes; the newer one has a second screen |

The signal lamps on the desk repeat the next traffic light or signal of the game; the real trams had none.

## Numbers on the cars

Every car carries one of a small set of numbers (`NUMBERS` in `src/traffic/stock/view.ts`), the same at both its ends. Read off
photographs: engine 143 039, trams 2016, 2670, 2673 and 3303, U cars 4205, 4206, 4220, 4224, 4235, 4250, 4260 and 4266. The other
trams and engines are chosen in between; that each of these ran here in 2005 is not claimed.

## Sources

- **T1** https://de.wikipedia.org/wiki/X-Wagen
- **T2** https://de.wikipedia.org/wiki/S-Bahn_Rhein-Ruhr
- **T3** https://de.wikipedia.org/wiki/DR-Baureihe_243
- **T4** https://commons.wikimedia.org/wiki/File:Bf-d-hellerhof.jpg (A. Savin, 14 December 2006, CC BY-SA 3.0)
- **T5** https://commons.wikimedia.org/wiki/File:X-Wagen-Steuerwagen.jpg (Bene, 6 September 2007, CC BY-SA 3.0)
- **T6** https://commons.wikimedia.org/wiki/File:D%C3%BCsseldorf_Rath_DB_143_039-6_als_S6_naar_Essen_(13173019865).jpg (Rob Dammers, 8 March 2014, CC BY 2.0)
- **T7** https://de.wikipedia.org/wiki/Stadtbahnwagen_B
- **T8** https://de.wikipedia.org/wiki/Stadtbahn_D%C3%BCsseldorf
- **T9** https://commons.wikimedia.org/wiki/File:Rheinbahn_D%C3%BCsseldorf_U78_Messe.jpg (Johann H. Addicks, 5 June 2006, CC BY-SA 3.0)
- **T10** https://en.wikipedia.org/wiki/D%C3%BCsseldorf_Stadtbahn
- **T11** https://commons.wikimedia.org/wiki/File:S01_274_Bf_D%C3%BCsseldorf-Benrath,_ET_4206.jpg (Falk2, 13 September 2010, CC BY-SA 4.0)
- **T12** https://commons.wikimedia.org/wiki/File:L08_851_Bf_Leipzig_Hbf,_F%C3%BChrerstand_143_175.jpg (Falk2, 20 September 2026, CC BY-SA 4.0)
- **T13** https://commons.wikimedia.org/wiki/File:F%C3%BChrerstand_DR_243.jpg (FellTiger, 19 September 2010, CC BY-SA 4.0)
- **T14** https://commons.wikimedia.org/wiki/File:I10_923_F%C3%BChrerstand_ET_7755.jpg (Falk2, 6 April 2013, CC BY-SA 4.0)
- **T15** https://commons.wikimedia.org/wiki/File:Gt8_Kurbel.JPG (3268zauber, CC BY-SA 3.0)
- **T16** https://commons.wikimedia.org/wiki/File:M-Wagen_102_Fuehrerstand_01082009.JPG (1 August 2009, CC BY-SA 3.0)
- **T17** https://commons.wikimedia.org/wiki/File:Budapest,_Combino_villamos,_24.jpg (Random photos 1989, 19 February 2023, CC BY-SA 4.0)
