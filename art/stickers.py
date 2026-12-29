# The enamel pins that can be put on the wall, photographed. How to make their pictures again:
#   python3 art/pins.py                                                  the drawings, as brass and enamel
#   bash art/blender.sh art/stickers.py -- [name ...]                    a photograph of each, in the studio
#   python3 art/stickers.py                                              the small pictures the room uses, and their outlines
# (The first and the last need numpy, scipy and Pillow.)
# To look at one quickly: ... -- cat 3 48   (that many dots to a room unit, and that many samples).
import math
import os
import sys

import numpy as np

WORK = os.path.join(os.path.expanduser(os.environ.get("ROOM_ART", "~/.cache/room-art")), "wall", "stickers")
MAPS, SHOTS = os.path.join(WORK, "maps"), os.path.join(WORK, "shots-full")
SIZE = 120  # room units: the size a pin has when it is put up

# A window over our shoulder, seen again in every polished face that leans its way. Without it glass and brass that lie
# flat all mirror the same bit of the room behind us, and look like paint. Where on the pin it is seen, in the drawing's
# own units, and how large:
GLARE = {"cat": (70, 58, 0.62), "lamp": (37, 64, 0.36), "candle": (24, 34, 0.7), "popcorn": (28, 62, 0.8), "book": (24, 14, 0.8), "flower": (24, 24, 0.8), "note": (20, 70, 0.6)}


def window(bpy, mesh, glow, x, y, size):
    far = 3000
    # the face is round by 1.7 units in 50 (pins.py), and a mirror turns light by twice its own lean
    out = lambda v: v * 4 * 1.7 / 2500 * far
    panes = []
    for col in (-1, 1):
        for row in (-1, 0, 1):
            cx, cy, w, h = out(x - 50) + col * 86 * size, out(50 - y) + row * 148 * size, 78 * size, 67 * size
            panes.append(mesh("pane", [(cx - w, cy - h, far), (cx - w, cy + h, far), (cx + w, cy + h, far), (cx + w, cy - h, far)], [(0, 1, 2, 3)], glow, False))
            panes[-1].visible_camera = False
    return panes


def photograph():
    from studio import bpy, light, look, mesh, shoot, stuff, BRASS

    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    nums = [float(a) for a in args if a.replace(".", "").isdigit()]
    names = [a for a in args if not a.replace(".", "").isdigit()] or sorted(f[:-4] for f in os.listdir(MAPS) if f.endswith(".npz"))
    scale, samples = nums[0] if nums else 1024 / SIZE, int(nums[1]) if len(nums) > 1 else 160

    light(room=1.0, above=0.85)
    glow = bpy.data.materials.new("daylight")
    glow.use_nodes = True
    b = glow.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value, b.inputs["Emission Color"].default_value = (0, 0, 0, 1), (1, 1, 1, 1)
    b.inputs["Emission Strength"].default_value = 2.6
    # the wall it hangs on: not in the picture, but the brass mirrors it
    wall = mesh("wall", [(-900, -900, 0), (900, -900, 0), (900, 900, 0), (-900, 900, 0)], [(0, 1, 2, 3)], stuff("wall", (0.72, 0.69, 0.64), 0.9), False)
    wall.visible_camera = False
    look(-SIZE / 2, -SIZE / 2, SIZE / 2, SIZE / 2, scale, samples)

    for name in names:
        panes = window(bpy, mesh, glow, *GLARE.get(name, (19, 14, 1.0)))
        pin = build(bpy, mesh, name, enamelled(bpy, stuff, name, BRASS))
        shoot(os.path.join(SHOTS if not nums else os.path.join(WORK, "try"), name + ".png"))
        for o in [pin, *panes]:
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)


def build(bpy, mesh, name, material):
    """The pin itself: its height as a fine net, cut off exactly at its edge and carried down to the wall there."""
    f = np.load(os.path.join(MAPS, name + ".npz"))
    n = 1360
    k = f["high"].shape[0] / n
    at = ((np.arange(n) + 0.5) * k).astype(int)
    high, inside = f["high"][np.ix_(at, at)], f["inside"][np.ix_(at, at)]
    unit = 100 / n
    x, y = np.meshgrid((np.arange(n) + 0.5) * unit, (np.arange(n) + 0.5) * unit)
    # the first dots outside the edge are pulled in onto it, and stand on the wall
    gy, gx = np.gradient(inside)
    g = np.maximum(np.hypot(gx, gy), 1e-6)
    rim = (inside <= 0) & (inside > -2.2 * unit)
    x = np.where(rim, x - inside * gx / g, x)
    y = np.where(rim, y - inside * gy / g, y)
    use = inside > -2.2 * unit
    high = np.where(inside > 0, high, 0)
    quad = use[:-1, :-1] & use[1:, :-1] & use[:-1, 1:] & use[1:, 1:]
    quad &= ((inside[:-1, :-1] > 0) | (inside[1:, :-1] > 0) | (inside[:-1, 1:] > 0) | (inside[1:, 1:] > 0))
    ix = np.full((n, n), -1)
    need = np.zeros((n, n), bool)
    for a, b in ((0, 0), (0, 1), (1, 0), (1, 1)):
        need[a : n - 1 + a, b : n - 1 + b] |= quad
    ix[need] = np.arange(need.sum())
    s = SIZE / 100
    v = np.stack([(x[need] - 50) * s, (50 - y[need]) * s, high[need] * s], 1).astype(np.float32)
    faces = np.stack([ix[:-1, :-1][quad], ix[1:, :-1][quad], ix[1:, 1:][quad], ix[:-1, 1:][quad]], 1).astype(np.int32)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(v))
    me.vertices.foreach_set("co", v.ravel())
    me.loops.add(faces.size)
    me.loops.foreach_set("vertex_index", faces.ravel())
    me.polygons.add(len(faces))
    me.polygons.foreach_set("loop_start", np.arange(0, faces.size, 4, dtype=np.int32))
    me.update(calc_edges=True)
    me.materials.append(material)
    me.shade_smooth()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def enamelled(bpy, stuff, name, BRASS):
    """Brass where the walls are; between them glass, with its colour in it or, where it is clear, struck brass under it."""
    m = stuff(name, rough=0.42, spec=0.5)
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    new, link = nt.nodes.new, nt.links.new
    place = new("ShaderNodeMapping")
    place.inputs["Scale"].default_value = (1 / SIZE, 1 / SIZE, 1)
    place.inputs["Location"].default_value = (0.5, 0.5, 0)
    where = new("ShaderNodeTexCoord")
    link(where.outputs["Object"], place.inputs[0])

    def picture(kind, colour):
        t = new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(MAPS, f"{name}-{kind}.png"))
        t.image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        t.interpolation = "Linear"
        t.extension = "EXTEND"
        link(place.outputs[0], t.inputs[0])
        return t.outputs[0]

    def blend(kind, k, a, c, data="RGBA"):
        n = new("ShaderNodeMix")
        n.data_type, n.blend_type = data, kind
        i = {"RGBA": (6, 7, 2), "FLOAT": (2, 3, 0)}[data]
        for at, v in ((0, k), (i[0], a), (i[1], c)):
            if isinstance(v, (int, float, tuple)):
                n.inputs[at].default_value = (*v, 1) if isinstance(v, tuple) else v
            else:
                link(v, n.inputs[at])
        return n.outputs[i[2]]

    def sums(op, a, c):
        n = new("ShaderNodeMath")
        n.operation = op
        for at, v in ((0, a), (1, c)):
            if isinstance(v, (int, float)):
                n.inputs[at].default_value = v
            else:
                link(v, n.inputs[at])
        return n.outputs[0]

    def noise(scale, detail=4.0):
        n = new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = scale, detail
        link(where.outputs["Object"], n.inputs["Vector"])
        return n.outputs[0]

    split = new("ShaderNodeSeparateColor")
    link(picture("what", False), split.inputs[0])
    metal, clear, under = split.outputs[0], split.outputs[1], split.outputs[2]
    colour = picture("colour", True)
    # pigment is never stirred quite evenly into the glass
    cloudy = new("ShaderNodeMapRange")
    link(noise(0.09, 6), cloudy.inputs[0])
    cloudy.inputs[1].default_value, cloudy.inputs[2].default_value = 0.3, 0.7
    cloudy.inputs[3].default_value, cloudy.inputs[4].default_value = 0.90, 1.06
    tone = new("ShaderNodeVectorMath")
    tone.operation = "SCALE"
    link(colour, tone.inputs[0])
    link(cloudy.outputs[0], tone.inputs["Scale"])
    glass = tone.outputs[0]
    link(blend("MIX", metal, glass, BRASS), b.inputs["Base Color"])
    # under clear enamel the ground is brass too
    link(sums("MAXIMUM", metal, clear), b.inputs["Metallic"])
    # polished by hand on a wheel: a little uneven, with the finest of scratches
    shine = new("ShaderNodeMapRange")
    link(noise(0.35, 8), shine.inputs[0])
    shine.inputs[3].default_value, shine.inputs[4].default_value = 0.10, 0.27
    link(blend("MIX", metal, 0.42, shine.outputs[0], "FLOAT"), b.inputs["Roughness"])
    # the struck ground shows through the glass; the glass over it is smooth
    k = new("ShaderNodeBump")
    k.inputs["Distance"].default_value = 0.55
    link(under, k.inputs["Height"])
    link(sums("MULTIPLY", clear, sums("SUBTRACT", 1.0, metal)), k.inputs["Strength"])
    link(k.outputs[0], b.inputs["Normal"])
    link(sums("SUBTRACT", 1.0, metal), b.inputs["Coat Weight"])
    b.inputs["Coat Roughness"].default_value = 0.05
    b.inputs["Coat IOR"].default_value = 1.55
    return m


def pack():
    """The pictures the room fetches: one to hang on the wall, a small one for the drawer; and where each one's edge is."""
    from PIL import Image

    from pin_drawings import DRAWINGS
    from pins import outline

    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "client", "wall")
    to = os.path.join(here, "pictures", "stickers")
    os.makedirs(to, exist_ok=True)
    paths, total = [], 0
    for name in DRAWINGS:
        im = Image.open(os.path.join(SHOTS, name + ".png")).convert("RGBA")
        for size, end, quality, most in ((512, "", 88, 30), (160, "-small", 86, 6)):
            at = os.path.join(to, name + end + ".webp")
            # a busy one is allowed to be a little less exact, and then a little smaller
            for size, quality in [(round(size * k), quality - q) for k in (1, 0.95, 0.9, 0.85) for q in range(0, 17, 2)]:
                spread(im.resize((size, size), Image.LANCZOS)).save(at, quality=quality, method=6, alpha_quality=60)
                kb = os.path.getsize(at) / 1024
                if kb <= most:
                    break
            total += kb
            print(f"{name + end:16} {kb:5.1f} KB, {size} across at {quality}")
        rings = outline(np.load(os.path.join(MAPS, name + ".npz"))["inside"][2::4, 2::4] + 0.12)
        biggest = max(rings, key=lambda r: abs(area(r)))
        turn = 1 if area(biggest) > 0 else -1
        paths.append(f'  {name}: "{"".join(steps(simple(r[::turn])) for r in rings)}",')
    with open(os.path.join(here, "pins.ts"), "w") as f:
        f.write("""// Made by art/stickers.py: do not change it by hand.
// The outline of each enamel pin, in thousandths of its picture's size round the middle, clockwise and against the clock
// round a hole: the room's light is cut to it (silhouette.ts).
export const PINS = {
""" + "\n".join(paths) + """
} as const;
export type Pin = keyof typeof PINS;
""")
    print(f"in all {total:.0f} KB, outlines {sum(map(len, paths)) / 1024:.1f} KB")


def spread(im):
    """Carries the colour of the rim out into what is clear, so that no room is spent on an edge nobody sees."""
    from PIL import Image
    from scipy.ndimage import gaussian_filter

    a = np.asarray(im, np.float32) / 255
    k = a[..., 3:]
    soft = [gaussian_filter(np.concatenate([a[..., :3] * k, k], 2), (r, r, 0)) for r in (3, 12)]
    near, far = (b[..., :3] / np.maximum(b[..., 3:], 1e-4) for b in soft)
    t = np.clip(soft[0][..., 3:] * 8, 0, 1)
    rgb = np.where(k > 0.02, a[..., :3], near * t + far * (1 - t))
    return Image.fromarray((np.clip(np.concatenate([rgb, k], 2), 0, 1) * 255 + 0.5).astype(np.uint8))


def area(r):
    return 0.5 * float(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]))


def simple(r, off=0.13):
    """Leaves out every point that a straight line between its neighbours would pass near enough."""
    p = np.vstack([r, r[:1]])
    keep = np.zeros(len(p), bool)
    far = int(np.argmax(np.hypot(*(p - p[0]).T)))
    keep[[0, far, -1]] = True
    todo = [(0, far), (far, len(p) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        d = p[b] - p[a]
        v = p[a + 1 : b] - p[a]
        away = np.abs(d[0] * v[:, 1] - d[1] * v[:, 0]) / max(np.hypot(*d), 1e-6)
        k = int(np.argmax(away))
        if away[k] > off:
            keep[a + 1 + k] = True
            todo += [(a, a + 1 + k), (a + 1 + k, b)]
    return p[:-1][keep[:-1]]


def steps(r):
    q = np.round((r - 50) * 10).astype(int)
    d = np.diff(q, axis=0)
    word = lambda x, y: f"{x}{'' if y < 0 else ' '}{y}"
    rest = "".join((" " if i and x >= 0 else "") + word(x, y) for i, (x, y) in enumerate(d))
    return f"M{word(*q[0])}l{rest}z"


if __name__ == "__main__":
    try:
        import bpy  # noqa: F401
    except ImportError:
        pack()
    else:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        photograph()
