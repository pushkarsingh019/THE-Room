# The whole room as one photograph, furnished, at a moment of the day: for judging it, and to show.
#   bash art/blender.sh art/still.py -- <assets> <out folder> [px=2560] [samples=512] [at=morning,night] [set=own|full|bare]
#        [see=-90,1690,0,1112] [name=still]
# `see` is what part of the room is in the picture, in room units (left, right, top, bottom); as it stands it is what a
# laptop shows. The browser hangs its own things on the wall (faces, notes, the string of lamps); they are not here.
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("ROOM_WORN", "1")
from rigs import *  # noqa: E402,F403 (and lights, craft)

import things  # noqa: E402
from nodes import Mat  # noqa: E402
from shell import shell  # noqa: E402
from sofa import sofa  # noqa: E402
from table import table  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 2 :]
OUT = os.path.abspath(argv[0])
opts = dict(a.split("=", 1) for a in argv[1:])
PX, SAMPLES = int(opts.get("px", 2560)), int(opts.get("samples", 512))
SEE = [float(x) for x in opts.get("see", "-90,1690,0,1112").split(",")]
os.makedirs(OUT, exist_ok=True)

# Everything there is, in one room: more than anybody would put out at once.
FULL = [
    ("cushion", "sofa", -0.98, 0.20, dict(who="a")),
    ("cushion-b", "sofa", 0.95, 0.20, dict(who="b")),
    ("blanket", "sofa", -0.10, 0.20, dict(who=None)),
    ("snake-plant", "table", -1.00, 0.62, {}),
    ("plant", "table", -0.80, 0.86, {}),
    ("flowers", "table", -0.42, 0.62, {}),
    ("mug", "table", -0.44, 1.02, dict(who="a")),
    ("books", "table", -0.12, 0.66, {}),
    ("teapot", "table", -0.17, 0.94, {}),
    ("candles", "table", 0.93, 1.02, {}),
    ("record-player", "table", 0.56, 0.74, {}),
    ("record-sleeve", "table", 0.22, 0.62, {}),
    ("mug-b", "table", 0.66, 1.08, dict(who="b")),
    ("lamp", "table", 0.97, 0.70, {}),
    ("picture", "wall", -0.30, 1.72, {}),
    ("shelf", "wall", 0.42, 1.60, {}),
    ("sconce", "wall", -0.98, 1.78, {}),
]
# what the two windows look out on, from the ground up, and how bright: left, right
SKIES = {
    "morning": (((1.0, 0.80, 0.56), (0.62, 0.78, 0.90), (0.30, 0.52, 0.80), 2.2), ((1.0, 0.62, 0.34), (0.80, 0.62, 0.55), (0.36, 0.42, 0.62), 1.7)),
    "night": (((0.030, 0.048, 0.095), (0.012, 0.022, 0.060), (0.005, 0.008, 0.026), 1.0), ((0.09, 0.055, 0.095), (0.028, 0.030, 0.085), (0.008, 0.011, 0.038), 1.0)),
}


def outside(when):
    """In the browser each person's own sky is there: something quiet stands in for it."""
    for o in bpy.data.objects:
        if not o.name.startswith("outside"):
            continue
        low, mid, high, much = SKIES[when][0 if o.data.vertices[0].co.x < 0 else 1]
        m = Mat("view")
        p = m.at()
        up = p.part(2) * 0.25 + 0.05 + (m.noise(p, 0.5, 4) - 0.5) * 0.18
        sky = m.ramp(up, (0.0, low), (0.35, mid), (0.9, high))
        cloud = m.step(m.noise(m.at(scale=(1, 0.45, 1.5)), 1.1, 6, 0.6), 0.5, 0.75)
        m.b.inputs["Base Color"].default_value = (0, 0, 0, 1)
        m.b.inputs["Specular IOR Level"].default_value = 0
        m.out(glow_tint=m.mix(cloud * 0.5, sky, m.mix(0.6, sky, low)), glow=much)
        o.data.materials.clear()
        o.data.materials.append(m.mat)


shell()
sofa()
table()
which = opts.get("set", "own")
pieces = {"own": things.OWN, "full": FULL, "bare": []}[which]
bulbs = []
for kind, on, u, v, how in pieces:
    try:
        e = things.stand(kind, on, u, v, **how)
    except Exception as problem:  # one that is broken does not keep the others from being seen
        print("Error: no", kind, repr(problem), flush=True)
        continue
    if kind in things.BULB:
        bpy.context.view_layer.update()
        bulbs.append((e.matrix_world @ Vector(things.BULB[kind]), {"candles": 0.12, "globe-lamp": 0.5, "sconce": 0.4}.get(kind, 1.0)))

eye_()
clear(SAMPLES)
r = scene.render
k = PX / (SEE[1] - SEE[0])
r.resolution_x, r.resolution_y, r.resolution_percentage = round((VIEW[1] - VIEW[0]) * k), round((VIEW[3] - VIEW[2]) * k), 100
r.use_border = r.use_crop_to_border = True
r.border_min_x, r.border_max_x = ((x - VIEW[0]) / (VIEW[1] - VIEW[0]) for x in SEE[:2])
r.border_max_y, r.border_min_y = (1 - (y - VIEW[2]) / (VIEW[3] - VIEW[2]) for y in SEE[2:])
for when in opts.get("at", "morning,night").split(","):
    outside(when)
    made, exposure = light(when, bulbs)
    for o in bpy.data.objects:  # nobody lights the candles in the morning
        if o.name.startswith("flame"):
            o.hide_render = when != "night"
    keep(tone(picture(os.path.join(OUT, "raw")) * exposure), os.path.join(OUT, f"{opts.get('name', 'still')}-{which}-{when}.png"))
    for o in made:
        bpy.data.objects.remove(o)
