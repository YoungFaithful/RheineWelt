# Signs of the bus and tram stops as they stood in 2005

Research of 2026-12-26 for issue 50. Marks as in [transit-2005.md](transit-2005.md): **[S]** seen in a source, **[L]** likely, concluded, **[?]** not found.

No photograph found shows a stop sign in 2005 itself. The nearest ones are of 2007 to 2011. A press report says the sign with the yellow border was the old one until the change of 2016. So the forms below are the ones of 2005 **[L]**.

## What stood there

- **Sheet in a yellow frame**, at bus stops and at tram stops further out. A white sheet, taller than wide, made of single strips, held left, right and below by a yellow metal frame; a thin grey post in the middle under it, with a yellow socket. From the top: the round H (green ring and letter on yellow, traffic sign 224), the name in black, one strip per line with number and destination, two lines side by side at busy stops, and a last strip with the marks of the transport association and the company's name in plain letters. [S: 1, 2, 3, 4]
- **Lit box** on a thick grey post at tram stops in the centre (Heinrich-Heine-Allee, Steinstraße). Four white sides in a grey metal frame, the H, the name, "Bahnsteig" and its number, lines in two columns, a green band at the foot. [S: 5, 6] That it was lit from inside is concluded from its depth. [L]
- **A case on the post** at the height of the eyes. In picture 1 it is orange and seen from behind; that it held the timetable is concluded. [L]
- **Green bins** hang on the same posts [S: 1, 5]; the street kit had them already.
- **Shelters**: dark frame, glass, flat pale roof [S: 1, 7]; the street kit's shelter stands for them.

## What the game does

- The box stands at tram stops within 2.2 km of Heinrich-Heine-Allee, the yellow frame everywhere else. The border is a guess between the few stops in the pictures. [L]
- Names, platform numbers and places come from the map, lines and destinations from the game's lines of 2005 (`content/traffic/`). A pole gets the lines that halt nearest to it on its side of the road. Where none does, the plain three-digit numbers of today's map stand without a destination; lettered lines (U71, M3, SB50) are left out. About one pole in five shows no line.
- A tram stop more than 20 m from any road has its post beside the track, right of the way the track is drawn in the map.
- A bus stop whose map entry says "shelter" gets one, also where the shelter has no entry of its own.
- **The timetables** (switch `stopTimetables`) are those of today for every line of the sign that still calls there and goes the same way on. Lines of 2005 that no longer do (the 701 and most stops of the 784 in Benrath) hang with their researched times of 2005, moved by the driving time from Benrath S or Reisholz S at 20 km/h: approximate, marked by a negative number in `content/traffic/timetables.json`, not on the sheet. A line with neither is left off the sheet. A pole whose sign names no line gets today's lines with a plain three-digit number at its own platform, at most eight; where there are none either (lettered lines, the U lines, stops no longer served) the sheet says that no timetable hangs there. So the destination on the sheet can be newer than the one on the sign: "Josef-Kürten-Platz" is the "Südallee" of 2005. Monday to Thursday are the times of Wednesday 13 January 2027, a school day.
- **Not copied:** the emblems of company and association, the fare zone's mark. The company's name is plain lettering through `src/core/names.ts`: "Düssellinie", the real one only in a private build.

## Sources

Looked at only; none of these pictures is in the game or the repository. All on Wikimedia Commons, `https://commons.wikimedia.org/wiki/File:…`

1. `Bushaltestelle Benrather Marktplatz 1.jpg`, 2 January 2011, Velopilger, public domain
2. `Marktplatz10.jpg`, 2 September 2009, Velopilger, public domain
3. `701 Linie.jpg` (Urdenbacher Allee), 14 July 2011, Velopilger, CC BY-SA 3.0
4. `Buslinie 730 Benrather Marktplatz.jpg`, winter 2010/11
5. `GT8S Duesseldorf.jpg` (Heinrich-Heine-Allee), 21 July 2008, Michael Driesch, public domain
6. `Berlinerallee-d.jpg` (Steinstraße), 8 January 2008, A.Savin, CC BY-SA 3.0
7. `Bushaltestellen in Benrath 3.jpg`, 2 January 2011, Velopilger, public domain
8. The change of the signs in 2016, the old one with yellow border and single strips: https://www.ddorf-aktuell.de/?p=7615 (29 July 2016)
