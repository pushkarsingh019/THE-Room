# How the room is made

Nothing in this folder is needed to run or build the room. It is how its pictures were made: the room itself
(`src/client/lifelike/room/`), what is outside its windows (`src/client/lifelike/outside/`), and what hangs on its wall and
lies in its drawer (`src/client/wall/pictures/`, `src/activities/chess/static/`).

Making them again takes a Mac with [Blender](https://www.blender.org) in its Applications folder (or `BLENDER=` its path), and
`python3` with numpy, Pillow and scipy. What else a script wants, it says at its top.

| file | what it does |
| --- | --- |
| `blender.sh` | runs Blender without its window, one long render at a time on this Mac. Always use this, never Blender itself |
| `shell.py`, `sofa.py`, `table.py` | what the empty room is built of |
| `things.py`, `kinds/` | the furniture: one function for each kind |
| `kinds/rajasthan.py` | what is dyed, printed and sewn on the two cushions. `python3 art/kinds/rajasthan.py <folder>` draws it in seconds, without Blender |
| `kinds/painted.py` | what is painted on the two cups. `python3 art/kinds/painted.py <folder>` draws it in seconds, without Blender |
| `lights.py` | each light of the room on its own, with the camera and the passes |
| `empty.py` | renders the empty room: what it is made of, and how each light falls on it |
| `pack.py` | turns those renders into the files the browser mixes (`empty.room`, `fine.room`, `small.room`) |
| `bake.py` | turns one kind of furniture into real geometry with what it is made of, and how it answers light from every side |
| `pieces.py` | runs `bake.py` for every kind that has changed, and packs it for the browser with its picture for the tray |
| `watched.py` | runs a script in Blender, and starts it again when the graphics chip does not answer |
| `room.py`, `mix.py` | an earlier way of making the room, which `empty.py` has taken the place of |
| `outside.py` | what is outside the windows: the lake at every hour, the sky, the clouds, the moon and the stars |
| `studio.py` | where the small things are photographed: one soft light from above, and a real room for brass and glass to reflect |
| `paper.py` | notes, prints, the tape and the pins that hold them |
| `pins.py`, `pin_drawings.py`, `stickers.py` | the sixteen enamel pins: how brass and enamel are made from a drawing, the drawings, the photographs |
| `window.py` | the window each face hangs in, its glass, and the candle on its sill |
| `lamps.py` | the string of lamps: bulbs, cable, hook |
| `boards.py` | what the film, the map, the drawing board and a page hang in |
| `chess.py` | the chess board and its pieces |
| `drawer.py` | what lies in the drawer, and its brass knob |
| `figures.py` | the two stand-in people used by the tests and the pictures (nobody real) |

### The furniture

```sh
python3 art/pieces.py                # every kind that has changed; a few minutes for each
python3 art/pieces.py preview mug    # roughly, to try something out
```

Each of the other scripts says at its top how it is run. Most have two halves: Blender takes the photographs, and then plain
Python makes the small pictures the browser gets.

`<assets>` holds one folder for each scan in `scans.txt`. `python3 art/fetch.py` downloads them from polyhaven.com to
`~/.cache/room-art/assets3d` (models as glTF; textures as JPEG named `Diffuse`, `Rough`, `nor_gl` and `Displacement`).

A new kind needs a function in `kinds/`, its line in `things.py`, a line in `src/shared/pieces.ts` and this command. (A kind that
is a `pair` there has two models, the second one, b's, called `<kind>-b` in `things.py`. In the saved room both are the same kind;
whose it is decides which one is seen: `modelOf`.) The rest is worked out:

- **Nothing of the room is baked into a piece.** It keeps how it answers light from each of twelve directions, at every
  corner of its mesh, and how it darkens what it stands on for the same twelve. The browser asks the room how much light
  comes from each of the twelve where the piece stands now, and adds them up. So it can stand anywhere, and be turned.
- Sunlight, and the light of a lamp where it lands first, are worked out in the browser with real shadows, because these
  have edges and move.
- A lamp also keeps how it glows itself, and how much light it sends each way.
- **"OPEN …" in the log** means that something can be seen into: a scan that has no back, for example. Blender's pictures
  do not show that. It is drawn on both sides then, but look at it, for something may be missing.
- What is thin (a leaf, the cloth of a shade) is asked for its light on both sides. What another part lies on (the cloth
  under a hem) sees no light at all; the packer (`settled` in `pieces.py`) lets it take the light of what is beside it,
  and smooths the light a lamp gives itself, which is never quite free of grain.
- The pictures of a surface are baked at twice their size and brought down gently (`halved` in `bake.py`): a weave two dots
  wide would otherwise beat against the dots and show swirls that are not in the cloth. (`FINE` in `pieces.py` names
  what is woven finer still, and is baked at four times its size; `DENSE` what is painted so finely that it needs more dots.) Look at cloth in the real page, at
  an ordinary screen's size and at twice that, and not only at the baked picture.
- A piece may weigh 500 KB. The packer makes the pictures of a heavy one a little smaller until it does. What was baked is
  kept in `~/.cache/room-art/furniture/work`, so a change to the packer only needs `python3 art/pieces.py pack …` (seconds).
- Blender sometimes waits for the graphics chip for ever, above all while browser tests are running, and would keep
  everybody else waiting too. `watched.py` notices, starts it again, and in the end has the processor do the work.
- Record players: what turns or moves has to be named `record`, `label`, `arm`, `sleeve`; a flame is named `flame`.

### The empty room

```sh
python3 art/watched.py <log> art/empty.py -- <assets> <work> full wall-made,table-made    # what it is made of
python3 art/watched.py <log> art/empty.py -- <assets> <work> full wall light=sideA        # and so on, some lights at a time
python3 art/watched.py <log> art/empty.py -- <assets> <work> full table,round light=sideA
python3 art/watched.py <log> art/empty.py -- <assets> <work> full ask,bounce
python3 art/pack.py <work>
bun scripts/build.ts && node art/plain.mjs                                                # the picture for who has no WebGL
```

`ask` and `bounce` need to know how a table lamp sends its light: both come after the lamp in `pieces.py`, and are made
again when the lamp is.

The camera at the top of `craft.py` and the one in `src/shared/camera.ts` must agree: things on the wall are placed
in the room's own units, and the painted wall has to lie exactly behind them. The first render after installing Blender
spends about ten minutes getting the graphics chip ready.

### The models

The room and the furniture are built in code, at life size, in metres. (All but the marigold blanket: that is a cloth, and the
browser makes it.) Hardly anything is a scanned
model: the scans are mostly surfaces (the grain of a wood, the weave of a cloth) laid on shapes of our own.

| file | what it does |
| --- | --- |
| `craft.py` | what everything is built with: the camera, scans, what the room is coloured as made, and the masks (see its top) |
| `nodes.py` | writes materials as sums instead of as boxes and wires |
| `forms.py` | shapes: turned on a wheel, bent, sewn, filled. What takes long (cloth settling) is kept in `~/.cache/room-art/kept` |
| `shell.py`, `sofa.py`, `table.py` | the walls, windows and floor; the sofa; the table |
| `things.py`, `kinds/` | the furniture: `things.py` lists it, and each file in `kinds/` makes one family of it |
| `lights.py`, `rigs.py` | each light of the room on its own, and the moments (day, side light, lamp, morning, night) to look at things in |
| `look.py`, `look.sh` | one thing or several, close up, in different light, on one sheet |
| `still.py` | the whole room as one photograph |
| `fetch.py`, `scans.txt` | which scans there are, and getting them |

```sh
bash art/look.sh cup.png "mug who=a" "mug-b who=b" "teapot" views=near,room lights=day,side,lamp px=600
bash art/blender.sh art/still.py -- ~/.cache/room-art/assets3d <folder> px=2560 samples=200 set=full at=morning,night
```

A kind is one function in `kinds/` and one line in `things.py`. It has to be right from every side, for the browser turns
it round; stay under 60 000 triangles; and have no hair and no volumes, which cannot be baked. A part that takes a colour
is a grey of 0.6 with its mask set. The first build after the kept shapes are gone takes some minutes of settling cloth.

| scan | what it is used for |
| --- | --- |
| `wood_floor` | the seven boards of the table |
| `oak_wood_planks` | the two end boards of the table |
| `oak_veneer_05` | the legs and rails of the table, the legs of the sofa, the picture's frame |
| `european_walnut_veneer_04` | the key in the table, the record player, the candlestick, the fruit bowl, the globe lamp's foot, the wall lamp's drop |
| `american_walnut_veneer` | the record player, the shelf |
| `herringbone_parquet` | the floor |
| `rough_linen` | the sofa, the cloth of the cushions, the shade of the table lamp, the cord of the wall lamp, the books |
| `poly_wool_herringbone` | the blanket |
| `hessian_230` | the cloth in front of the record player's speaker |
| `calathea_orbifolia_01` | the leaves of the leafy plant (their pictures only; the shapes are our own) |
| `farm_soil` | the earth in the pots of the trailing plant and the snake plant |
| `food_apple_01`, `food_pears_asian_01`, `food_pomegranate_01`, `lemon` | the fruit in the bowl: these are scanned models |
| `painted_plaster_wall` | only the plain wall behind things in `look.py` |

Made without any scan: what is on the cushions, the two cups, the teapot, the succulent, the flowers, the plaster, the painted wood and the windows.
The print in the frame, the record's sleeve and label, and the titles on the books are our own too; there are no such books.

## Whose work this stands on

- The room and its furniture: scans from [Poly Haven](https://polyhaven.com) (CC0). What each is for is told above:
  `wood_floor`, `oak_wood_planks`, `oak_veneer_05`, `european_walnut_veneer_04`, `american_walnut_veneer`,
  `poly_wool_herringbone`, `hessian_230`, `farm_soil`, `calathea_orbifolia_01`, `food_apple_01`,
  `food_pears_asian_01`, `food_pomegranate_01`, `lemon`, `painted_plaster_wall`,
  `herringbone_parquet`, `rough_linen`.
- What is outside the windows: the photographs `qwantani_*` (one hilltop at twelve hours of a day, ten of which are used) and the clouds of
  `kloofendal_48d_partly_cloudy_puresky`, all from [Poly Haven](https://polyhaven.com) (CC0). The moon's face is from the
  [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) (NASA's Scientific Visualization Studio; data from the Lunar
  Reconnaissance Orbiter), and the stars from [Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851) (NASA/Goddard Space
  Flight Center Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC). The pictures of the sky itself are worked out
  in `outside.py` from the ozone, the dust and the air.
- What hangs on the wall and lies in the drawer was modelled here, with a few things from Poly Haven (CC0): the room that
  brass and glass reflect is `lebombo`; the knight's head is from `chess_set`; the woods are `walnut_veneer`,
  `european_walnut_veneer_04`, `smoked_walnut_veneer`, `white_maple_veneer`, `american_walnut_veneer`, `oak_veneer_01` and
  `oak_veneer_05`; the book cloth is `rough_linen`; and in the drawer lie things from `stationery_supplies` and
  `postcard_set_01`.
- The letters on the chess board's brass keys: Libre Caslon Text (SIL Open Font License 1.1; the licence is in
  `src/activities/chess/static/licences.txt`).
- The boards of the crate of records (`src/client/music/boards.webp`): three planks cut from Poly Haven's `hinoki_planks` (CC0).
- Stand-in people: Blender's Human Base Meshes (CC0).
- Finding a person's outline: the medium matting model of [Longpipe](https://github.com/sb2702/longpipe) by Sam
  Bhattacharyya (MIT, the weights too; the notice is beside them in `src/client/lifelike/cut/model/`), run with
  TensorFlow.js (Apache 2.0). `cutout-model.py` turns the published file into the one in the room.
