# The chess board on the wall: a walnut case with the board on it, and every piece, marker and key photographed by itself,
# so that the browser can stand any piece on any square.
#   bash art/blender.sh art/chess.py -- <renders> case,pieces,shades,marks,keys,tray [scale] [samples] [only]
#   uv run --with pillow --with numpy --with fonttools --with brotli art/chess.py <renders> src/activities/chess/static
# The first makes the pictures, and the second makes them small, along with the few letters that the keys need.
# (What is shipped was made with the scale and the samples that it takes when none are given.)
#
# It needs, in wall/chess/ of the cache: model/, Poly Haven's chess_set as glTF, for the knight's head; tex/, its veneers
# walnut_veneer, european_walnut_veneer_04, smoked_walnut_veneer and white_maple_veneer at 4k; font/, Libre Caslon Text.
#
# All of it is built lying flat (x across, y up the board, z off it) and then leaned back by TIP, as a board on a table is
# seen from a chair. More of a lean would show the pieces better, but then the king's head would hide the middle of the
# square behind him, and a finger could not tell the two apart.
import math
import os
import sys

TIP = math.radians(35)
COS, SIN = math.cos(TIP), math.sin(TIP)
CACHE = os.path.expanduser(os.environ.get("ROOM_ART", "~/.cache/room-art"))
W, H = 440, 566  # the whole case as it is seen, in room units
SQ = 49.5  # a square; from here it is that wide and SQ * COS high
TOP = 62  # from the top of the case down to the first row
SIZE = 0.94  # how much of the size they are drawn at the pieces get, so that there is air between them
CELL = (44, 58, 15)  # a piece's picture: wide, high, and how much of it is below the middle of its foot
SHADE = (104, 84, 50)  # and its shadow's
ORDER = ["p1", "p2", "p3", "p4", "r1", "r2", "n1", "n2", "b1", "b2", "q1", "k1"]
MARKS = {"stud": (20, 18), "ring": (50, 44), "ember": (50, 44), "square": (54, 47)}
LETTER = 16  # each letter and number has a square of its own this big
KEY = (128, 50)
TRAY = (272, 108)


FONT = os.path.join(CACHE, "wall/chess/font/LibreCaslonText%5Bwght%5D.ttf")


def few_letters(to):
    """The same letters as on the plate and in the frame, for the words on the keys: only a to z and the figures."""
    from fontTools import subset, ttLib
    from fontTools.varLib import instancer

    font = instancer.instantiateVariableFont(ttLib.TTFont(FONT), {"wght": 600})
    want = subset.Options(flavor="woff2", layout_features=["kern", "liga"], hinting=False, desubroutinize=True)
    cut = subset.Subsetter(want)
    cut.populate(text="abcdefghijklmnopqrstuvwxyz0123456789? ")
    cut.subset(font)
    subset.save_font(font, to, want)


def letters(Image, ImageDraw, ImageFilter, ImageFont, np):
    """The letters and numbers of the squares, stamped into the frame in gold leaf that has worn a little."""
    k = 16  # drawn four times as large as it is kept
    font = ImageFont.truetype(FONT, 14 * k)
    font.set_variation_by_axes([600])
    ink = Image.new("L", (LETTER * 16 * k, LETTER * k))
    draw = ImageDraw.Draw(ink)
    for i, c in enumerate("abcdefgh12345678"):
        draw.text(((i + 0.5) * LETTER * k, 12.2 * k), c, 255, font, "ms")
    # leaning back with the board, they are seen a little lower than they are
    ink = ink.resize((ink.width, round(ink.height * COS)), Image.LANCZOS)
    leaf = Image.new("L", (LETTER * 16 * k, LETTER * k))
    leaf.paste(ink, (0, (leaf.height - ink.height) // 2))
    size = (LETTER * 16 * 4, LETTER * 4)  # (four for each unit, as everything here that has an edge)
    rnd = np.random.default_rng(3)
    wear = Image.fromarray((rnd.random((size[1] // 3, size[0] // 3)) * 255).astype("uint8")).resize(size, Image.BICUBIC).filter(ImageFilter.GaussianBlur(1))
    wear = np.clip(np.asarray(wear, float) / 255 * 2.2 - 0.1, 0.86, 1)
    a = np.asarray(leaf.resize(size, Image.LANCZOS), float) / 255
    pressed = np.roll(a, -2, 0)  # the upper lip of each letter throws its shade into it
    shade = np.clip(pressed - a, 0, 1) * 0.6
    alpha = np.clip(a * wear + shade, 0, 1)
    tone = (a * wear / np.maximum(alpha, 1e-3))[..., None]
    rgb = tone * np.array([232, 190, 118]) + (1 - tone) * np.array([20, 9, 3])
    return Image.fromarray(np.dstack([rgb, alpha * 255]).round().astype("uint8"))


def pack(renders, out):
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter, ImageFont

    os.makedirs(out, exist_ok=True)
    total = 0

    def save(im, name, q):
        nonlocal total
        p = os.path.join(out, name + ".webp")
        im.save(p, quality=q, method=6, alpha_quality=90, exact=False)
        total += os.path.getsize(p)
        print(f"{name}.webp {im.width}x{im.height} {os.path.getsize(p) / 1024:.0f} KB")

    def shot(name):
        return Image.open(os.path.join(renders, name + ".png")).convert("RGBA")

    def fit(im, w, h, k):
        return im.resize((round(w * k), round(h * k)), Image.LANCZOS)

    def loose(im, k):
        """A thing lying on the board, with its shadow. The shadow goes on for ever, very faintly, so it is let go before the
        picture ends: else the end of the picture is seen as a line on the wood."""
        a = np.asarray(im, float)
        h, w = a.shape[:2]
        away = np.minimum.outer(np.minimum(np.arange(h), np.arange(h)[::-1]), np.full(w, 1e9))
        away = np.minimum(away, np.minimum(np.arange(w), np.arange(w)[::-1])[None]) / (1.5 * k)
        alpha = np.clip((a[..., 3] - 5) * 255 / 250, 0, 255) * np.clip(away, 0, 1)
        return Image.fromarray(np.dstack([a[..., :3], alpha]).round().astype("uint8"))

    save(fit(shot("case"), W, H, 4).convert("RGB"), "case", 84)
    sheet = Image.new("RGBA", (CELL[0] * 4 * len(ORDER), CELL[1] * 4 * 2))
    for y, c in enumerate("wb"):
        for x, p in enumerate(ORDER):
            sheet.paste(fit(shot(f"piece-{c}-{p}"), CELL[0], CELL[1], 4), (x * CELL[0] * 4, y * CELL[1] * 4))
    save(sheet, "pieces", 84)
    # A shadow is only how dark it is; its colour is that of shade on wood. It fades out before its picture ends, and it is
    # never quite black, not even where a foot stands: that is seen when the piece is picked up.
    sw, sh = SHADE[0], SHADE[1]
    edge = np.minimum.outer(np.minimum(np.arange(sh), np.arange(sh)[::-1]), np.full(sw, 1e9))
    edge = np.minimum(edge, np.minimum(np.arange(sw), np.arange(sw)[::-1])[None]) / 8
    sheet = Image.new("RGBA", (sw * len(ORDER), sh))
    for x, p in enumerate(ORDER):
        dark = fit(shot(f"shade-{p}"), sw, sh, 1).getchannel("A").filter(ImageFilter.GaussianBlur(0.7))
        a = np.minimum(np.asarray(dark, float) * 1.1, 176) * np.clip(edge, 0, 1)
        im = np.dstack([np.full_like(a, 22), np.full_like(a, 11), np.full_like(a, 4), a]).round().astype("uint8")
        sheet.paste(Image.fromarray(im), (x * sw, 0))
    save(sheet, "shades", 60)
    for name, (w, h) in MARKS.items():
        save(loose(fit(shot("mark-" + name), w, h, 4), 4), name, 84)
    save(letters(Image, ImageDraw, ImageFilter, ImageFont, np), "letters", 80)
    for name, (w, h) in {"key": KEY, "key-brass": KEY, "tray": TRAY}.items():
        save(loose(fit(shot(name), w, h, 3), 3), name, 82)
    font = os.path.join(out, "keys.woff2")
    few_letters(font)
    total += os.path.getsize(font)
    print(f"all of it: {total / 1024:.0f} KB")


try:
    import bpy  # noqa: F401
except ImportError:
    pack(sys.argv[1], sys.argv[2])
    sys.exit()

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *  # noqa: E402,F403
import bmesh  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1 :]
out, what = os.path.abspath(args[0]), args[1]
scale = float(args[2]) if len(args) > 2 else 4
samples = int(args[3]) if len(args) > 3 else 200
only = args[4].split(",") if len(args) > 4 else None
HERE = os.path.join(CACHE, "wall", "chess")

lean = bpy.data.objects.new("lean", None)
scene.collection.objects.link(lean)
lean.rotation_euler = (-TIP, 0, 0)


def on(o, x=0.0, y=0.0, z=0.0, turn=0.0):
    """Put a thing on the leaning plane."""
    o.parent = lean
    o.location = (x, y, z)
    o.rotation_euler = (0, 0, turn)
    return o


def daylight():
    """The studio's light, but from further off: near the wall, the top of something this big is lit far more than its foot."""
    l = light()
    l.location = Vector(l.location) * 2.5
    l.data.size *= 2.5
    l.data.size_y *= 2.5
    l.data.energy *= 6.25


# ---- wood ----------------------------------------------------------------------------------------------------


def node(nt, kind, inputs=(), **attrs):
    n = nt.nodes.new("ShaderNode" + kind)
    for k, v in attrs.items():
        setattr(n, k, v)
    for k, v in dict(inputs).items():
        if hasattr(v, "is_output"):
            nt.links.new(v, n.inputs[k])
        else:
            n.inputs[k].default_value = v
    return n


def figure(scan):
    """How light the wood of a scan is from place to place, from 0 to 1. The scans are pale and even, so few steps lie between
    their light and their dark, and drawing those out would leave edges like a map's: every four points make a finer one."""
    done = bpy.data.images.get("figure " + scan)
    if done:
        return done
    img = bpy.data.images.load(os.path.join(HERE, "tex/big", scan, "Diffuse.jpg"))
    n = img.size[0]
    px = np.empty(n * n * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    g = px.reshape(n, n, 4)[..., :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    g = (g + np.roll(g, 1, 0) + np.roll(g, 1, 1) + np.roll(g, (1, 1), (0, 1))) / 4  # (it goes round, as the scans do)
    g = (g[::2, ::2] + g[1::2, ::2] + g[::2, 1::2] + g[1::2, 1::2]) / 4
    lo, hi = np.percentile(g, 1), np.percentile(g, 99)
    g = np.clip((g - lo) / (hi - lo), 0, 1) ** 1.5  # (walnut is a dark wood with light in it, not the other way about)
    done = bpy.data.images.new("figure " + scan, n // 2, n // 2, float_buffer=True)
    done.colorspace_settings.name = "Non-Color"
    done.pixels.foreach_set(np.dstack([g, g, g, np.ones_like(g)]).astype(np.float32).ravel())
    done.pack()
    return done


def veneer(name, scan, dark, light_, rough=0.42, along="x", grain="x", size=900, vary=0.12, coat=0.0, grime=0.0):
    """Wood from a scan: its figure is kept, its colour is ours. No two pieces of it are cut from the same place."""
    m = stuff(name, rough=rough, spec=0.22, Coat_Weight=coat, Coat_Roughness=0.3)
    nt, b = m.node_tree, m.node_tree.nodes["Principled BSDF"]
    at = node(nt, "TexCoord")
    own = node(nt, "ObjectInfo")
    shift = node(nt, "VectorMath", {0: own.outputs["Random"], 1: (7919.0, 4231.0, 997.0)}, operation="MULTIPLY")
    moved = node(nt, "VectorMath", {0: at.outputs["Object"], 1: shift.outputs[0]}, operation="ADD")
    # (round the front edge the figure goes on as it was, as it does on solid wood)
    xyz = node(nt, "SeparateXYZ", {0: moved.outputs[0]})
    over = node(nt, "Math", {0: xyz.outputs[1], 1: xyz.outputs[2]}, operation="ADD")
    flat = node(nt, "CombineXYZ", {0: xyz.outputs[0], 1: over.outputs[0]})
    lay = node(nt, "Mapping", {0: flat.outputs[0], "Rotation": (0, 0, 0 if along == grain else math.pi / 2), "Scale": (1 / size,) * 3})
    tex = node(nt, "TexImage", {0: lay.outputs[0]}, interpolation="Cubic")
    tex.image = figure(scan)
    # and the pores, finer than the scan can show: short dark strokes along the grain
    thin = node(nt, "Mapping", {0: moved.outputs[0], "Scale": (0.07, 1, 1) if along == "x" else (1, 0.07, 1)})
    pores = node(nt, "TexNoise", {0: thin.outputs[0], "Scale": 1.9, "Detail": 3.0})
    deep = node(nt, "MapRange", {0: pores.outputs[0], 1: 0.52, 2: 0.75, 3: 0, 4: 0.3})
    fig = node(nt, "Math", {0: tex.outputs[0], 1: deep.outputs[0]}, operation="SUBTRACT", use_clamp=True)
    col = node(nt, "Mix", {0: fig.outputs[0], 6: (*dark, 1), 7: (*light_, 1)}, data_type="RGBA")
    # each piece a little lighter or darker than the next
    r2 = node(nt, "Math", {0: own.outputs["Random"], 1: 37.7}, operation="MULTIPLY")
    r3 = node(nt, "Math", {0: r2.outputs[0]}, operation="FRACT")
    val = node(nt, "MapRange", {0: r3.outputs[0], 3: 1 - vary, 4: 1 + vary})
    hsv = node(nt, "HueSaturation", {"Value": val.outputs[0], "Color": col.outputs[2]})
    last = hsv.outputs[0]
    if grime:
        last = dirt(nt, last, grime, 5)
    nt.links.new(last, b.inputs["Base Color"])
    worn_n = node(nt, "TexNoise", {0: at.outputs["Object"], "Scale": 0.05, "Detail": 6.0})
    ro = node(nt, "MapRange", {0: worn_n.outputs[0], 1: 0.3, 2: 0.7, 3: rough - 0.07, 4: rough + 0.09})
    nt.links.new(ro.outputs[0], b.inputs["Roughness"])
    bump = node(nt, "Bump", {"Height": fig.outputs[0], "Strength": 0.35, "Distance": 0.12})
    nt.links.new(bump.outputs[0], b.inputs["Normal"])
    return m


def dirt(nt, colour, much, far):
    """Polish and years gather in the grooves."""
    ao = node(nt, "AmbientOcclusion", {"Distance": far}, samples=8)
    k = node(nt, "MapRange", {0: ao.outputs["AO"], 1: 0.25, 2: 0.95, 3: 1 - much, 4: 1})
    mul = node(nt, "VectorMath", {0: colour, "Scale": k.outputs[0]}, operation="SCALE")
    return mul.outputs[0]


def turnery(name, dark, light_, rough, spec, much):
    """Wood for turning: the grain runs up the piece, faint, with the rings showing where the lathe has cut across them."""
    m = stuff(name, rough=rough, spec=spec, Coat_Weight=0.35, Coat_Roughness=0.16)
    nt, b = m.node_tree, m.node_tree.nodes["Principled BSDF"]
    at = node(nt, "TexCoord")
    own = node(nt, "ObjectInfo")
    shift = node(nt, "VectorMath", {0: own.outputs["Random"], 1: (791.0, 423.0, 99.0)}, operation="MULTIPLY")
    moved = node(nt, "VectorMath", {0: at.outputs["Object"], 1: shift.outputs[0]}, operation="ADD")
    long = node(nt, "Mapping", {0: moved.outputs[0], "Scale": (1, 1, 0.045)})
    fine = node(nt, "TexNoise", {0: long.outputs[0], "Scale": 3.2, "Detail": 5.0, "Roughness": 0.6})
    wide = node(nt, "TexNoise", {0: long.outputs[0], "Scale": 0.16, "Detail": 2.0})
    # the heart of the tree was somewhere off to one side
    off = node(nt, "Mapping", {0: at.outputs["Object"], "Location": (31, 17, 0), "Scale": (1, 1, 0.03)})
    rings = node(nt, "TexWave", {0: off.outputs[0], "Scale": 0.16, "Distortion": 2.6, "Detail": 2.0, "Detail Scale": 0.6}, wave_type="RINGS", rings_direction="Z")
    a = node(nt, "Math", {0: fine.outputs[0], 1: 0.5}, operation="MULTIPLY")
    c = node(nt, "Math", {0: wide.outputs[0], 1: 0.35, 2: a.outputs[0]}, operation="MULTIPLY_ADD")
    d = node(nt, "Math", {0: rings.outputs[1], 1: 0.09, 2: c.outputs[0]}, operation="MULTIPLY_ADD")
    fig = node(nt, "MapRange", {0: d.outputs[0], 1: 0.26, 2: 0.68})
    col = node(nt, "Mix", {0: fig.outputs[0], 6: (*dark, 1), 7: (*light_, 1)}, data_type="RGBA")
    nt.links.new(dirt(nt, col.outputs[2], much, 4), b.inputs["Base Color"])
    ro = node(nt, "MapRange", {0: wide.outputs[0], 1: 0.3, 2: 0.7, 3: rough - 0.06, 4: rough + 0.1})
    nt.links.new(ro.outputs[0], b.inputs["Roughness"])
    # no edge on a piece that is held every day is sharp
    soft = node(nt, "Bevel", {0: 0.35}, samples=6)
    bump = node(nt, "Bump", {"Height": fine.outputs[0], "Strength": 0.25, "Distance": 0.08, "Normal": soft.outputs[0]})
    nt.links.new(bump.outputs[0], b.inputs["Normal"])
    return m


# ---- the pieces ----------------------------------------------------------------------------------------------


def curve(p, c, q, n=14):
    """From p to q, drawn towards c."""
    return [tuple((1 - t) ** 2 * p[i] + 2 * t * (1 - t) * c[i] + t * t * q[i] for i in (0, 1)) for t in (k / n for k in range(1, n + 1))]


def bead(r, z0, z1, by, n=10):
    """A rounded ring that stands out from r by `by`."""
    m, h = (z0 + z1) / 2, (z1 - z0) / 2
    return [(r + by * math.cos(a), m + h * math.sin(a)) for a in (-math.pi / 2 + math.pi * k / n for k in range(n + 1))]


def ball(r, z, from_, n=18):
    """A ball round (0, z), starting where it is `from_` wide."""
    a0 = -math.acos(min(1, from_ / r))
    return [(r * math.cos(a), z + r * math.sin(a)) for a in (a0 + (math.pi / 2 - a0) * k / n for k in range(n + 1))]


def foot(r):
    """What every piece stands on: a plinth, a step and a cushion."""
    return [(0, 0.7), (r - 0.9, 0.7), (r - 0.3, 1.2), (r, 1.9), (r, 4.2), (r - 0.3, 4.9), (r - 1.2, 5.1), *bead(r - 1.6, 5.4, 9.0, 1.0), (r - 2.6, 9.2)]


def lathe(name, profile, m, steps=160):
    """Turn a profile, (distance from the axis, height), and close it, so that things can be sawn out of it."""
    v, rows = [], []
    for r, z in profile:
        if r < 1e-6:
            rows.append([len(v)] * steps)
            v.append((0, 0, z))
        else:
            rows.append(list(range(len(v), len(v) + steps)))
            v += [(r * math.cos(2 * math.pi * i / steps), r * math.sin(2 * math.pi * i / steps), z) for i in range(steps)]
    f = []
    for a, b in zip(rows, rows[1:]):
        for i in range(steps):
            j = (i + 1) % steps
            f.append(tuple(dict.fromkeys((a[i], a[j], b[j], b[i]))))
    o = mesh(name, v, f, m)
    o.data.set_sharp_from_angle(angle=math.radians(38))
    return o


def saw(o, tool):
    """Take `tool` out of `o`."""
    k = o.modifiers.new("saw", "BOOLEAN")
    k.operation, k.solver, k.object = "DIFFERENCE", "EXACT", tool
    tool.parent = o
    tool.hide_render = True
    tool.display_type = "WIRE"


def block(name, w, d, h, m=None, bevel=0.0):
    v = [(x * w / 2, y * d / 2, z * h) for x in (-1, 1) for y in (-1, 1) for z in (0, 1)]
    o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], m, False)
    if bevel:
        k = o.modifiers.new("edge", "BEVEL")
        k.width, k.segments = bevel, 4
        o.data.shade_smooth()
        o.modifiers.new("flat", "WEIGHTED_NORMAL")
    return o


def pawn(m, _):
    r = 13.2
    return lathe("pawn", [*foot(r), *curve((r - 2.6, 9.2), (6.0, 10.6), (4.9, 18.5)), *curve((4.9, 18.5), (4.5, 20.6), (4.6, 21.4), 4), *bead(6.6, 21.6, 23.6, 1.6), (4.6, 24.0), *ball(6.7, 29.4, 4.4)], m)


def rook(m, turn):
    r = 15.8
    o = lathe("rook", [*foot(r), *curve((r - 2.6, 9.2), (9.6, 12.5), (9.0, 21)), *curve((9.0, 21), (8.7, 26), (9.4, 28.2), 8), *bead(10.6, 28.4, 30.4, 1.5), (11.2, 30.8), *curve((11.2, 30.8), (12.7, 32), (12.9, 41.6), 8), (12.6, 42.2), (9.6, 42.2), (9.3, 41.8), (9.1, 36.6), (0, 36.2)], m)
    for i in range(3):
        tool = block("gap", 40, 4.4, 9)
        tool.location, tool.rotation_euler = (0, 0, 38.4), (0, 0, math.pi * i / 3 + turn)
        saw(o, tool)
    return o


def bishop(m, turn):
    r = 14.8
    o = lathe("bishop", [*foot(r), *curve((r - 2.6, 9.2), (6.8, 11.4), (5.5, 24)), *curve((5.5, 24), (4.9, 29), (5.4, 31.4), 8), *bead(8.0, 31.6, 33.6, 1.5), (6.2, 34.0), *bead(6.0, 34.1, 35.5, 0.9), (4.6, 35.8), *curve((4.6, 35.8), (9.8, 40.4), (6.6, 45.4)), *curve((6.6, 45.4), (4.2, 49.4), (1.7, 51.4), 10), *ball(2.7, 53.6, 1.5, 12)], m)
    tool = block("cut", 2.0, 40, 14)
    tool.location = (2.4 * math.cos(turn), 0, 40.6)
    tool.rotation_euler = (0, math.radians(34) * (1 if math.cos(turn) > 0 else -1), 0)
    saw(o, tool)
    return o


def queen(m, turn):
    r = 17.2
    o = lathe("queen", [*foot(r), *curve((r - 2.6, 9.2), (7.6, 12.5), (6.6, 28)), *curve((6.6, 28), (6.0, 36), (6.4, 39), 8), *bead(9.4, 39.2, 41.4, 1.7), (7.2, 41.8), *bead(6.9, 41.9, 43.4, 1.0), (5.9, 43.7), *curve((5.9, 43.7), (6.8, 50.5), (12.4, 57.4)), (12.5, 58.2), (11.9, 58.5), (9.4, 57.4), (8.6, 56.0), *curve((8.6, 56.0), (7.4, 59.6), (2.0, 60.4), 10), *ball(3.0, 62.6, 1.8, 12)], m)
    for i in range(9):
        a = 2 * math.pi * i / 9 + turn
        tool = lathe("scoop", [(0, 0), (2.7, 0), (2.7, 9), (0, 9)], None, 28)
        tool.location = (7.4 * math.cos(a), 7.4 * math.sin(a), 59.6)
        tool.rotation_euler = (0, math.pi / 2, a)
        saw(o, tool)
    return o


def king(m, turn):
    r = 17.8
    o = lathe("king", [*foot(r), *curve((r - 2.6, 9.2), (8.2, 12.5), (7.2, 28)), *curve((7.2, 28), (6.6, 37), (7.0, 40), 8), *bead(9.8, 40.2, 42.6, 1.7), (7.6, 43.0), *bead(7.3, 43.1, 44.8, 1.0), (6.4, 45.2), *curve((6.4, 45.2), (7.2, 51), (10.9, 56.6)), (11.0, 57.4), (10.4, 57.9), *curve((10.4, 57.9), (6.4, 58.8), (3.2, 60.2), 8), (2.2, 60.6), (0, 60.6)], m)
    # the cross, cut from one flat piece: arms that widen towards their ends
    arm = [(1.25, 1.25), (2.5, 5.6), (0, 6.1), (-2.5, 5.6), (-1.25, 1.25)]
    pts = []
    for q in range(4):
        c, s = math.cos(-q * math.pi / 2), math.sin(-q * math.pi / 2)
        pts += [(x * c - y * s, x * s + y * c) for x, y in arm[::-1]][:-1]
    n = len(pts)
    v = [(x, d, y) for d in (-1.7, 1.7) for x, y in pts]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n + 0, (i + 1) % n + n, i + n) for i in range(n)]
    cross = mesh("cross", v, f, m, False)
    k = cross.modifiers.new("edge", "BEVEL")
    k.width, k.segments = 0.5, 3
    cross.parent = o
    cross.location = (0, 0, 66.0)
    cross.rotation_euler = (math.radians(-14), 0, turn)
    return o


def knight(m, turn):
    """The horse is Poly Haven's, carved far better than a lathe could; it stands on a foot like the others'."""
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, "model/chess_set.gltf"))
    new = [o for o in scene.objects if o not in before]
    me = next(o for o in new if o.name.startswith("piece_knight_white_01")).data.copy()
    for o in new:
        bpy.data.objects.remove(o)
    # its carving (the mane, the eye) is in a picture of its surface: keep that, under our own wood
    m = m.copy()
    nt, b = m.node_tree, m.node_tree.nodes["Principled BSDF"]
    img = bpy.data.images.load(os.path.join(HERE, "model/textures/chess_set_pieces_white_nor_gl_4k.jpg"), check_existing=True)
    img.colorspace_settings.name = "Non-Color"
    tex = node(nt, "TexImage")
    tex.image = img
    nor = node(nt, "NormalMap", {"Color": tex.outputs[0], "Strength": 1.1})
    nt.links.new(nor.outputs[0], next(n for n in nt.nodes if n.type == "BUMP").inputs["Normal"])
    me.materials.clear()
    me.materials.append(m)
    k = 1000 * SQ / 57.9
    for v in me.vertices:
        v.co = (v.co.x * k * 0.94, v.co.y * k * 0.94, v.co.z * k * 0.8 + 0.7)
    # it comes apart along the seams of its picture; sew it up, or making it finer opens them
    b = bmesh.new()
    b.from_mesh(me)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=0.02)
    b.to_mesh(me)
    b.free()
    me.shade_smooth()
    o = bpy.data.objects.new("knight", me)
    scene.collection.objects.link(o)
    s = o.modifiers.new("fine", "SUBSURF")
    s.render_levels = 1
    return o


SHAPES = {"p": pawn, "r": rook, "n": knight, "b": bishop, "q": queen, "k": king}
# how each of its kind has been put down: never quite the same way twice
TURNS = {"p1": 0.3, "p2": 2.1, "p3": 4.0, "p4": 5.2, "r1": 0.16, "r2": 0.62, "n1": 1.22, "n2": -1.12, "b1": 0.2, "b2": math.pi - 0.2, "q1": 0.12, "k1": 0.1}


def stand(which, m, felt):
    kind = which[0]
    o = SHAPES[kind](m, 0.0 if kind in "pn" else TURNS[which])
    o.name = "piece " + which
    on(o, turn=TURNS[which] if kind in "pn" else 0)
    o.scale = (SIZE,) * 3
    r = {"p": 13.2, "r": 15.8, "n": 16.0, "b": 14.8, "q": 17.2, "k": 17.8}[kind]
    baize = lathe("felt", [(0, 0), (r - 0.9, 0), (r - 0.6, 0.35), (r - 0.9, 0.75), (0, 0.75)], felt, 96)
    on(baize).scale = (SIZE,) * 3
    return [o, *o.children, baize]


def pieces():
    daylight()
    box = turnery("box", (0.69, 0.46, 0.21), (0.88, 0.68, 0.40), 0.3, 0.45, 0.62)
    ebony = turnery("ebony", (0.012, 0.009, 0.008), (0.050, 0.032, 0.022), 0.27, 0.5, 0.3)
    felt = stuff("felt", (0.03, 0.10, 0.06), 1.0, spec=0.05)
    # the board under it is out of the picture, but it still throws its light up into the piece
    under = on(mesh("under", [(-300, -300, 0), (300, -300, 0), (300, 300, 0), (-300, 300, 0)], [(0, 1, 2, 3)], stuff("under", (0.36, 0.23, 0.13), 0.7), False))
    under.visible_camera = False
    w, h, foot_ = CELL
    look(-w / 2, -foot_, w / 2, h - foot_, scale, samples)
    for which in only or ORDER:
        for c, m in (("w", box), ("b", ebony)):
            made = stand(which, m, felt)
            shoot(f"{out}/piece-{c}-{which}.png")
            for o in made:
                bpy.data.objects.remove(o)


def shades():
    daylight()
    any_ = turnery("any", (0.3, 0.2, 0.1), (0.3, 0.2, 0.1), 0.5, 0.3, 0)
    under = on(mesh("under", [(-300, -300, 0), (300, -300, 0), (300, 300, 0), (-300, 300, 0)], [(0, 1, 2, 3)], stuff("under", (0.5, 0.5, 0.5), 0.9), False))
    under.is_shadow_catcher = True
    w, h, below = SHADE
    look(-w / 2, -below, w / 2, h - below, scale, samples)
    for which in only or ORDER:
        made = stand(which, any_, any_)
        for o in made:
            o.visible_camera = False
        shoot(f"{out}/shade-{which}.png")
        for o in made:
            bpy.data.objects.remove(o)


# ---- the case ------------------------------------------------------------------------------------------------

RAISED = 6  # how far the board stands off the case
DEEP = 16  # and the case off the wall
MID = (H / 2 - TOP - RAISED * SIN) / COS - 4 * SQ  # where the middle of the board is


def plane_y(from_top, z=0.0):
    """Where on the leaning plane something is that is seen this far down from the top of the case."""
    return (H / 2 - from_top - z * SIN) / COS


def frame(name, w, h, profile, along_x, along_y=None, sharp=40):
    """A frame, mitred at the corners, w by h on the outside. The profile is (how far in, how high)."""
    n, made = len(profile), []
    for i in range(4):
        long, deep = (w / 2, h / 2) if i % 2 == 0 else (h / 2, w / 2)
        a = math.pi / 2 * i
        c, s = round(math.cos(a)), round(math.sin(a))
        v = [(e * (long - d), -(deep - d), z) for e in (-1, 1) for d, z in profile]
        v = [(x * c - y * s, x * s + y * c, z) for x, y, z in v]
        f = [(k, n + k, n + k + 1, k + 1) for k in range(n - 1)] + [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))]
        o = mesh(f"{name} {i}", v, f, along_x if i % 2 == 0 or not along_y else along_y)
        o.data.set_sharp_from_angle(angle=math.radians(sharp))
        made.append(o)
    return made


def words(text, size, m, font="LibreCaslonText%5Bwght%5D.ttf", gap=1.0):
    c = bpy.data.curves.new("words", "FONT")
    c.body, c.size, c.align_x, c.align_y, c.space_character = text, size, "CENTER", "CENTER", gap
    c.font = bpy.data.fonts.load(os.path.join(HERE, "font", font), check_existing=True)
    c.extrude = 0.02
    o = bpy.data.objects.new("words", c)
    scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o


def old_brass(name, rough=0.3, along="x", light_=(0.78, 0.52, 0.22), dark=(0.52, 0.32, 0.12), plate=False):
    """Brass that was brushed once, and has gone brown where nobody rubs it: on a plate, that is out towards its ends."""
    m = stuff(name, BRASS, rough, 1.0)  # (its colours are below)
    nt, b = m.node_tree, m.node_tree.nodes["Principled BSDF"]
    at = node(nt, "TexCoord")
    fine = node(nt, "Mapping", {0: at.outputs["Object"], "Scale": (0.03, 1, 1) if along == "x" else (1, 0.03, 1)})
    lines = node(nt, "TexNoise", {0: fine.outputs[0], "Scale": 4.0, "Detail": 6.0})
    blot = node(nt, "TexNoise", {0: at.outputs["Object"], "Scale": 0.09, "Detail": 6.0})
    k = node(nt, "MapRange", {0: blot.outputs[0], 1: 0.35, 2: 0.7})
    if plate:
        off = node(nt, "VectorMath", {0: at.outputs["Generated"], 1: (0.5, 0.5, 0.5)}, operation="SUBTRACT")
        far = node(nt, "SeparateXYZ", {0: node(nt, "VectorMath", {0: off.outputs[0]}, operation="ABSOLUTE").outputs[0]})
        far = node(nt, "Math", {0: far.outputs[0], 1: far.outputs[1]}, operation="MAXIMUM")
        far = node(nt, "MapRange", {0: far.outputs[0], 1: 0.26, 2: 0.52, 3: -0.25, 4: 0.75})
        k = node(nt, "Math", {0: k.outputs[0], 1: far.outputs[0]}, operation="ADD", use_clamp=True)
    col = node(nt, "Mix", {0: k.outputs[0], 6: (*light_, 1), 7: (*dark, 1)}, data_type="RGBA")
    hair = node(nt, "MapRange", {0: lines.outputs[0], 1: 0.3, 2: 0.7, 3: 0.8, 4: 1.1})
    col = node(nt, "VectorMath", {0: col.outputs[2], "Scale": hair.outputs[0]}, operation="SCALE")
    nt.links.new(dirt(nt, col.outputs[0], 0.6, 3), b.inputs["Base Color"])
    ro = node(nt, "MapRange", {0: blot.outputs[0], 1: 0.3, 2: 0.7, 3: rough - 0.06, 4: rough + 0.12})
    nt.links.new(ro.outputs[0], b.inputs["Roughness"])
    soft = node(nt, "Bevel", {0: 0.4}, samples=6)
    bump = node(nt, "Bump", {"Height": lines.outputs[0], "Strength": 0.3, "Distance": 0.05, "Normal": soft.outputs[0]})
    nt.links.new(bump.outputs[0], b.inputs["Normal"])
    return m


def flat_brass(name):
    """A plate lies full in the light, where polished brass would be as pale as paper: this has dulled."""
    return old_brass(name, 0.38, "x", (0.39, 0.262, 0.108), (0.25, 0.158, 0.063), plate=True)


def screw(x, y, z, r, m, turn):
    """A small round-headed screw; whoever drove it in stopped where it was tight."""
    o = lathe("screw", [(0, -1), (r, -1), (r, 0.2), *[(r * math.cos(a), 0.2 + r * 0.42 * math.sin(a)) for a in (math.pi / 2 * k / 8 for k in range(1, 9))][:-1], (0, 0.2 + r * 0.42)], m, 48)
    saw(o, block("slot", r * 3, r * 0.34, 5))
    o.children[0].location = (0, 0, r * 0.2)
    return on(o, x, y, z, turn)


def paper(name, colour):
    """Card that has been handled: a little uneven, and in the shade under the edge that holds it."""
    m = worn(stuff(name, colour, 0.85, spec=0.2), 1.4, 0.05, 0.05, 8)
    nt, b = m.node_tree, m.node_tree.nodes["Principled BSDF"]
    cloud = node(nt, "TexNoise", {0: node(nt, "TexCoord").outputs["Object"], "Scale": 0.035, "Detail": 9.0, "Roughness": 0.62})
    k = node(nt, "MapRange", {0: cloud.outputs[0], 1: 0.35, 2: 0.7})
    col = node(nt, "Mix", {0: k.outputs[0], 6: (*colour, 1), 7: (*(c * d for c, d in zip(colour, (0.93, 0.89, 0.80))), 1)}, data_type="RGBA")
    nt.links.new(dirt(nt, col.outputs[2], 0.75, 9), b.inputs["Base Color"])
    return m


def case():
    daylight()
    rail = dict(scan="walnut_veneer", dark=(0.040, 0.015, 0.006), light_=(0.200, 0.085, 0.034), rough=0.6, grain="y", size=1100, vary=0.05, grime=0.45)
    frame_x, frame_y = veneer("frame x", along="x", **rail), veneer("frame y", along="y", **rail)
    body_m = veneer("body", "european_walnut_veneer_04", (0.050, 0.020, 0.008), (0.140, 0.060, 0.025), 0.6, size=800, vary=0, grime=0.5)
    drawer_m = veneer("drawer", "smoked_walnut_veneer", (0.034, 0.012, 0.005), (0.260, 0.115, 0.046), 0.55, size=760, vary=0, grime=0.4)
    maple = veneer("maple", "white_maple_veneer", (0.40, 0.220, 0.092), (0.56, 0.345, 0.162), 0.55, size=700, vary=0.08)
    # (a lighter plank than the case, or black pieces would be lost on it from across the room)
    walnut = veneer("walnut", "walnut_veneer", (0.084, 0.034, 0.014), (0.325, 0.153, 0.066), 0.55, grain="y", size=900, vary=0.14)
    pale = stuff("pale line", (0.74, 0.55, 0.32), 0.45)
    dark = stuff("dark line", (0.020, 0.012, 0.008), 0.8, spec=0.08)
    metal, dull = old_brass("brass"), flat_brass("plate")

    # the case itself, and the drawer in its foot
    # (a hair more than fills the picture, so that no edge of it is clear)
    top, bottom = plane_y(-1.5), (-H / 2 - 1.4 + DEEP * SIN) / COS
    body = on(block("body", W + 0.8, top - bottom, DEEP, body_m, 1.8), 0, (top + bottom) / 2, -DEEP)
    d0, d1 = plane_y(424), plane_y(545)
    hollow = block("hollow", 402, d0 - d1 + 2, 20)
    saw(body, hollow)
    hollow.location = (0, (d0 + d1) / 2 - (top + bottom) / 2, DEEP - 8)
    on(block("inside", 410, d0 - d1 + 8, 1, dark), 0, (d0 + d1) / 2, -9)
    on(block("drawer", 399.6, d0 - d1 - 0.4, 8, drawer_m, 1.1), 0, (d0 + d1) / 2, -7)

    # the board: a frame mitred at the corners, a thin line let in all round, and sixty-four squares
    prof = [(0, 0), (0, RAISED - 1.6), (0.5, RAISED - 0.5), (1.6, RAISED), (18, RAISED), (18, 0)]
    line = [(0, 0), (0, RAISED - 0.05), (1.5, RAISED - 0.05), (1.5, 0)]
    for o in frame("rail", 440.8, 440, prof, frame_x, frame_y) + frame("line", 440 - 37.2, 440 - 37.2, line, pale):
        on(o, 0, MID)
    on(block("ground", 418, 418, RAISED - 0.35, dark), 0, MID)
    rnd = np.random.default_rng(7)
    for r in range(8):
        for f in range(8):
            q = on(block(f"square {r}{f}", SQ - 0.22, SQ - 0.22, 2, maple if (r + f) % 2 == 0 else walnut, 0.22), (f - 3.5) * SQ, MID + (3.5 - r) * SQ, RAISED - 2)
            # laid by hand: not one of them is perfectly level, and that is what the light finds
            q.rotation_euler = (rnd.normal(0, 0.0022), rnd.normal(0, 0.0022), 0)

    # the plate with its name
    y = plane_y(21.5)
    plate = on(block("plate", 108, 27, 1.6, dull, 0.9), 0, y, 0)
    ink = stuff("ink", (0.012, 0.008, 0.005), 0.9, spec=0.1)
    # (cut twice, a hair apart, so that the thin strokes are not lost)
    for dx in (-0.16, 0.16):
        on(words("chess", 18, ink, gap=1.1), dx, y - 0.2, 1.7 + dx / 10)
    for x, t in ((-44, 0.5), (44, 2.2)):
        screw(x, y, 1.2, 2.5, metal, t)

    # the holder for the slip of card that says whose move it is
    y0, y1 = plane_y(483), plane_y(434)
    yc, hh = (y0 + y1) / 2, (y1 - y0) / 2
    on(block("card", 296, hh * 2 - 3, 0.7, paper("card", (0.86, 0.80, 0.66))), 0.4, yc + 0.6, 1.1, math.radians(0.12))
    lip = [(0, 0.8), *[(2.05 - 2.05 * math.cos(a), 1.6 + 2.2 * math.sin(a)) for a in (math.pi * k / 14 for k in range(15))], (4.1, 1)]
    for o in frame("lip", 304, hh * 2 + 2, lip, metal, sharp=80):
        on(o, 0, yc)
    for s in (-1, 1):
        ear = on(lathe("ear", [(0, 0), (8.4, 0), (8.4, 0.9), (8.0, 1.4), (0, 1.4)], dull, 64), s * 156.6, yc, 0.9)
        ear.scale = (1, 1.15, 1)
        screw(s * 159, yc, 2.2, 2.6, metal, 0.9 if s > 0 else 2.6)

    # (a part of it, from x, y to x, y from its top left corner, to look at closely)
    x0, y0, x1, y1 = [float(v) for v in only] if only else (0, 0, W, H)
    look(x0 - W / 2, H / 2 - y1, x1 - W / 2, H / 2 - y0, scale, samples)
    shoot(f"{out}/case.png")


# ---- what goes on it -----------------------------------------------------------------------------------------


def table():
    """The wood under a small thing: not in the picture itself, only the shadow that falls on it."""
    o = on(mesh("table", [(-900, -900, 0), (900, -900, 0), (900, 900, 0), (-900, 900, 0)], [(0, 1, 2, 3)], stuff("table", (0.3, 0.18, 0.1), 0.9, spec=0.0), False))
    o.is_shadow_catcher = True


def small(name, size, things):
    """One small thing in the middle of its own picture, with the shadow it throws right beside it."""
    w, h = size
    look(-w / 2, -h / 2, w / 2, h / 2, scale, samples)
    shoot(f"{out}/{name}.png")
    for o in things:
        bpy.data.objects.remove(o)


def marks():
    daylight()
    table()
    metal = old_brass("brass", 0.26)
    enamel = worn(stuff("enamel", (0.30, 0.010, 0.006), 0.3, spec=0.5, Coat_Weight=0.6, Coat_Roughness=0.12), 0.5, 0.08, 0.05)
    dome = [(0, 0), (6.0, 0), (6.1, 0.5), *[(6.1 * math.cos(a), 0.5 + 3.0 * math.sin(a)) for a in (math.pi / 2 * k / 12 for k in range(1, 12))], (0, 3.5)]
    small("mark-stud", MARKS["stud"], [on(lathe("stud", dome, metal, 96), turn=0.7)])
    for name, m in (("ring", metal), ("ember", enamel)):
        band = [(18.3 + 1.8 + 1.8 * math.cos(a), 0.6 + 1.7 * math.sin(a)) for a in (2 * math.pi * k / 20 for k in range(21))]
        small("mark-" + name, MARKS[name], [on(lathe(name, band, m, 200))])
    wire = [(0, 0), *[(1.4 - 1.4 * math.cos(a), 0.4 + 1.5 * math.sin(a)) for a in (math.pi * k / 10 for k in range(11))], (2.8, 0)]
    small("mark-square", MARKS["square"], [on(o) for o in frame("wire", SQ - 1.2, SQ - 1.2, wire, metal, old_brass("brass y", 0.26, "y"), 80)])


def keys():
    daylight()
    table()
    maple = veneer("maple key", "white_maple_veneer", (0.56, 0.34, 0.155), (0.76, 0.52, 0.27), 0.5, size=520, vary=0, grime=0.3)
    metal, plate = old_brass("brass"), flat_brass("plate")
    key = on(block("key", 116, 44, 4.2, maple, 1.7))
    small("key", KEY, [key, *[p for x, t in ((-51.5, 0.4), (51.5, 1.9)) for p in pin(x, 4.1, metal, t)]])
    key = on(block("key b", 116, 44, 2.6, plate, 1.1))
    small("key-brass", KEY, [key, *[p for x, t in ((-51.5, 1.1), (51.5, 2.7)) for p in pin(x, 2.5, metal, t)]])


def pin(x, z, m, turn):
    o = screw(x, 0, z, 2.2, m, turn)
    return [*o.children, o]


def tray():
    """Where the four pieces wait that a pawn may turn into."""
    daylight()
    table()
    rail = dict(scan="walnut_veneer", dark=(0.040, 0.015, 0.006), light_=(0.200, 0.085, 0.034), rough=0.6, grain="y", size=1100, vary=0.05, grime=0.45)
    baize = worn(stuff("baize", (0.056, 0.090, 0.060), 1.0, spec=0.05), 1.6, 0.0, 0.9, 8)
    wall = [(0, 0), (0, 8), (0.5, 9.2), (1.6, 9.8), (5.4, 9.8), (6.5, 9.2), (7, 8), (7, 0)]
    made = [on(o) for o in frame("wall", 256, 108, wall, veneer("tray x", along="x", **rail), veneer("tray y", along="y", **rail))]
    small("tray", TRAY, [*made, on(block("floor", 246, 98, 1.2, baize))])


for name in what.split(","):
    for o in list(scene.objects):
        if o != lean:
            bpy.data.objects.remove(o)
    {"case": case, "pieces": pieces, "shades": shades, "marks": marks, "keys": keys, "tray": tray}[name]()
