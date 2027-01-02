# Making a place look real: what we learned in Benrath

For whoever brings a new town or a new quarter into the game and wants it to look like the place, not only to stand where the map says. Everything here comes from a few days of work on four tiles around Schloss Benrath with coding agents on one Mac. Numbers are what we measured there; treat them as a starting point and correct this page with what you find.

How to get a region running at all is in [new-region.md](new-region.md). How to direct agents is in [working-with-agents.md](working-with-agents.md). This page is about the look.

## The short version

1. **Clean before exact.** Exact data gives an untidy town. Where the data frays, build what a planner would have built there.
2. **A town is made of types, not single cases.** Kerb, hedge on the plot line, parking bay, traffic island, plinth, down pipe: get the recurring parts right and most streets are right.
3. **Let an architect derive the rules before anybody builds.** An agent in the role of an architect looks at the place, writes down why things stand where they stand, and hands the builder a draft with rules. This was one of the two largest steps.
4. **Build things as models with Blender, by script.** The other largest step: trees, bins, signs, trams, a statue, written as text and made again at any time.
5. **Look at the real place, describe it in words, compare, write a rule.** Six such comparisons gave about sixty rules. Forty-two design papers before them gave none.
6. **Polish the places you show.** A few places that hold up from every angle are worth more than a whole town at half quality.
7. **One fault, one issue, one builder, one small pull request.** Large collective jobs deliver nothing for hours.

## 1. Clean before exact

- The ground comes from a height grid with 2 m between points. Its small errors become wavy pavements and yards that look like hills. Flatten each plot or connected surface to a plane through its border; the street side leads. Keep real features (ramps, banks, walls).
- Water needs a level of its own. The palace moat was level at 0.4 % of 824 cross-sections before the fix and at 98.1 % after. One level per pond, set by hand or by rule.
- Ground kinds from raster data give patches with bays, tongues and rings. A side street looked about 9 m wide where the real one has about 5.5 m.
- Curves keep every corner of the map line unless you fit one smooth curve through the points; kerbs, lane lines and pavements must follow the same curve.
- Five questions at every spot: What is the place for? Level or sloped? Texture or calm surface? Does it fit its neighbour? If unsure, the simpler choice.

## 2. Types, not single cases

What was missing was seldom a building. It was the ordinary parts:

- kerb of long stones, lowered at drives; hedge on the plot line; hoops at a green strip; parking bays; plinth, window sill, parapet, down pipe; switch boxes at house walls; bottle banks
- a traffic island is a type: drop shape, kerb all round, a paved rim, ground cover. In the data it is "some paving and some grass"
- parked cars stand in one line with half a metre between them. Order is a feature no data source delivers
- every house door has a path to the street, every garage a drive
- trees in a town never stand in asphalt or slabs; they stand in a pit or a strip
- evergreen hedges and conifers carry the street in winter

## The architect who derives the rules

A builder that is handed "make the station better" adds things. A builder that is handed an architect's draft builds a place. So before a builder starts on a place or a kind of thing, one agent takes a role and writes a short draft:

- **The role fits the subject:** architect for buildings and squares, road engineer for carriageways and drainage, arborist for trees, landscape planner for banks and parks, lighting planner for lamps, bridge designer for bridges.
- **It asks why, not what:** why does this stand here? Guide strips run along the platform edge because people who cannot see need the edge. A bin stands where people wait. A sign stands where a rule begins. A drain sits at the low point of the kerb.
- **It writes rules, each with its reason,** in a form a builder can check with a number or with yes or no, and places every detail where its reason puts it.
- **Where the data is unclear it makes a design of its own** instead of asking: this is how I would solve this corner.
- **Judgement calls stay with the agents.** Give the goal and the owner's words; do not hand them a lookup table of what is "likely".

Things placed by a reason look right; things placed by chance look scattered. For small disorder (bins never stand quite straight) use a random value per item within a narrow range, not random places. The rules of all architects together became the rule book below, and an auditor in the same spirit checks finished pictures against it.

## 3. A rule book for what may meet what

Faults that the eye finds first are combinations: lawn that bends into water, an asphalt rectangle across slabs, three greens in one picture. We wrote one rule book and made it binding for every builder. Its shape is worth copying:

- **Which ground may meet which, and with what edge** (kerb, edging stone, a row of setts, a cut lawn edge, a wall, never). As a table.
- **Smallest piece:** no piece of ground under about 4 m² or narrower than 0.5 m; it joins the neighbour with the longest shared border. One surface owns every patch.
- **At most three ground kinds** in any 10 m circle. One footway has one paving between two junctions; one plot has one drive paving.
- **Colour families** with ranges measured in the finished noon picture, not in the source: lawn, hedge, asphalt, slabs, kerb, gravel, stone, plaster, brick, roofs. Long and short grass in one picture have one colour. A house row takes one roof family and at most two plasters.
- **What may stand where, and how things end:** a railing runs through or ends at a post; a wall ends in a pier; a path ends at something.

Every rule can be answered with a number or with yes or no, so an agent can check it.

## 4. Look at the real place

The method that gave most rules:

1. Look at the real spot (go there, own photos, freely licensed photos).
2. Describe it in words, element by element, detailed enough that somebody could draw it.
3. Take the same spot in the game from the same angle.
4. Compare in three columns: real, game, rule. The rule is for all places of that kind, not a copy of one place.

Freely licensed photos are kept outside git with their source and licence. Shop types yes ("restaurant"), brands and logos no.

A description is good enough when an image generator can make the scene recognisable from it. Such generated pictures (a few cents each) are useful as a target look for a builder. They must never decide the design of a real building: the palace follows photos and map data.

## 5. Models with Blender by script, pictures for grain

The hack that changed the look most: an agent writes a Python script, Blender runs it without a window (`blender --background --python …`) and writes the model. Nobody models by hand and nothing is downloaded.

- **Everything is text.** The script lies in the repository, the model can be made again at any time, and a review reads a diff instead of opening a file.
- **One script, many variants.** Seven tree species, several growth shapes each, three sizes, bare and in leaf; a random value per item gives variety without new work.
- **Near and far from one source.** A bin has about 1,850 triangles close by and 160 far away; a large tree 11,900, 3,000 and 600. The script writes all of them.
- **Real form takes light and shade by itself.** That is why a modelled bin, sign back, kerb stone or statue looks right at every hour, and a picture of one does not.
- **Works for the local things** that make a town recognisable: its stop signs, lamps, bins, trams, railings, monuments. Build them after photos you may use.
- **Know the price:** models are quick to build and slow to load (54 MB for the trees). State file size and frame time.

- Generated pictures worked as leaves, bark and target look. As house fronts they turned houses violet, and generated faces came with worse hair.
- The ground uses all 16 texture slots of the graphics card. A new ground kind has to be computed, not painted.
- Trees in a town are often slim; the broad, leaning and twin-stemmed ones belong in parks and woods. Neighbours in a row should not have the same shape.
- The machine builds the right form faster than the right irregularity: bark without relief, leaves as flat cards, stone without wear are what the eye finds first.

## 6. The eye beats the measurement

- Two hours of a person playing found more than every test: white bus wheels, fence stubs without a connection, hair like a cap. Almost none of it had shown in a test or report.
- "Measured good, seen bad" happens: shadows drawn to 14 m with unchanged program count were still judged not good.
- Take pictures at fixed places and angles, before and after, same weather, same date and hour. Set the date in the game: with the game clock off you get winter light. Check that the scene has finished loading before you trust a frame; under load, half-loaded frames look like faults.
- For show pictures the view distance may be raised; say so in the caption, players do not get it.
- Beauty has a price, state it in every pull request: frame time at the same spot on and off, draw calls, load time, file size. All improvements together cost 2 to 4 ms a frame at three of four spots; trees alone about 2 ms and 54 MB.

## 7. Which agents we use for what, and the loop

One main session directs; it builds nothing large itself. Around it:

| Agent | Does | Hands over |
|---|---|---|
| **Planner in a role** (architect, road engineer, arborist, landscape planner, lighting planner, bridge designer, facade planner) | looks at the place and the data, derives rules with their reasons, drafts what stands where | a draft a builder can build from; no code |
| **Photo collector** | finds freely licensed photos of a place, notes source and licence | a folder outside git with a source list |
| **Builder**, one per piece of work, own worktree, branch and port | builds one thing behind a switch, takes its own before/after pictures, measures cost | commits, picture pairs, a report: seen, measured, read in code, not checked |
| **Blender builder** | writes model scripts for things (bins, signs, trams, statues, trees) | scripts, models near and far, pictures from several angles |
| **Picture taker** | takes show pictures and clips at fixed cameras | pictures; nothing else changes |
| **Comparison critic** | compares a game picture with the target look or the real place, element by element | a list: real, game, rule |
| **Consistency auditor** | checks finished pictures against the rule book (grounds, colours, ends) | faults with place and rule |
| **Integrator**, one only | merges every branch into one preview, runs typecheck and the near tests on the merged tree, retakes the fixed frames | a served preview a person plays, and a list of what looks different after the merge |

The loop, for one fault at a time:

1. **Find** one fault in a picture of a fixed place (a person's photo of the screen is the best source).
2. **Issue:** look into the open issues and pull requests; open one that says who, which branch, which files.
3. **Plan** where the fault is about what belongs there: a planner in the fitting role writes the draft.
4. **Build:** one builder, with a pass test written before it builds.
5. **Before and after:** the same camera, date, hour and weather, the two pictures side by side with labels. For a choice between looks, a sheet of variants next to each other. The pair goes into the pull request.
6. **Gate:** the main session looks at the diff and the pairs itself. What is not clearly better stays local with a note; what is better but has a side effect is said so.
7. **Small pull request** from fresh main, behind a switch if it can change the look for players, with its cost.
8. **Integrate** into the preview; a person plays it and photographs what is wrong. That is the next round's list.

When a builder waits for an answer, start the next one; never let the queue stand because one question is open.

What went wrong, so you can skip it:

- Twenty agents with browsers at once: load 30 to 80, a 90-minute job took four hours, tests timed out and reported faults that were none. Four to seven builders on one laptop, one browser each, own Vite cache each, never the full test suite by a builder.
- A clean merge is no proof (see working-with-agents.md). Run typecheck by exit code and the near tests on the merged tree.
- Agents estimate their own duration without looking at the machine's load. Report what exists, not what is planned.
- Every report says what was seen, what was measured, what was only read in code and what was not checked. Without that nobody trusts a report for long.
- The most effective rules were one-liners from a person: "clean before exact", "code before pictures", "less real but coherent", "what would fit best here?".

## 8. Lessons belong in the repository

A lesson that stays in an agent's notes is lost when its session ends. Each pull request that taught something adds it where the next person looks:

- how a part works and what to watch: its page in `docs/dev/`
- a rule for all places of a kind: this page, or the rule book once it is in the repository
- a fault of the data or the bake: an issue with the label `area: world`

## 9. Rules the builders brought back

Each builder ends with a short list of rules that hold beyond its own place. These are the ones that came up more than once or cost us a round.

**Ground and paving**
- A dark line at a multiple of 500 m is a height step between two tiles. Fix the height, do not hide the line.
- Anything averaged along a line must return to a shared height at the tile border.
- If a kerb moves, lay the ground behind it and under the gutter again.
- Two-colour paving is grey and pale, never black and white, and each stone is worn differently. Grit needs trodden, loose and single-stone parts, no grid.
- Rain water lies in long thin strips along wheel tracks and kerb, with soft edges.
- Read widths, kerbs, lines and islands off the open aerial photo before you build the ground of a place ([ground-from-aerial.md](dev/ground-from-aerial.md)). At 10 cm a pixel it does not show which stones lie there.
- Look in the map for the reason before you lay a pattern: the red-brown field at a kerb was a cycle path, and the map had 350 stretches of it.
- Old paving is darker and uneven: the colour faded in places, the middle rubbed, dirt at the edges, now and then another stone. One clean red reads as new.

**Rules for the whole region**
- Count what a rule changes and look at its largest places, on and off, before you offer it. Ours for lawn at crossings paved 32,000 m², among it a long verge under trees.
- Compare with the state the request goes to, not with your preview: half of our "before" was a fault only the preview had.
- Balconies and parapets by rule need a wall behind every metre of them; on a stepped front they hang in the air.
- Look at the finished picture at full size, up to its edges. On a small overview we called a fault gone that was still there.

**Ground over tunnels**
- A map knows the road in a tunnel, and a ground plan made from it has asphalt over the whole tunnel. In a park that is a grey band 20 m wide nobody can explain. The ground over a tunnel takes what grows beside it, but the paths that cross it stay.

**Water and bridges**
- A picture from the air sees the deck, not what is under it. Whatever is read from it (ground classes, colours) is wrong under every bridge: look at each bridge once from the water.
- Three ways can meet high up on a footbridge. A meeting is the end of a road only if the ground is there too.
- The survey's heights are wrong under a deck as well: 5 to 15 cm over the water is enough for a pale shoal the shape of the bridge.
- A deck in the picture leans and throws a shadow, so what is left of it beside the bridge is a thin strip or an island. Look for small low islands beside the deck, not only for what lies under it.
- What grows by the map of the ground must ask for the ground, not for the highest floor: otherwise a footbridge over a lawn has a lawn on its planks.
- The survey also has a dam under every small bridge. Whoever follows the bed takes it for a weir: take humps out that are low again on both sides.
- Over a brook the survey saw the water, not the bed. Half a metre of water put on top made 58 km of brook more than a metre too wide. Fill a brook until it is as wide as mapped, no further.
- Try a cure that helps one place on all like it, and look at twenty of them side by side as maps, before it becomes a rule. Paving put back round one bridge was right there and gave round blobs of asphalt in the lawns of others.
- Before a landmark is built, turn the air photo so that it lies level and read every width off it in pixels. What a bridge is (a mast at one end or tubes from both) shows from the side only.
- A sentence about a fault can mean the game or the real place. Look at the aerial photo and the data before you build what it seems to ask for.

**Landmarks and statues**
- The survey decides the plan, photos decide heights and divisions; check the photo's scale against a second known height. Take side count and door direction from the air picture and photos, never from the older model.
- Start from the straightest side view and one known length. Look for the far side before mirroring the near one, and list what no photo shows. Never invent an inscription.
- A clock or a sign made of lamps is checked against a photo whose time is known, lamp by lamp, and read off the game's picture from where people stand, not off the code.
- Joints are part of the wall, not strips on it. Every recess needs a hole in the wall behind it. Window panes are never blue: mix pale blinds and dark rooms.
- Vary brick tone every half metre. Armour, hair and harness are separate bodies with sharp edges, not one smooth skin.
- A mapped fence along a monument's own railing is the same railing: draw one.
- Change near and far model together, move the solid part with the drawn part, keep props clear of doors.
- Floodlight fades upwards and stays below white: judge it at 23:00.
- State triangles near and far for everything you add, and what it costs in draw calls and shader programs with the part on and off.

**Motorways**
- Check lawns in summer: a blue air photo turns them teal.
- Give wood edges young growth; the laser survey misses it under the crowns.
- Take sign text and place from the map and log every place that was refused.
- Mend concrete per lane, not across the road. Lattice bars thinner than 10 cm vanish at a distance.

**Things that run through many tiles (wires, tracks, fences)**
- What must meet at a tile border may depend only on what both tiles know: the line itself, never the posts beside it. Test it with neighbouring tiles.
- A post belongs to the tile of the line it serves, not to the tile its foot stands in, or posts just over the border vanish.
- Run a placement rule over every tile of the city in a unit test before the first picture. Ours found masts in houses and wires through a depot in minutes; no camera would have passed there.
- Look at the class in the map before you filter by name: much of what everybody calls the tram is `light_rail`.
- Let the test look at what is drawn, not at the plan's own idea of it. Ours shared the plan's guess of how deep a bridge is, found nothing wrong, and hung wires through girders.
- Count what is there as well as what is wrong. A rule that leaves the wire out wherever it is in doubt has no faults and long gaps.

**Small bridges over brooks**
- A bridge is only seen as one when its water is seen going through: open the bed, leave the passage dark, keep bushes off the side view.
- First look for what stands there already, a baked deck or a headwall among the surveyed houses. We once built a second bridge under a real one.
- When you take something away, ask what comes to light below it. A pavement cut back left the map's asphalt as a grey tongue in the lawn; the colour of the ground has to change with the shape.
- A model on an offline drawing shows its form, never its surface. Judge the corner in the game before you call it done.
- Garden bushes come in many kinds, and every kind costs draw calls. A few kinds along a brook are enough.

**Taking pictures you can trust**
- Compare pairs only in the same light, and judge every place in summer, winter and dusk.
- Stop the clock while loading, set the weather, wait for the squares and the leaves, put the player off the road.
- Choose the camera so that unfinished houses fall outside the frame, instead of cropping afterwards. In July take dusk pictures at about 22:10; at 21:30 no window is lit.
- Judge from driver height and from a raised view, not only from below.
- Try a new camera on the empty place first: ours stood once in a tree and once in a bus shelter, and each cost a whole turn.
- To show that something throws light, take the same spot with it off. A bright ground alone proves nothing.
- Never edit source while a picture run is going.

**Measuring speed**
- Note mains or battery, load and swap beside every number; a laptop on battery or with a full swap gives numbers that mean nothing.
- Move the camera as the game moves (small steps per picture), or the game takes it for a jump and lays everything at once.
- One game browser at a time on a 16 GB machine.
- Give every picture script a hard limit that stops it, its browser and its server by their pids: closing the browser can hang and block everybody behind it.

**Ground from above**
- Derive the ground from a top view before you build it: the state's open aerial photos beside the game seen from above, then list where widths, surfaces, verges, islands and markings differ. Oblique photos mislead about what lies on the ground.
- A red-brown band on a pavement is the cycle path. Lay it from the map data, on the pavement or on the carriageway as the data say, never as decoration.
- A railing stands on the edge it guards. When a pavement moves, move its railing with it, and let the ground run whole under the railing.

**Before you call something done**
- Check that it is on for players. A fix behind a switch that is off shows in your test address and nowhere else; keep a list of such switches and take each pair with a plain player address.
- A pair proves only what is in both halves. Say which other changes were joined into the "after" side.
- Take the newest world pack and read main before work on a landmark, and name the place on the coordination issue first. We built a market square that had landed in main the same morning.
- Compare the lists of shader programs, not their count.

**Houses**
- Neighbours in a row differ from house to house; a whole row in one tone looks generated.
- The kind of a house (age and type) can be read from open data for most houses; one field per house serves fronts, depth and roofs better than three separate guesses.
- A wall keeps the material the survey names: plaster stays plaster, clinker stays clinker.

**From the night of 28 to 29 December**
- A missing value is no value. Where the map gives no surface, the field is absent, not false; a rule that reads "not tagged as paved" as "asphalt" turns a guess into a fact. Ask for the tag itself, and where it is missing keep what lies there.
- Asphalt on a footpath only where the map says so or a stated reason speaks for it.
- A rule found at one crossing is not a rule for the town. Before a rule for the whole region goes on, measure what it changes everywhere (ours would have paved about 32,200 m² of lawn strip) and look at five other places with it on and off.
- An air photo of 10 cm a pixel settles widths, bands and edges. It does not settle the stone: joints are not visible. Somebody who knows the street decides that.
- New paving looks freshly laid. A cycle band needs wear: darker, faded unevenly, rubbed where wheels run, dirt at the edges.
- Parts that reach out of a house (terraces, awnings) are checked against the trees in front of it.
- One browser for many builders needs a hard time limit in every turn script, which stops picture script, browser and server by their own process numbers and always gives the turn back. One script that hung on closing its browser held the line for five hours.
- Average draw calls over many frames; a single frame swings by about 200. Do not trust the first frame time after loading.
- Press pictures come from the game's photo mode, not from screenshots of the running game: at full size people and trees are coarse otherwise, and markers get into the frame.
- Before changing the order of drawing, rank the cost: leave out one part at a time in the running page and see what the graphics chip saves. Ours went to trees and shrubs, smoothing and ambient shadow; sky and draw order were within the noise.
- Let wall joints reach a little under the stones (2 mm), or single dark pixels show from afar.

## For a new region: the order we would take again

1. Get the region running ([new-region.md](new-region.md)).
2. Choose three to five places people know and will judge you by. Collect own or freely licensed photos of them.
3. Fix the ground first (levels, one owner per patch, kerbs, curves), then green (lawn, hedges, trees), then house fronts, then street furniture, then light and sky. Each later step looks wrong on a ground that is wrong.
4. Write the colour families of your town early (its brick, its plaster, its roof tiles, its paint on railings). Düsseldorf's ranges will be wrong elsewhere.
5. Build the local things as models: the stop sign of your operator, your bins, your lamps, your tram.
6. Let somebody who lives there walk through it. They will find in ten minutes what no map knows.
