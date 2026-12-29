# The furniture: everything in src/shared/pieces.ts, as a model.
#
# Each kind is a function that builds ONE of it at the origin, in metres, life size: standing on z = 0, the middle of its
# foot at x = y = 0, its front toward -y (toward us). (Something for the wall has the middle of its back at the origin, and
# hangs in the plane y = 0.) It returns the objects it made. `who` is whose colour it wears ("a", "b" or None); the parts
# that wear a colour are a grey of 0.6, and marked: see THE MASKS in craft.py. Every one is good from all sides: the
# browser gets it as a shape with its materials baked onto it (art/pieces.py) and turns it round itself, so `turn` is 0.
# That is also why there is no hair, no volume and no more than about 60 000 triangles in any of them.
# Nothing here knows about the lights. A flame is an object called "flame". The kinds themselves are in kinds/, one file to
# a family; what of the record player moves is told in kinds/player.py.
import importlib

from craft import *  # noqa: F403


def _from(file, name):
    """The kind `name` in kinds/<file>.py, which is only read when one is built."""
    return lambda turn=0, who=None, **more: getattr(importlib.import_module(f"kinds.{file}"), name)(turn=turn, who=who, **more)


BUILD = {
    # what every room begins with
    "plant": _from("plants", "plant"),
    "lamp": _from("lamps", "lamp"),
    "mug": _from("ceramics", "jaipur_cup"),
    "mug-b": _from("ceramics", "kulhad"),
    "cushion": _from("soft", "bandhani"),
    "cushion-b": _from("soft", "mirrored"),  # (the same kind, as it is made for the second of the two)
    "record-player": _from("player", "record_player"),
    "record-sleeve": _from("player", "record_sleeve"),
    # and what there is to decorate with
    "succulent": _from("plants", "succulent"),
    "trailing-plant": _from("greens", "trailing_plant"),
    "snake-plant": _from("greens", "snake_plant"),
    "flowers": _from("flowers", "flowers"),
    "candles": _from("flowers", "candles"),
    "teapot": _from("ceramics", "teapot"),
    "fruit-bowl": _from("ceramics", "fruit_bowl"),
    "globe-lamp": _from("lamps", "globe_lamp"),
    "sconce": _from("lamps", "sconce"),
    "books": _from("books", "books"),
    "picture": _from("books", "picture"),
    "shelf": _from("books", "shelf"),
    "blanket": _from("soft", "blanket"),
    # a material by itself, for looking at: "sample of=walnut"
    "sample": _from("samples", "sample"),
}
# where the light of a lamp comes from, from the middle of its foot (on the wall, of its back), at life size
BULB = {
    "lamp": (0, 0, 0.285),
    "globe-lamp": (0, 0, 0.177),
    "sconce": (0, -0.111, 0.105),
    "candles": (0.003, -0.002, 0.188),  # the middle of its three flames
}
HEIGHT = {"table": TABLE_Z, "sofa": 0.60}
# where art/look.py stands the kinds that the room does not begin with
PLACES = {
    "blanket": ("sofa", 0.02, 0.20),
    "sconce": ("wall", 0.0, 1.75),
    "picture": ("wall", 0.0, 1.72),
    "shelf": ("wall", 0.0, 1.62),
}

# What every room begins with: the same as OWN in src/shared/pieces.ts.
OWN = [
    ("cushion", "sofa", -0.98, 0.20, dict(who="a", turn=0)),
    ("cushion-b", "sofa", 0.95, 0.20, dict(who="b")),
    ("plant", "table", -0.97, 0.70, {}),
    ("lamp", "table", 0.97, 0.72, {}),
    ("mug", "table", -0.53, 0.99, dict(who="a", turn=0)),
    ("mug-b", "table", 0.80, 0.99, dict(who="b", turn=1)),
    ("record-player", "table", 0.65, 0.63, dict(size=0.55, turn=23)),
    ("record-sleeve", "table", 0.45, 0.55, dict(size=0.55, turn=23)),
]


def stand(kind, on, u, v, size=1.0, turn=0, who=None, **more):
    """Build a piece and stand it in the room, where src/shared/pieces.ts says that place is. Returns what holds it."""
    made = BUILD[kind](turn=turn, who=who, **more)
    e = bpy.data.objects.new(kind, None)
    scene.collection.objects.link(e)
    for o in made:
        if o.parent is None:
            o.parent = e
    e.location = (u, 0, v) if on == "wall" else (u, -v, HEIGHT[on])
    e.scale = (size, size, size)
    return e


def furnish(pieces=OWN):
    return [stand(kind, on, u, v, **how) for kind, on, u, v, how in pieces]
