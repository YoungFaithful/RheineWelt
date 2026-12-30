# Statues and monuments built by script

Example: the monument to Jan Wellem on the Marktplatz (switch `janWellem`). Horse, rider and armour come from `tools/bake/landmarks/jan_wellem_form.py`, which runs
inside Blender; plinth, letters, gilding and railing from `tools/bake/landmarks/jan_wellem.py`, which also writes the two files in `public/models/landmarks/`:

    uv run tools/bake/landmarks/jan_wellem.py --blender PATH            # both steps
    uv run tools/bake/landmarks/jan_wellem.py --keep DIR                # bronze from DIR/bronze-near.npz and bronze-far.npz, without Blender

## From free photographs to a shape

- The photographs decide the shape and stay outside the repository; the model holds no picture. `CREDITS.md` names who took them.
- Start with the picture that comes nearest to a straight side view: metres per pixel from one known length, then read off the outline. Good to about 5 percent. Check the
  result from the front and from an angle, against other photographs.
- Look for the far side before mirroring the near one. The first draft had a mane on the left of the neck because horses have one; two photographs from the front left show it smooth.
- What no photograph shows is built like the seen side and listed in the script's head as not seen. A text that cannot be read stays unreadable (worn flecks of gold): never invent an inscription.
- A body is a row of cross-sections joined by a spline, then carved along its normals. For thin things (baton, hoof, strap) use the rows as they are: a spline swings over and makes them bulge.
- Armour, harness, hair and crown are bodies of their own with sharp edges. One smooth skin over everything is what looked like melted wax.

## Bronze, marble and gold without a picture

- Everything wears the landmarks' `glass` material with its codes for lit walls (`src/world/landmarks.ts`): one mesh, one draw call per pass, no texture, no further shader program.
  Keep the vertex format of the other landmark files (position, normal, uv, four-part colour), or three.js builds a further program.
- The patina is vertex colour: pale green on top, dark in hollows (measured with rays from every corner), narrow dark runs down belly and legs. Small rivets lie half inside the body, so the rays call them black: give them a fixed colour.
- Judge colours in the game beside a photograph, not in Blender: the noon light here is bluer. Bronze, marble and iron all came out too cold and too pale at first (`VERDIGRIS`, `MARBLE`, `IRON`).
- Polished gold (code 4.375) mirrors the sky: ochre at noon, bright towards evening. In the far version give it one clear tone; shades of dark gold turn brown.
- Floodlight is the second uv coordinate, strongest at the foot and fading upwards. With one strength all over, the plinth glows like a lampshade and swallows the letters. Judge it at 23:00, not at 21:30 in July.

## Into the game

- `content/landmarks/finish.json` of the region: `cut` takes the old shape out of the published landmark, `extra` is the far version, `extraNear` the detailed one. The mesh has the same name in both files, otherwise both are
  drawn at once. They change places at `farDistance` times the share of the quality (medium: 120 m).
- Measure before setting the box of `cut` that nothing else of the building lies in it. It works on near and far files; look at both.
- The collision remains that of the bake. A visible shape may be narrower than it, never wider.
- A mapped fence along the monument's own railing is the same railing surveyed again. `railing` in `finish.json` holds the ring; `src/world/barriers/own-railing.ts` leaves out every fence that lies wholly within it.
- The baked railing of this monument stands up to 1.6 m north of the survey (12.57 x 11.2 m instead of 9.45 x 11.36 m). The model follows the bake because the collision stands there; put both right at the next bake.

## Cost and checking

| | near | far |
|---|---|---|
| triangles | 109,752 | 5,602 |
| file | 3.4 MB | 0.13 MB |
| textures | none | none |

In a test that lists meshes, the far file's triangles turn up a second time: every landmark has a stand-in that throws its shadow. Before taking a picture wait until the detailed mesh is there; the far one shows first and
looks finished from a distance. Look at the left rear, the far version close up, and a night picture too. Tests: `tests/unit/landmark-finish.test.ts`.

## Smaller works that stand several times: the lions of Schloss Benrath

Switch `statues`, script `tools/assets/props/lion.py` (Blender, `blender -b -noaudio --python tools/assets/props/lion.py`), places in `content/landmarks/statues.json`, drawn as one
instanced layer by `src/world/statues.ts`. The simple ones go by a box in `finish.json` as above.

- **Measure through the photo's own camera.** Set a camera so that a part of known size (here the slab) falls on its place in the photo, then read the other places through it. Guessed by eye, the
  head was too small and the rump 20 cm too short. Render from the same camera and lay the result beside the photo before going into the game.
- **Stone is relief, not paint.** Without pores a white figure is polished plastic. One set of pictures for all figures (`tools/assets/props/stone_pictures.py`, 512 px, 0.17 MB) holds a dense sandy
  grain of pits of 1 to 3.6 mm and one of 5 to 8 mm here and there, all of it in the normal map. White in white: a pit shows by its own shadow and never by a colour, else it reads as a spotted coat or as
  cheese. The mesh lays the pictures on from six sides, closer on level faces, where stone wears more. They go through `KitMaterials.repaint`, so no shader is added.
- **Corner colours** hold only what is larger than the mesh: dark creases and undersides, a little moss-grey in the deepest, a faint grey on top. Large patches read as dirt.
- **Look at the bare clay first** and only then at the thinned form. Torn lids, dark nicks and slots came from the thinning, not from the modelling.
- **Magnify the face for the thinning** (`magnified`, `warp` of `finish`): three times as large while the triangles are taken away, then back. Weights alone (`care`) shift too little.
- **Eyeballs and lids are own small pieces** (`eyes`, some 200 triangles an eye), set into the clay: no thinning blunts them.
- **Dents** in the clay must be wide and shallow; small sharp ones become dark nicks. What is smaller belongs into the pictures.
- **Strands of hair** are laid out along the bare form, their distance from it evened out over their length, each ending in a curl. Too thick, they melt into one lump; the groove between them is what is seen.
- **Dark triangles on level faces** (paws, slab) come from `groundContact`, not from the model: it takes every face that looks up for ground and judges it by its flat side. `?off=groundContact` shows the work
  without them. An evener slope hardly helped; the cure belongs in `src/world/ground-contact.ts`.
- **The far form** comes from a coarser clay, not from thinning the fine one: curls with holes between them cannot be thinned far enough.
- A new work needs a script, an entry in `statues.json`, a box in `finish.json` if the landmark holds a simple one, and a line in `CREDITS.md`. Only works that a free photograph shows.

## Figures of people: the garden of Schloss Benrath

Switch `gardenFigures`, script `tools/assets/props/figures.py` (`blender -b -noaudio --python tools/assets/props/figures.py -- plinth pan flora`), all on one shared plinth model.

- **Solve all cameras at once.** Mark the same places (knees, heels, corners of the plinth) in four or five photographs, take the focal lengths from the pictures' own data and let least squares find
  cameras and places together; the square plinth gives the scale. For Pan the places agree within 3 to 7 pixels. Then check the size against the photographer's eye: at a wrong scale it comes out at 2.1 m.
- **Build the pose from those places**, not from a standing body bent into it.
- **Compare in every camera**, outline over photograph. A pose that is right from the front may be 10 cm off from the side.
- **Give each part its own number of triangles** (`shares` of `finish`), and small places inside it one of their own (mouth, an animal's eyes). Weights and magnifying shift too little on a whole body.
- **A new even skin before the thinning** (`soft`): where the fine skin touches itself, edges have three or more faces and the thinning cannot remove them (247 on Pan, none afterwards). The form
  must be closed for it (`surface(True)`), else it comes out as a hollow shell. Cut off what is not needed only afterwards (`keep`).
- **Count each part after the thinning.** One pass of Blender's Decimate on a chosen group stops early, two or three reach the number; what is left over is then taken from every part alike, and the face
  came out with a third of its triangles. A mesh made from the thinned object brings the old group along: clear the groups after it is swapped in, not before.
- **Narrow grooves stay pale** if the search for light starts too far over the skin (`lift`): 3 to 5 mm for lips and fruit, not 12.
- **Cut stone keeps its edges** (`crisp`, and a sheet of its own from edge to edge in `block`). With normals shared over the edge, steps look melted.
- **Eyes of people need their own pieces** (`small_eyes`): the ball open in an almond, a fold over the upper lid. The lion's lids at a person's size read as closed eyes, the face as a mask.
- **When a detail is missing, look at the clay before blaming the thinning.** The goat's eyes lay behind its ears, and its curls stood so close that they were one ridge.
- **Strands need a groove**: some 2 cm apart, hardly blended, and no thinner than two steps of the clay.
- **Dirt sits where rain never washes**: a dark fringe in upright stripes under chin, wrist and arm, and in the hollows; feet and caps of plinths are bare and grey-green.
- **Measure dirt, do not judge it by eye**: compare the mean brightness of the same patch (jaw, neck, wreath, chest, knee) in the photograph and in a picture through the same camera. Dark stripes finer than the triangles
  blend to a pale grey: darken the whole patch, or give it more triangles. Fine flecks on the wide triangles of arms and knees cannot be carried by vertex colour at all.
- **Judge a face from where the player stands**, not only through the photographs' cameras: from the front and below, cut folds and dirt in them turned a smile into a grimace. In the face, hollows get a third of the dirt.
- **A lower lid lies flat.** Built as thick as the upper one it hides the ball from everyone who looks up, and the eyes read as closed.
- **Measure the mouth against the eyes** (Pan: about 0.4 of the way between the outer corners). A mouth too wide, cheeks set on as balls and a pointed jaw make a mask, whatever the dirt does.
- **Shade under a lid belongs to the model**, not to the light: the ball darkens towards the upper lid in vertex colour, so eyes read as open at noon and in the evening. No lichen on eyes, nose and mouth.
- **Cameras that jump mean a wrong point.** If the places move by 10 cm or more between two starts, or a picture's centre runs away, do not model on them: look at the corners marked in the photographs first. For Flora a stain
  was taken for the plinth's edge. Her slab is also narrower than Pan's (0.51 against 0.55 m, half the width): what is taken from another figure is an assumption until measured.
- **A groove narrower than two steps of the clay comes out as a saw.** Fewer and wider ones, and never cut where there is no stone.
- **Search the clay for loose pieces.** Whatever touches nothing else (a flower on the slab, a blossom in the lap) is dropped as a crumb without a sound that anyone hears; put ground under it.
