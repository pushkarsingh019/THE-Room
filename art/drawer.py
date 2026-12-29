# What lies in the drawer, and the drawer's brass knob: small real things, photographed (src/client/wall/pictures/drawer/).
#   python3 art/drawer.py papers <work>                              what is written and printed on them (Pillow, numpy)
#   bash art/blender.sh art/drawer.py -- <work> [names|all] [px] [samples]
#   python3 art/drawer.py pack <work> src/client/wall/pictures/drawer
# <work> has a folder `models` with these from Poly Haven (glTF): chess_set (1k), stationery_supplies and postcard_set_01
# (2k); the wood is oak_veneer_01, from the folder of scans the room was made with.
# "papers" also wants fontTools and brotli, to unpack the room's own two typefaces.
#
# Everything is modelled in millimetres, lying on z = 0 as in a drawer: x to the right, y away from us, z up. Each thing is
# then brought to the same size, so that one light and one camera, tipped a little, serve them all.
import math
import os
import random
import sys

import numpy as np

IN_BLENDER = "--" in sys.argv
ARGS = sys.argv[sys.argv.index("--") + 1 :] if IN_BLENDER else sys.argv[2:]
WORK = os.path.abspath(os.path.expanduser(ARGS[0]))
ASSETS = os.path.join(os.path.expanduser(os.environ.get("ROOM_ART", "~/.cache/room-art")), "assets3d")
NAMES = ["note", "photo", "sticker", "watch", "chess", "draw", "map", "page", "window", "sound", "box", "key", "decorate", "records"]
HERE = os.path.dirname(os.path.abspath(__file__))
rnd = random.Random(7)


def at(name):
    return os.path.join(WORK, "papers", name + ".png")


# ---- what is written, printed and painted on them --------------------------------------------------------------


def papers():
    from fontTools.ttLib import TTFont
    from PIL import Image, ImageDraw, ImageFilter, ImageFont

    os.makedirs(os.path.join(WORK, "papers"), exist_ok=True)
    rng = np.random.default_rng(5)

    def font(name, size, weight):
        path = os.path.join(WORK, "papers", name.split("-")[0] + ".ttf")
        if not os.path.exists(path):
            t = TTFont(os.path.join(HERE, "../node_modules/@fontsource-variable", name.split("-latin")[0], "files", name + ".woff2"))
            t.flavor = None
            t.save(path)
        f = ImageFont.truetype(path, size)
        f.set_variation_by_axes([weight] if name.startswith("caveat") else [24, weight])
        return f

    hand = lambda s, w=500: font("caveat-latin-wght-normal", s, w)
    type_ = lambda s, w=700: font("bricolage-grotesque-latin-opsz-normal", s, w)

    def cloud(n, power=2.2, low=0):
        """A soft random landscape, 0 to 1, that joins up at its edges."""
        f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.fftfreq(n)[None] ** 2
        f = np.sqrt(f)
        f[0, 0] = 1
        amp = f**-power * (f * n > low)
        a = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * amp).real
        a -= a.min()
        return a / a.max()

    def picture(a):
        return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

    def written(size, paper, lines, ink, f, x, y, step):
        """Lines of handwriting: no two at quite the same height, slope or weight."""
        im = Image.new("RGB", size, paper)
        for i, s in enumerate(lines):
            strip = Image.new("L", (size[0], step * 2), 0)
            ImageDraw.Draw(strip).text((x + rng.integers(-6, 7), step // 2), s, font=f, fill=235)
            strip = strip.rotate(rng.uniform(-0.2, 0.9), Image.BICUBIC)
            im.paste(Image.new("RGB", strip.size, ink), (0, y + i * step + int(rng.integers(-4, 5))), strip)
        return im

    # the top note of the pad
    written((760, 760), (250, 218, 108), ["oat milk", "lemons", "bread"], (62, 52, 74), hand(170, 600), 90, 90, 170).save(at("note"))

    # a letter, in blue-black ink
    lines = ["when you are here", "", "breakfast at the window", "the long way to the sea", "that film, at last", "teach me the soup", "nothing at all on sunday", "a photo of us two"]
    written((1000, 1360), (247, 241, 226), lines, (36, 44, 78), hand(92, 560), 120, 70, 140).save(at("page"))

    # a cinema ticket, for the only two there are
    t = Image.new("RGB", (1200, 560), (196, 74, 52))
    d = ImageDraw.Draw(t)
    cream = (247, 226, 190)
    d.rectangle((70, 60, 1130, 500), outline=cream, width=10)
    d.line([(890, 70), (890, 490)], fill=cream, width=6)
    d.text((480, 190), "ADMIT", font=type_(130, 800), fill=cream, anchor="mm")
    d.text((480, 350), "TWO", font=type_(190, 800), fill=cream, anchor="mm")
    no = Image.new("L", (420, 160), 0)
    ImageDraw.Draw(no).text((210, 80), "0214", font=type_(120, 600), fill=255, anchor="mm")
    no = no.rotate(90, expand=True)
    t.paste(Image.new("RGB", no.size, cream), (935, 70), no)
    grain = np.asarray(t).astype(float) * (0.94 + 0.12 * cloud(1200, 0.9)[:560, :, None])
    picture(grain).save(at("ticket"))

    # a map of nowhere in particular: a coast, hills, two towns and the roads between them
    n = 1536
    y, x = np.mgrid[0:n, 0:n] / n
    h = cloud(n, 2.1) * 0.75 + 0.5 * (0.55 * x + 0.65 * (1 - y)) ** 1.2 - 0.12
    river = np.abs(x - 0.60 - 0.09 * np.sin(y * 7 + 1) - 0.03 * np.sin(y * 19)) - 0.004 - 0.006 * y
    sea = h < 0.30
    wood = (cloud(n, 1.9) > 0.55) & ~sea & (h > 0.36)
    a = np.empty((n, n, 3))
    a[:] = (243, 233, 206)
    a[h > 0.62] = (238, 220, 184)
    a[wood] = (190, 208, 152)
    level = np.floor(h * 34)
    edge = lambda m, by: np.logical_or(m != np.roll(m, by, 0), m != np.roll(m, by, 1))
    a[edge(level, 2) & ~sea] = (206, 170, 120)
    water = sea | (river < 0)
    a[water] = (150, 200, 214)
    a[edge(water, 4)] = (74, 132, 160)
    im = picture(a)
    d = ImageDraw.Draw(im)
    for k in range(1, 6):
        d.line([(k * n / 6, 0), (k * n / 6, n)], fill=(120, 160, 178), width=2)
        d.line([(0, k * n / 6), (n, k * n / 6)], fill=(120, 160, 178), width=2)

    def road(pts, wide, colour, case):
        t = np.linspace(0, len(pts) - 1, 200)
        p = np.array(pts, float)
        c = [np.interp(t, range(len(pts)), p[:, i]) for i in (0, 1)]
        k = np.hanning(41) / np.hanning(41).sum()
        c = [np.convolve(np.pad(v, 20, "edge"), k, "valid") for v in c]
        xy = [(u * n, v * n) for u, v in zip(*c)]
        d.line(xy, fill=case, width=wide + 8, joint="curve")
        d.line(xy, fill=colour, width=wide, joint="curve")

    road([(0.36, 0), (0.42, 0.2), (0.62, 0.34), (0.8, 0.36), (1, 0.52)], 13, (250, 240, 215), (150, 120, 90))
    road([(0.62, 0.34), (0.66, 0.6), (0.9, 0.8), (1, 0.83)], 13, (250, 240, 215), (150, 120, 90))
    road([(0.1, 0), (0.24, 0.16), (0.42, 0.2), (0.7, 0.08), (1, 0.14)], 24, (222, 98, 58), (150, 62, 40))
    for cx, cy, r in ((0.42, 0.2, 40), (0.62, 0.34, 58)):
        for _ in range(r):
            u, v = cx * n + rng.normal(0, r), cy * n + rng.normal(0, r * 0.8)
            s = rng.uniform(7, 15)
            d.rectangle((u, v, u + s, v + s * rng.uniform(0.6, 1.4)), fill=(150, 84, 62))
    im = im.filter(ImageFilter.GaussianBlur(0.8))
    sheet = Image.new("RGB", (n + 120, n + 120), (247, 241, 226))
    sheet.paste(im, (60, 60))
    sheet.save(at("map"))

    # washes left to dry in the lid of the paint tin
    n = 512
    wet = np.ones((n, n, 3)) * 246
    for cx, cy, r, c in ((0.2, 0.5, 0.17, (60, 104, 170)), (0.27, 0.64, 0.13, (92, 62, 130)), (0.52, 0.42, 0.15, (214, 120, 40)), (0.56, 0.6, 0.12, (196, 60, 48)), (0.82, 0.52, 0.15, (92, 132, 62)), (0.78, 0.4, 0.09, (222, 178, 52))):
        yy, xx = np.mgrid[0:n, 0:n] / n
        dist = np.hypot((xx - cx) * 1.1, yy - cy) + (cloud(n, 1.7) - 0.5) * 0.28
        m = np.clip((r - dist) / 0.05, 0, 1)
        # a wash dries darkest at its rim
        m = m * (0.42 + 0.35 * cloud(n, 1.5) + 0.35 * np.exp(-(((r - dist) / 0.02 - 1) ** 2)))
        wet = wet * (1 - m[..., None]) + np.array(c) * m[..., None]
    picture(wet).save(at("washes"))

    # three of Poly Haven's postcards, without their borders
    cards = Image.open(os.path.join(WORK, "models/postcard_set_01/textures/postcard_set_01_diff_2k.jpg")).convert("RGB")
    crop = lambda c, r, w, h, cx=0.5: (lambda x, y: cards.crop((round(x), round(y), round(x + w), round(y + h))))(50 + c * 512 + (410 - w) * cx, 52 + r * 354)

    def printed(im, w, h, margin):
        out = Image.new("RGB", (w, h), (250, 248, 243))
        out.paste(im.resize((w - 2 * margin, h - 2 * margin), Image.LANCZOS), (margin, margin))
        return out

    printed(crop(0, 4, 322, 230, 0.3), 1020, 760, 46).save(at("photo1"))
    printed(crop(1, 0, 172, 230, 0.75), 760, 1000, 46).save(at("photo2"))

    # the sleeve of a record that was never made: three suns, one behind the other, printed a little out of line
    n = 900
    s = Image.new("RGB", (n * 2, n * 2), (222, 172, 84))
    d = ImageDraw.Draw(s)
    for cy, r, c in ((1010, 640, (196, 92, 58)), (1190, 520, (240, 226, 198)), (1370, 400, (62, 92, 122))):
        d.pieslice((n - r, cy - r, n + r, cy + r), 180, 360, fill=c)
    d.rectangle((0, 1364, 2 * n, 1376), fill=(222, 172, 84))
    s = np.asarray(s.resize((n, n), Image.LANCZOS)).astype(float) * (0.95 + 0.09 * cloud(n, 0.8)[..., None])
    picture(s + rng.normal(0, 2.5, (n, n, 1))).save(at("sleeve"))

    # a computer's desktop: hills far away, and one window open on them
    s = crop(2, 0, 400, 236).resize((1200, 760), Image.LANCZOS).filter(ImageFilter.GaussianBlur(9))
    s = Image.blend(s, Image.new("RGB", s.size, (92, 128, 170)), 0.45)
    shade = Image.new("L", s.size, 0)
    ImageDraw.Draw(shade).rounded_rectangle((210, 130, 1010, 680), 26, fill=150)
    s.paste((18, 24, 38), (0, 0), shade.filter(ImageFilter.GaussianBlur(28)))
    win = Image.new("RGB", (800, 520), (250, 249, 246))
    win.paste(crop(3, 2, 400, 232).resize((800, 464), Image.LANCZOS), (0, 60))
    d = ImageDraw.Draw(win)
    for i, c in enumerate(((236, 106, 94), (244, 190, 79), (98, 197, 84))):
        d.ellipse((24 + i * 40, 18, 48 + i * 40, 42), fill=c)
    mask = Image.new("L", win.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 799, 519), 24, fill=255)
    s.paste(win, (200, 110), mask)
    s.save(at("screen"))


# ---- the pictures the browser gets ----------------------------------------------------------------------------


def pack():
    from PIL import Image, ImageFilter

    out = ARGS[1]
    os.makedirs(out, exist_ok=True)

    def save(name, im, quality, most=9.0, **more):
        """As good as it can be without weighing more than it may."""
        path = os.path.join(out, name + ".webp")
        im.save(path, method=6, quality=quality, **more)
        size = os.path.getsize(path) / 1024
        if size > most and quality > 60:
            return save(name, im, quality - 2, most, **more)
        print(f"{name}.webp {im.width}x{im.height} {size:.1f} KB at {quality}")

    for name in NAMES + ["knob"]:
        im = Image.open(os.path.join(WORK, "shots", name + ".png")).convert("RGBA")
        px = 128 if name == "knob" else 192
        a = np.asarray(im).astype(np.float32) / 255
        # shrunk with its edge taken into account, so that no dark line is left round it
        a[..., :3] *= a[..., 3:]
        a = np.stack([np.asarray(Image.fromarray(a[..., i]).resize((px, px), Image.LANCZOS)) for i in range(4)], -1)
        al = np.clip(a[..., 3:], 0, 1)
        rgb = np.clip(a[..., :3] / np.maximum(al, 1e-3), 0, 1)
        # a shadow on warm paper is brown, not black
        dark = np.clip(1 - rgb.max(-1, keepdims=True) * 12, 0, 1) * (al < 0.97)
        rgb = rgb + dark * np.array([44, 28, 16]) / 255
        # its last faint reach would show as a square, and is let go; the rest is gone before the edge, where it would be cut
        al = al * (1 - dark) + np.clip(al - 0.045, 0, 1) / 0.955 * dark
        d = np.minimum(np.arange(px), np.arange(px)[::-1]) / (px * 0.11)
        d = np.clip(np.minimum.outer(d, d), 0, 1)[..., None]
        al = al * (1 - dark * (1 - d * d * (3 - 2 * d)))
        im = Image.fromarray((np.concatenate([np.clip(rgb, 0, 1), al], -1) * 255 + 0.5).astype(np.uint8), "RGBA")
        im = Image.merge("RGBA", (*im.convert("RGB").filter(ImageFilter.UnsharpMask(0.7, 45, 0)).split(), im.getchannel("A")))
        save(name, im, 84, alpha_quality=80)

    # the paper the drawer is lined with, which goes on for ever: its grain, and a few of its fibres
    n = 480
    rng = np.random.default_rng(3)
    f = np.hypot(np.fft.fftfreq(n)[:, None], np.fft.fftfreq(n)[None])
    f[0, 0] = 1
    grain = lambda p, lo: (lambda g: g / g.std())(np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * f**-p * (f > lo)).real)
    a = np.ones((n, n, 3)) * (250, 245, 235) + (grain(0.35, 0.03) * 1.5)[..., None]
    for _ in range(40):
        x, y, t, bend = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(0, 6.3), rng.uniform(-0.05, 0.05)
        for _ in range(int(rng.uniform(6, 22))):
            x, y, t = x + math.cos(t), y + math.sin(t), t + bend
            a[int(y) % n, int(x) % n] -= (5, 7, 10)
    save("lining", Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)), 90, 8)

    # the edge of the drawer: the same oak as the table, one length along it and one down it (its grain runs down the scan)
    oak = Image.open(os.path.join(ASSETS, "oak_veneer_01/Diffuse.jpg")).convert("RGB")
    w, h = oak.size
    for name, x, turn in (("rail", 0.3, 90), ("stile", 0.62, 0)):
        a = np.asarray(oak.crop((round(w * x), 0, round(w * x + w / 40), h)).resize((16, 640), Image.LANCZOS)).astype(float)
        k = np.clip((np.arange(640) - 560) / 79, 0, 1)[:, None, None]
        a = a * (1 - k) + a[::-1] * k  # its two ends meet
        save(name, Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).rotate(turn, expand=True), 84, 4)


if not IN_BLENDER:
    {"papers": papers, "pack": pack}[sys.argv[1]]()
    sys.exit()

# ---- from here on in Blender ----------------------------------------------------------------------------------

sys.path.insert(0, HERE)
from mathutils import Matrix  # noqa: E402
from studio import *  # noqa: E402,F403

TILT = math.radians(30)  # how far the camera is tipped from looking straight down


def hexa(s):
    c = [int(s[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v < 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def printed(name, rough=0.6, tint=None, **more):
    """A material with one of the papers on it."""
    m = stuff(name, rough=rough, **more)
    nt = m.node_tree
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(at(name), check_existing=True)
    nt.links.new(t.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return m


def put(o, x=0, y=0, z=0, turn=0.0):
    o.location = (x, y, z)
    o.rotation_mode = "XYZ"
    o.rotation_euler = (0, 0, math.radians(turn))
    return o


def group(objs, x=0, y=0, z=0, turn=0.0):
    """Move several things as one."""
    e = bpy.data.objects.new("group", None)
    scene.collection.objects.link(e)
    for o in objs:
        o.parent = o.parent or e
    return put(e, x, y, z, turn)


def cut(name, outlines, thick, m, bevel=0.3, z=0.0):
    """A plate cut out along an outline; the outlines inside the first are holes. It lies on z."""
    c = bpy.data.curves.new(name, "CURVE")
    c.dimensions = "2D"
    c.fill_mode = "BOTH"
    c.extrude = thick / 2 - bevel
    c.bevel_depth = bevel
    c.bevel_resolution = 3
    c.offset = -bevel
    for pts in outlines:
        s = c.splines.new("POLY")
        s.points.add(len(pts) - 1)
        for p, (x, y) in zip(s.points, pts):
            p.co = (x, y, 0, 1)
        s.use_cyclic_u = True
    c.materials.append(m)
    o = bpy.data.objects.new(name, c)
    o.location.z = z + thick / 2
    scene.collection.objects.link(o)
    return o


def tube(name, pts, r, m, closed=False):
    c = bpy.data.curves.new(name, "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = r
    c.bevel_resolution = 4
    s = c.splines.new("POLY")
    s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts):
        p.co = (*q, 1)
        p.radius = 1
    s.use_cyclic_u = closed
    s.use_smooth = True
    c.materials.append(m)
    o = bpy.data.objects.new(name, c)
    scene.collection.objects.link(o)
    return o


def rounded(w, h, r, n=8, x=0, y=0):
    p = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        p += [(x + cx + r * math.cos(math.radians(a0 + 90 * i / n)), y + cy + r * math.sin(math.radians(a0 + 90 * i / n))) for i in range(n + 1)]
    return p


def ring(r, n=96, x=0, y=0):
    return [(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)]


def sheet(name, w, h, m, lift=lambda u, v: 0, n=60, thick=0.25, shape=None):
    """A piece of paper, bent as `lift` says (u across, v up, 0 to 1; millimetres off the table)."""
    v, f, uv = [], [], []
    for j in range(n + 1):
        for i in range(n + 1):
            a, b = i / n, j / n
            v.append(((a - 0.5) * w, (b - 0.5) * h, lift(a, b)))
            uv.append((a, b))
    for j in range(n):
        for i in range(n):
            k = j * (n + 1) + i
            f.append((k, k + 1, k + n + 2, k + n + 1))
    o = mesh(name, v, f, m)
    l = o.data.uv_layers.new(name="uv")
    for loop in o.data.loops:
        l.data[loop.index].uv = uv[loop.vertex_index]
    s = o.modifiers.new("thick", "SOLIDIFY")
    s.thickness = thick
    s.offset = 1
    return o


def block(name, w, d, h, m, bevel=0.6, x=0, y=0, z=0):
    """A box standing on z."""
    v = [(x + sx * w / 2, y + sy * d / 2, z + sz * h) for sx in (-1, 1) for sy in (-1, 1) for sz in (0, 1)]
    o = mesh(name, v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], m)
    b = o.modifiers.new("edge", "BEVEL")
    b.width = bevel
    b.segments = 3
    return o


def timber(name, folder, scale, turn=0, dark=1.0):
    """Wood from a scan. `scale` is how many millimetres the scan is wide, `turn` which way its grain runs."""
    m = stuff(name, rough=0.55)
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    c = nt.nodes.new("ShaderNodeTexCoord")
    p = nt.nodes.new("ShaderNodeMapping")
    p.inputs["Scale"].default_value = (1 / scale,) * 3
    p.inputs["Rotation"].default_value = (0, 0, math.radians(turn))
    p.inputs["Location"].default_value = (rnd.random(), rnd.random(), rnd.random())
    nt.links.new(c.outputs["Object"], p.inputs[0])
    for file, to in (("Diffuse", "Base Color"), ("Rough", "Roughness")):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(CACHE, "assets3d", folder, file + ".jpg"), check_existing=True)
        t.projection = "BOX"
        t.projection_blend = 0.1
        if to != "Base Color":
            t.image.colorspace_settings.name = "Non-Color"
        nt.links.new(p.outputs[0], t.inputs[0])
        if to == "Base Color":
            g = nt.nodes.new("ShaderNodeHueSaturation")
            g.inputs["Value"].default_value = dark
            nt.links.new(t.outputs[0], g.inputs["Color"])
            nt.links.new(g.outputs[0], b.inputs[to])
        else:
            nt.links.new(t.outputs[0], b.inputs[to])
    return m


def scan(asset, node, length):
    """One thing out of a Poly Haven model, its middle at the origin and its longest side along x, `length` long."""
    was = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(WORK, "models", asset, asset + ".gltf"))
    new = [o for o in scene.objects if o not in was]
    keep = next(o for o in new if o.name.split(".")[0] == node)
    mw = keep.matrix_world.copy()
    keep.parent = None
    for o in new:
        if o != keep:
            bpy.data.objects.remove(o)
    keep.data.transform(mw)
    keep.matrix_world.identity()
    p = np.array([v.co for v in keep.data.vertices])
    lo, hi = p.min(0), p.max(0)
    print("SCAN", node, "size", (hi - lo).round(4), flush=True)
    keep.data.transform(Matrix.Translation(Vector(-(lo + hi) / 2)))
    k = int((hi - lo).argmax())
    if k == 1:
        keep.data.transform(Matrix.Rotation(math.radians(-90), 4, "Z"))
    elif k == 2:
        keep.data.transform(Matrix.Rotation(math.radians(90), 4, "Y"))
    keep.data.transform(Matrix.Scale(length / float((hi - lo).max()), 4))
    keep.data.shade_smooth()
    return keep


# ---- the things -----------------------------------------------------------------------------------------------


def note():
    """A pad of coloured notes, the top ones coming up at the foot, and what is left of a pencil."""
    colours = [hexa("#8fc0de")] * 9 + [hexa("#ef9fae")] * 11 + [hexa("#f8d85f")] * 16
    z = 0
    made = {}
    objs = []
    for i, c in enumerate(colours):
        m = made.setdefault(c, stuff("paper", c, 0.8))
        turn = -3.5 if i < 9 else 4 if i < 20 else -1
        o = block("leaf", 76, 76, 0.42, m, 0.05, z=z)
        objs.append(put(o, rnd.uniform(-0.35, 0.35), rnd.uniform(-0.35, 0.35), 0, turn + rnd.uniform(-0.35, 0.35)))
        z += 0.44
    for k, top in enumerate((9.0, 17.0)):
        curl = lambda u, v, t=top: t * max(0, 1 - v / 0.62) ** 2 * (0.55 + 0.65 * u)
        o = sheet("note", 76, 76, printed("note", 0.8) if k else made[colours[-1]], curl, thick=0.2)
        objs.append(put(o, 0.2 * k, 0, z + 0.3 + 0.4 * k, -1 - 0.6 * k))
    p = scan("stationery_supplies", "stationery_supplies_pencil_used", 120)
    for v in p.data.vertices:
        v.co.x -= 40 if v.co.x > 0 else 0  # much sharpened
    put(p, 38, -30, 4, 36)
    return 116, objs


def photo():
    """Two prints on glossy paper, each bent a little by its own years in a drawer."""
    bend = lambda k, s: lambda u, v: k * (2 * u - 1 + s) ** 2 + 0.6 * k * (2 * v - 1) ** 2 * 0.3
    under = put(sheet("photo2", 76, 100, printed("photo2", 0.28, Coat_Weight=0.5, Coat_Roughness=0.12), bend(3.4, 0.2)), 17, 11, 0.2, -13)
    top = put(sheet("photo1", 102, 76, printed("photo1", 0.28, Coat_Weight=0.5, Coat_Roughness=0.12), bend(4.6, -0.15)), -8, -14, 3.2, 8)
    top.rotation_euler.x = math.radians(2)
    return 128, [under, top]


def heart(s):
    p = []
    for i in range(160):
        t = 2 * math.pi * i / 160
        x = 16 * math.sin(t) ** 3
        y = 13.5 * math.cos(t) - 4.6 * math.cos(2 * t) - 1.7 * math.cos(3 * t) - 0.8 * math.cos(4 * t)
        p.append((x * s, (y + 1.5) * s))
    return p


def star(s):
    """Five points, a little blunted, as they are when metal is stamped."""
    p = [(-s * r * math.sin(a), s * r * math.cos(a)) for i in range(10) for a, r in ((math.pi * i / 5, 0.5 if i % 2 else 1.0),)]
    q = [np.array(p[i // 24]) * (1 - i % 24 / 24) + np.array(p[(i // 24 + 1) % 10]) * (i % 24 / 24) for i in range(240)]
    for _ in range(24):
        q = [(q[i - 1] + 2 * q[i] + q[(i + 1) % 240]) / 4 for i in range(240)]
    return [tuple(v) for v in q]


def pin(outline, enamel, rim):
    """Enamel poured into a stamped brass tray, and polished level with its rim."""
    metal = brass(0.2)
    objs = [cut("back", [outline], 1.5, metal, 0.4), tube("rim", [(x, y, 1.35) for x, y in outline], rim, metal, True)]
    v, f, rings = [(0, 0, 1.9)], [], 14
    n = len(outline)
    for k in range(1, rings + 1):
        t = k / rings
        v += [(x * t, y * t, 1.5 + 0.4 * (1 - t**4)) for x, y in outline]
    f = [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)]
    f += [(1 + (k - 1) * n + i, 1 + k * n + i, 1 + k * n + (i + 1) % n, 1 + (k - 1) * n + (i + 1) % n) for k in range(1, rings) for i in range(n)]
    m = engraved(enamel)
    objs.append(mesh("enamel", v, f, m))
    # what it is fastened with, which also keeps it from lying flat
    objs.append(turned("post", [(0, -6), (0.55, -5.4), (0.55, 0.4)], metal, 24))
    objs.append(turned("clutch", [(0, -5.4), (4.4, -5.4), (5, -4.8), (5, -3.4), (3.6, -2.6), (3.4, -1.2), (0, -1)], metal, 48))
    return objs


def engraved(colour):
    """Clear coloured enamel over metal that was engraved with fine rays, as on an old brooch."""
    m = stuff("enamel", colour, 0.34, 1.0, Coat_Weight=1.0, Coat_Roughness=0.1)
    nt = m.node_tree
    new = lambda kind, **k: (lambda n: [setattr(n, a, v) for a, v in k.items()] and n or n)(nt.nodes.new("ShaderNode" + kind))
    c, sep = new("TexCoord"), new("SeparateXYZ")
    nt.links.new(c.outputs["Object"], sep.inputs[0])
    angle, far, wave, add, ray, bump = new("Math", operation="ARCTAN2"), new("VectorMath", operation="LENGTH"), new("Math", operation="MULTIPLY"), new("Math", operation="MULTIPLY_ADD"), new("Math", operation="SINE"), new("Bump")
    for i in (0, 1):
        nt.links.new(sep.outputs[1 - i], angle.inputs[i])
    nt.links.new(c.outputs["Object"], far.inputs[0])
    ripple = new("Math", operation="SINE")
    wave.inputs[1].default_value = 0.9
    nt.links.new(far.outputs["Value"], wave.inputs[0])
    nt.links.new(wave.outputs[0], ripple.inputs[0])
    add.inputs[1].default_value = 64
    nt.links.new(angle.outputs[0], add.inputs[0])
    soft = new("Math", operation="MULTIPLY")
    soft.inputs[1].default_value = 0.5
    nt.links.new(ripple.outputs[0], soft.inputs[0])
    nt.links.new(soft.outputs[0], add.inputs[2])
    nt.links.new(add.outputs[0], ray.inputs[0])
    nt.links.new(ray.outputs[0], bump.inputs["Height"])
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.3
    nt.links.new(bump.outputs[0], nt.nodes["Principled BSDF"].inputs["Normal"])
    return m


def sticker():
    """Two enamel pins."""
    big = group(pin(heart(1.0), hexa("#9c1a1c"), 0.75), -3, -4, 5.6, 9)
    big.rotation_euler.x, big.rotation_euler.y = math.radians(7), math.radians(-5)
    small = group(pin(star(10.4), hexa("#2a5f9a"), 0.55), 15.5, 13.5, 4.4, -14)
    small.rotation_euler.x, small.rotation_euler.y = math.radians(3), math.radians(11)
    return 44, [big, small]


def watch():
    """A small film on its reel, and a ticket."""
    tin = worn(stuff("tin", (0.56, 0.555, 0.54), 0.36, 1.0, Anisotropic=0.75), 0.05, 0.07, 0.004)
    # turned on a lathe: the light runs across it in rays, not evenly
    t = tin.node_tree.nodes.new("ShaderNodeTangent")
    t.direction_type, t.axis = "RADIAL", "Z"
    tin.node_tree.links.new(t.outputs[0], tin.node_tree.nodes["Principled BSDF"].inputs["Tangent"])
    holes = []
    for k in range(3):
        a0 = math.radians(120 * k + 28)
        o = []
        for i in range(72):
            t = 2 * math.pi * i / 72
            c, s = math.cos(t), math.sin(t)
            u, w = math.copysign(abs(c) ** 0.55, c), math.copysign(abs(s) ** 0.55, s)
            r = 39 + 15.5 * w
            a = a0 + u * math.radians(41 + 5 * w)
            o.append((r * math.cos(a), r * math.sin(a)))
        holes.append(o[::-1])
    objs = []
    for z in (1, 15):
        objs.append(cut("flange", [ring(63), *holes, ring(4.2, 32)], 1.3, tin, 0.5, z))
        objs.append(tube("lip", [(x, y, z + 0.7) for x, y in ring(62.6)], 1.25, tin, True))
    objs.append(turned("hub", [(5, 17), (17, 17.2), (19, 16.4), (19, 2)], tin, 96))
    # the film, wound a little unevenly
    prof = [(18, 14.2)]
    r = 18.0
    while r < 50:
        z = 14.2 - rnd.uniform(0, 0.5)
        prof += [(r, z), (r + 0.55, z)]
        r += 0.62
    prof += [(50.4, 13.8), (50.4, 2)]
    m = stuff("film", (0.030, 0.017, 0.012), 0.26, Coat_Weight=0.4, Coat_Roughness=0.2)
    f = turned("film", prof, m, 160)
    f.data.shade_flat()
    objs.append(f)
    reel = group(objs, -10, 20, 0, 0)
    t = printed("ticket", 0.75)
    ticket = sheet("ticket", 96, 45, t, lambda u, v: 3.5 * max(0, u - 0.45) ** 2 * 4, thick=0.35)
    notch(ticket, 96, 45)
    put(ticket, 14, -53, 0.2, -13)
    return 156, [reel, ticket]


def notch(o, w, h):
    """The half round bites out of both ends of a ticket."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(o.data)
    gone = [v for v in bm.verts if min(math.hypot(v.co.x - w / 2, v.co.y), math.hypot(v.co.x + w / 2, v.co.y)) < 5]
    bmesh.ops.delete(bm, geom=gone, context="VERTS")
    bm.to_mesh(o.data)
    bm.free()


def chess():
    """A boxwood knight, lying down."""
    o = scan("chess_set", "piece_knight_white_01", 62)
    for m in o.data.materials:
        nt = m.node_tree
        b = nt.nodes["Principled BSDF"]
        src = b.inputs["Base Color"].links[0].from_socket
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1
        nt.links.new(src, mix.inputs[6])
        nt.links.new(mix.outputs[2], b.inputs["Base Color"])
        # the grain of the wood, along the piece
        c, p, g, k = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeMapping"), nt.nodes.new("ShaderNodeTexNoise"), nt.nodes.new("ShaderNodeValToRGB")
        p.inputs["Scale"].default_value = (0.09, 1.7, 1.7)
        g.inputs["Scale"].default_value = 1.0
        g.inputs["Detail"].default_value = 6
        g.inputs["Distortion"].default_value = 0.6
        k.color_ramp.elements[0].position, k.color_ramp.elements[1].position = 0.32, 0.66
        k.color_ramp.elements[0].color, k.color_ramp.elements[1].color = (*hexa("#cf9a55"), 1), (*hexa("#edc98c"), 1)
        nt.links.new(c.outputs["Object"], p.inputs[0])
        nt.links.new(p.outputs[0], g.inputs["Vector"])
        nt.links.new(g.outputs[0], k.inputs[0])
        nt.links.new(k.outputs[0], mix.inputs[7])
        for l in list(b.inputs["Roughness"].links):
            nt.links.remove(l)
        b.inputs["Roughness"].default_value = 0.34
    return 66, [put(o, 0, 0, 0, 58)]


def draw():
    """A tin of watercolours, used, with its brush."""
    white = worn(stuff("enamelled", (0.86, 0.86, 0.84), 0.16, Coat_Weight=0.6), 0.1, 0.05, 0.05)
    black = worn(stuff("japanned", (0.012, 0.012, 0.014), 0.25), 0.2, 0.08, 0.02)
    W, D = 112, 62
    objs = [cut("tray", [rounded(W, D, 5)], 1.2, white, 0.3, 0.4)]
    objs.append(cut("wall", [rounded(W, D, 5), rounded(W - 2.6, D - 2.6, 4)[::-1]], 11, black, 0.5))
    objs.append(cut("roll", [rounded(W - 1.6, D - 1.6, 4.4), rounded(W - 4, D - 4, 3.4)[::-1]], 11.4, white, 0.5))
    pans = ["#f0c419", "#dd7a1c", "#b3241f", "#8c2a55", "#2a3f92", "#2f86b5", "#4c7a35", "#7a4526"]
    pot = stuff("pot", (0.88, 0.88, 0.87), 0.35)
    for i, c in enumerate(pans):
        x, y = -39 + 26 * (i % 4), 14.2 - 28.4 * (i // 4)
        objs.append(cut("pot", [rounded(24.4, 26.4, 2), rounded(21.6, 23.6, 1.6)[::-1]], 9, pot, 0.4, 1))
        put(objs[-1], x, y, 5.5)
        # each has been worked by the brush into a hollow of its own
        dx, dy, deep = rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), rnd.uniform(2, 5)
        hollow = lambda u, v, dx=dx, dy=dy, deep=deep: 7.6 - deep * math.exp(-(((u - 0.5 - dx) / 0.33) ** 2) - ((v - 0.5 - dy) / 0.33) ** 2) + 0.25 * math.sin(9 * u + 5 * v)
        m = worn(stuff("paint", hexa(c), 0.35, Coat_Weight=0.5, Coat_Roughness=0.15), 0.35, 0.2, 0.25)
        objs.append(put(sheet("paint", 21.8, 23.8, m, hollow, 30), x, y, 0))
    # the lid, folded back: its three wells are where the mixing is done
    lid = [cut("lid", [rounded(W, D, 5), rounded(W - 2.6, D - 2.6, 4)[::-1]], 7, black, 0.5)]
    well = lambda u, v: 3.4 - 2.6 * max(0, 1 - ((abs((u * 3) % 1 - 0.5) / 0.44) ** 4 + (abs(v - 0.5) / 0.42) ** 4)) ** 0.5
    lid.append(sheet("washes", W - 2.4, D - 2.4, printed("washes", 0.14, Coat_Weight=0.6), well, 120))
    objs.append(group(lid, 0, D + 3, 2.5))
    for x in (-34, 34):
        objs.append(put(turned("hinge", [(0, -9), (2, -9), (2, 9), (0, 9)], black, 24), x, D / 2 + 1.4, 7))
        objs[-1].rotation_euler = (0, math.radians(90), 0)
    tin = group(objs, -4, -14, 0, 7)
    return 146, [tin, *brush(58, -66, 132, 121)]


def brush(x, y, length, turn):
    """Sable, a nickel ferrule and a lacquered handle; its point is still blue. The end of the handle is at x, y."""
    hair = stuff("hair", (0.09, 0.032, 0.012), 0.45)
    nt = hair.node_tree
    c, sep, r = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    div = nt.nodes.new("ShaderNodeMath")
    div.operation = "DIVIDE"
    div.inputs[1].default_value = 20
    nt.links.new(c.outputs["Object"], sep.inputs[0])
    nt.links.new(sep.outputs[2], div.inputs[0])
    nt.links.new(div.outputs[0], r.inputs[0])
    r.color_ramp.elements[0].color = (0.13, 0.05, 0.018, 1)
    r.color_ramp.elements[0].position = 0.45
    r.color_ramp.elements[1].color = (0.02, 0.05, 0.25, 1)
    r.color_ramp.elements[1].position = 0.72
    nt.links.new(r.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"])
    nickel = worn(stuff("nickel", (0.70, 0.67, 0.62), 0.2, 1.0), 0.4, 0.06, 0.02)
    lacquer = worn(stuff("lacquer", hexa("#8f2f1d"), 0.18, Coat_Weight=0.8), 0.2, 0.05, 0.02)
    tip = [(3.0, -1), (3.5, 3), (3.3, 8), (2.2, 14), (0.9, 18.5), (0.05, 20.5)]
    fer = [(3.0, -22), (3.1, -21.6), (3.5, -8), (3.75, -7.6), (3.75, -7), (3.5, -6.6), (3.5, -5.2), (3.75, -4.8), (3.75, -4.2), (3.5, -3.8), (3.3, 0), (0, 0)]
    han = [(2.9, -21), (3.4, -30), (4.2, -42), (4.0, -58), (2.9, -80), (2.0, -length + 6), (1.9, -length + 1), (0, -length)]
    up = Vector((math.cos(math.radians(turn)), math.sin(math.radians(turn)), 0.0)).normalized()
    out = []
    for n, p, m in (("hair", tip, hair), ("ferrule", fer, nickel), ("handle", han, lacquer)):
        o = turned(n, smooth(p) if n != "ferrule" else p, m, 48)
        o.rotation_mode = "QUATERNION"
        o.rotation_quaternion = up.to_track_quat("Z", "Y")
        out.append(o)
    end = Vector((x, y, 15.6))  # across the open tin
    for o in out:
        o.location = end + up * length
    return out


def smooth(p, n=60):
    """The same profile with its corners taken off."""
    p = np.array(p, float)
    t = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    s = np.linspace(0, t[-1], n)
    q = np.c_[np.interp(s, t, p[:, 0]), np.interp(s, t, p[:, 1])]
    for _ in range(3):
        q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
    return [tuple(v) for v in q]


def map_():
    """A map that has been folded a hundred times, and one pin."""
    def folds(u, v):
        a = abs(((u * 4) % 2) - 1)  # up and down along four strips, and once across
        return 9.5 * a + 5 * abs(2 * v - 1) + 0.7 * math.sin(7 * v + 3 * u) + 0.5 * math.sin(11 * u - 4 * v)
    o = put(sheet("map", 128, 118, printed("map", 0.72), folds, 160, 0.2), 0, 0, 0.6, 9)
    metal = brass(0.18)
    p = turned("pin", smooth([(0.5, 0), (0.55, 13), (0.8, 13.2), (2.2, 13.4), (4.6, 15), (5.6, 18.6), (4.8, 22), (2.6, 23.9), (0, 24.3)], 90), metal, 64)
    p.scale = (1.55,) * 3
    put(p, 19, 8, 3.5, 0)
    p.rotation_euler = (math.radians(-9), math.radians(12), 0)
    return 140, [o, p]


def page():
    """A letter being written, and the pen."""
    bend = lambda u, v: 2.2 * (2 * v - 1) ** 2 + 5 * max(0, u + v - 1.45) ** 2 * 6 + 0.5 * math.sin(4 * u + 6 * v)
    under = put(sheet("under", 128, 172, stuff("blank", hexa("#f3ead6"), 0.8), lambda u, v: 0.6 * (2 * v - 1) ** 2), 5, -2, 0, -4)
    paper = put(sheet("page", 128, 172, printed("page", 0.8), bend), -3, 0, 1.2, 5)
    return 190, [under, paper, *pen(44, -58, 133, 5.5)]


def pen(x, y, turn, z):
    """A fountain pen: black resin, gold trim, its cap on the other end."""
    resin = worn(stuff("resin", (0.010, 0.012, 0.022), 0.10, Coat_Weight=1.0, Coat_Roughness=0.04), 0.1, 0.03, 0.02)
    gold = worn(stuff("gold", (0.90, 0.62, 0.26), 0.16, 1.0), 0.4, 0.05, 0.01)
    out = [
        turned("section", smooth([(4.4, 0), (4.1, 3), (4.0, 8), (4.5, 14), (5.0, 18)]), resin, 64),
        turned("band", [(5.0, 18), (5.35, 18.2), (5.35, 19.6), (5.1, 19.8)], gold, 64),
        turned("barrel", smooth([(5.3, 19.8), (6.1, 34), (6.2, 50), (5.6, 72), (5.3, 80)]), resin, 64),
        turned("ring", [(6.0, 78), (6.9, 78.2), (7.0, 79), (7.0, 83), (6.9, 83.8), (6.0, 84)], gold, 64),
        turned("cap", smooth([(6.7, 84), (6.9, 96), (6.8, 118), (6.2, 132), (4.8, 138), (2.4, 141), (0, 141.6)]), resin, 64),
        turned("collar", [(6.5, 129.6), (6.9, 129.8), (6.8, 131.4), (6.2, 131.6)], gold, 64),
    ]
    # the nib: a strip of gold bent round the feed, narrowing to a point, with a slit
    v, f, n, k = [], [], 40, 16
    for i in range(n + 1):
        s = i / n
        half = 1.0 if s < 0.25 else max(0.03, (1 - ((s - 0.25) / 0.75)) ** 0.8)
        for j in range(k + 1):
            a = math.radians(86) * half * (2 * j / k - 1)
            r = 4.0 - 1.4 * s
            v.append((r * math.sin(a), r * math.cos(a) - 1.0 * s, 1 - 25 * s))
    f = [(i * (k + 1) + j, i * (k + 1) + j + 1, (i + 1) * (k + 1) + j + 1, (i + 1) * (k + 1) + j) for i in range(n) for j in range(k)]
    nib = mesh("nib", v, f, gold)
    t = nib.modifiers.new("thick", "SOLIDIFY")
    t.thickness = 0.4
    out.append(nib)
    dark = stuff("feed", (0.01, 0.01, 0.01), 0.4)
    out.append(turned("feed", smooth([(3.3, 1), (3.0, -8), (1.6, -17), (0.2, -21)]), dark, 32))
    out.append(tube("slit", [(0, 4.0 - 1.4 * s - 1.0 * s + 0.12, 1 - 25 * s) for s in np.linspace(0.42, 0.97, 12)], 0.14, dark))
    out.append(tube("clip", [(0, y, z) for z, y in ((130.5, 6.9), (129, 8.8), (122, 9.0), (108, 8.2), (100, 7.5), (97, 7.9))], 0.95, gold))
    # in its own place the pen points down the z axis; lay it on the paper with the nib's face up
    a = math.radians(turn)
    along = Vector((math.cos(a), math.sin(a), 0.012)).normalized()
    side = along.cross(Vector((0, 0, 1))).normalized()
    up = side.cross(along)
    e = group(out)
    e.matrix_world = Matrix.Translation((x, y, z + 1.6)) @ Matrix((side, up, along)).transposed().to_4x4()
    return [e]


def window():
    """A small computer with one window open."""
    metal = worn(stuff("aluminium", (0.62, 0.63, 0.65), 0.34, 1.0), 0.5, 0.05, 0.004)
    dark = stuff("keys", (0.022, 0.022, 0.025), 0.5)
    glass = stuff("bezel", (0.006, 0.006, 0.007), 0.12)
    W, D = 300, 208
    objs = [cut("base", [rounded(W, D, 12)], 11, metal, 1.6)]
    objs.append(cut("well", [rounded(262, 98, 4, y=32)], 0.5, stuff("well", (0.30, 0.31, 0.32), 0.4, 1.0), 0.1, 10.8))
    y = 72.0
    for row, n in ((0, 14), (1, 14), (2, 13), (3, 12), (4, 11)):
        wide = 256 / n
        for i in range(n):
            if row == 4 and 3 <= i <= 7:
                if i == 3:
                    objs.append(cut("space", [rounded(wide * 5 - 3, 15.6, 2, x=-128 + wide * 5.5, y=y)], 1.6, dark, 0.4, 11.2))
                continue
            objs.append(cut("key", [rounded(wide - 3, 15.6, 2, 4, x=-128 + wide * (i + 0.5), y=y)], 1.6, dark, 0.4, 11.2))
        y -= 18.8
    objs.append(cut("pad", [rounded(106, 62, 5, y=-59)], 0.35, stuff("pad", (0.50, 0.51, 0.53), 0.28, 1.0), 0.15, 10.95))
    lid = [cut("lid", [rounded(W, 200, 12, y=100)], 6, metal, 1.4), cut("bezel", [rounded(W - 5, 195, 10, y=100)], 0.6, glass, 0.2, 5.8)]
    s = sheet("screen", 280, 177.3, printed("screen", 0.2), n=2, thick=0.05)
    b = s.data.materials[0].node_tree
    p = b.nodes["Principled BSDF"]
    b.links.new(p.inputs["Base Color"].links[0].from_socket, p.inputs["Emission Color"])
    p.inputs["Emission Strength"].default_value = 0.75
    for l in list(p.inputs["Base Color"].links):
        b.links.remove(l)
    p.inputs["Base Color"].default_value = (0.01, 0.01, 0.01, 1)
    s.location = (0, 101, 6.6)
    lid.append(s)
    e = group(lid, 0, D / 2 - 4, 9)
    e.rotation_euler = (math.radians(58), 0, 0)
    objs.append(e)
    return 340, [group(objs, 0, 0, 0, -11)]


def sound():
    """A microphone, of the sort that is held in the hand."""
    body = worn(stuff("body", (0.022, 0.022, 0.024), 0.48), 0.6, 0.1, 0.03)
    wire = worn(stuff("wire", (0.60, 0.59, 0.57), 0.28, 1.0), 0.6, 0.08, 0.01)
    foam = stuff("foam", (0.012, 0.012, 0.012), 0.9)
    gold = brass(0.2)
    out = []
    # the ball is pressed from woven wire
    N, R = 13, 25.0
    index, v, f = {}, [], []
    for ax in range(3):
        for sgn in (-1, 1):
            g = {}
            for i in range(N + 1):
                for j in range(N + 1):
                    a, b = math.tan(math.pi / 4 * (2 * i / N - 1)), math.tan(math.pi / 4 * (2 * j / N - 1))
                    p = [0, 0, 0]
                    p[ax], p[(ax + 1) % 3], p[(ax + 2) % 3] = sgn, a, b
                    q = tuple((Vector(p).normalized() * R)[:])
                    key = tuple(round(c, 3) for c in q)
                    if key not in index:
                        index[key] = len(v)
                        v.append(q)
                    g[i, j] = index[key]
            f += [(g[i, j], g[i + 1, j], g[i + 1, j + 1], g[i, j + 1]) for i in range(N) for j in range(N)]
    ball = mesh("ball", v, f, wire)
    ball.data.transform(Matrix.Rotation(0.7, 4, "X") @ Matrix.Rotation(0.5, 4, "Y"))
    w = ball.modifiers.new("wire", "WIREFRAME")
    w.thickness = 1.15
    w.use_even_offset = False
    out.append(ball)
    out.append(turned("inside", [(0.01, R - 1.6)] + [((R - 1.6) * math.sin(math.radians(a)), (R - 1.6) * math.cos(math.radians(a))) for a in range(6, 181, 6)], foam, 64))
    out.append(turned("belt", [(R - 0.5, 3.4), (R + 1.0, 3.2), (R + 1.4, 2.4), (R + 1.4, -2.4), (R + 1.0, -3.2), (R - 0.5, -3.4)], wire, 96))
    out.append(turned("neck", [(17, -16), (20.4, -17), (21, -18), (21, -23.6), (20.4, -24.4), (18, -25)], gold, 96))
    out.append(turned("body", smooth([(18, -24), (20, -25.4), (20, -31), (18.6, -46), (14.6, -104), (12.8, -138), (12.6, -152), (11.4, -154), (0, -154)], 140), body, 96))
    out.append(turned("tail", [(12.9, -143), (13.3, -143.4), (13.3, -146.2), (12.9, -146.6)], gold, 96))
    sw = block("switch", 7, 1.6, 17, stuff("plate", (0.03, 0.03, 0.03), 0.3), 0.6)
    sw.location = (0, 17.3, -68)
    knob = block("slide", 4.6, 2.6, 5.6, wire, 0.7)
    knob.location = (0, 18.3, -60)
    out += [sw, knob]
    a = math.radians(127)
    along = Vector((math.cos(a), math.sin(a), 0.085)).normalized()  # it lies on its belt and its tail
    side = along.cross(Vector((0, 0, 1))).normalized()
    e = group(out)
    e.matrix_world = Matrix.Translation((-40, 54, 26.4)) @ Matrix((side, side.cross(along), along)).transposed().to_4x4()
    return 150, [e]


def box():
    """A wooden box with its lid pushed aside, and something kept in it."""
    wood, top = timber("wood", "oak_veneer_01", 260, 0, 0.95), timber("lid", "oak_veneer_01", 300, 0, 1.08)
    W, D, H, T = 152, 108, 66, 7.5
    objs = [block("floor", W - 4, D - 4, 5, wood, 0.4)]
    # finger joints at the corners: where one side has a finger the other has a gap
    n = 5
    fh = H / n

    def side(name, w, first, m):
        p = []
        x = w / 2
        for s in (1, -1):
            for k in range(n) if s > 0 else range(n - 1, -1, -1):
                inn = T if (k % 2 == 0) != first else 0
                a, b = (k * fh, (k + 1) * fh) if s > 0 else ((k + 1) * fh, k * fh)
                p += [(s * (x - inn), a), (s * (x - inn), b)]
        o = cut(name, [p], T, m, 0.35)
        o.rotation_euler = (math.radians(90), 0, 0)
        return o

    for sy in (-1, 1):
        o = side("front", W, True, wood)
        o.location = (0, sy * (D / 2 - T / 2), 0)
        objs.append(o)
    for sx in (-1, 1):
        o = side("end", D, False, wood)
        o.rotation_euler = (math.radians(90), 0, math.radians(90))
        o.location = (sx * (W / 2 - T / 2), 0, 0)
        objs.append(o)
    lid = [block("lid", W + 5, D + 5, 8, top, 1.4)]
    lid.append(put(turned("pull", smooth([(4.5, 0), (3.6, 2.5), (3.8, 4.5), (7, 7), (8, 10), (6.6, 12.8), (3, 14), (0, 14.2)]), brass(0.22), 64), 0, 0, 8))
    objs.append(group(lid, -13, 46, H + 0.4, 13))
    # letters and a print, standing in it
    for i, (c, x, t, h) in enumerate((("#f3ead6", -22, 4, 62), ("#e8a9b4", 6, -3, 58), ("#f3ead6", 20, 2, 64), ("#a9c9dc", 34, -5, 57))):
        o = block("letter", 84, 1.1, h, stuff("letter", hexa(c), 0.8), 0.2)
        o.location = (x * 0.6 - 4, -34 + i * 7, 5)
        o.rotation_euler = (math.radians(-7 - 2 * i), 0, math.radians(t))
        objs.append(o)
    return 190, [group(objs, 0, 0, 0, -16)]


def key():
    """A brass key on a loop of red string."""
    metal = worn(stuff("brass", (0.72, 0.48, 0.21), 0.2, 1.0), 0.18, 0.08, 0.01)
    oval = lambda a, b, x=0, n=80: [(x + a * math.cos(2 * math.pi * i / n), b * math.sin(2 * math.pi * i / n)) for i in range(n)]
    objs = [cut("bow", [oval(14, 17, -13), oval(8, 10.6, -13)[::-1]], 5.2, metal, 1.9)]
    shaft = turned("shaft", [(3.3, -1), (4.6, 0), (5.2, 1.4), (4.6, 2.8), (3.5, 3.4), (3.5, 5), (4.5, 5.6), (4.5, 7), (3.3, 7.8), (2.9, 9), (2.8, 58), (3.6, 58.8), (3.6, 60.6), (2.6, 61.4), (2.2, 65), (1.3, 66.6), (0, 67)], metal, 64)
    shaft.location.z = 2.6
    shaft.rotation_euler = (0, math.radians(90), 0)
    objs.append(shaft)
    bit = [(40, 1), (55, 1), (55, -15), (51.4, -15), (51.4, -10), (48.6, -10), (48.6, -15), (45, -15), (45, -7.4), (42.6, -7.4), (42.6, -15), (40, -15)]
    objs.append(cut("bit", [bit[::-1]], 3.2, metal, 0.45, 1))
    k = group(objs, 0, 0, 0.6, -45)
    return 84, [k, *string()]


def string():
    """Two threads twisted round each other, through the bow of the key and tied."""
    a = math.radians(-45)
    there = lambda x, y, z: (x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a), z)
    # over the rim of the bow, down through it, and out again underneath; it lies in the corner the key leaves free
    tied = there(-4, -31, 2.6)
    way = [tied, there(-9, -25, 5), there(-12.5, -17, 7.8), there(-13, -9.5, 5), there(-12, -4, 2.2), there(-8, -8, 1), there(-4, -18, 0.9), there(6, -27, 1), there(19, -36, 1), there(32, -37, 1), there(34, -27, 1), there(20, -23, 1), there(6, -29, 1.3), tied]
    ends = [[tied, there(-1, -37, 2.4), there(4, -41, 1), there(4, -47, 1)], [tied, there(3, -35, 3), there(11, -40, 1), there(17, -46, 1)]]
    m = stuff("string", hexa("#a8321f"), 0.85, Sheen_Weight=0.4)
    out = []
    for line in [way, *ends]:
        p = curve([Vector(q) for q in line], 40)
        for ply in (0, math.pi):
            q, s = [], 0.0
            for i, c in enumerate(p):
                t = (p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)]).normalized()
                n1 = t.cross(Vector((0, 0, 1))).normalized()
                n2 = n1.cross(t)
                if i:
                    s += (c - p[i - 1]).length
                w = s * 2 * math.pi / 4.6 + ply
                q.append(c + (n1 * math.cos(w) + n2 * math.sin(w)) * 0.62)
            out.append(tube("thread", q, 0.72, m))
    knot = [Vector(((math.sin(t) + 2 * math.sin(2 * t)) * 0.95 + tied[0], (math.cos(t) - 2 * math.cos(2 * t)) * 0.95 + tied[1], 2.8 - math.sin(3 * t) * 1.3)) for t in np.linspace(0, 2 * math.pi, 90, endpoint=False)]
    out.append(tube("knot", knot, 1.15, m, True))
    return out


def curve(p, steps):
    """A smooth line through the points."""
    out = []
    for i in range(len(p) - 1):
        a, b, c, d = p[max(i - 1, 0)], p[i], p[i + 1], p[min(i + 2, len(p) - 1)]
        for k in range(steps):
            t = k / steps
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return [*out, p[-1]]


def decorate():
    """A fan of cards to choose from, on a brass screw: five paints, a piece of cloth and a piece of oak."""
    W, H, foot = 40, 112, 11
    card = worn(stuff("card", (0.86, 0.84, 0.79), 0.75), 0.3, 0.06, 0.02)
    cloth = stuff("cloth", hexa("#a5563a"), 0.95, Sheen_Weight=0.5)
    nt = cloth.node_tree
    c, b = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeBump")
    weave = []
    for way in ("X", "Y"):
        w = nt.nodes.new("ShaderNodeTexWave")
        w.bands_direction = way
        w.inputs["Scale"].default_value = 0.34
        w.inputs["Distortion"].default_value = 0.6
        nt.links.new(c.outputs["Object"], w.inputs["Vector"])
        weave.append(w)
    mix = nt.nodes.new("ShaderNodeMath")
    nt.links.new(weave[0].outputs["Fac"], mix.inputs[0])
    nt.links.new(weave[1].outputs["Fac"], mix.inputs[1])
    nt.links.new(mix.outputs[0], b.inputs["Height"])
    b.inputs["Distance"].default_value = 0.5
    nt.links.new(b.outputs[0], nt.nodes["Principled BSDF"].inputs["Normal"])
    faces = [timber("oak", "oak_veneer_01", 260, 0, 0.8), "#8ea2b2", "#a7b197", "#e2d9c4", "#d3ad66", "#c48e72", cloth]
    objs = []
    for i, face in enumerate(faces):
        m = worn(stuff("paint", hexa(face), 0.5), 0.3, 0.08, 0.02) if isinstance(face, str) else face
        z = 0.95 * i
        up = lambda outline, y: [(x, v + y) for x, v in outline]
        parts = [cut("card", [up(rounded(W, H, 3), H / 2 - foot), ring(2.6)[::-1]], 0.6, card, 0.12)]
        parts.append(cut("face", [up(rounded(W - 0.8, H - 27, 2), H / 2 + 2.2)], 0.5 if m is cloth else 0.22, m, 0.08, 0.6))
        objs.append(group(parts, 0, 0, z, 51 - 17 * i))
    top = 0.95 * len(faces)
    objs.append(turned("screw", [(5.6, top - 0.3), (5.6, top + 1), (5.2, top + 1.7), (4, top + 2.1), (0, top + 2.3)], brass(0.22), 80))
    return 158, [group(objs, 0, -44, 0, -4)]


def records():
    """A record, half out of its sleeve."""
    vinyl = stuff("vinyl", (0.012, 0.012, 0.013), 0.24, Anisotropic=0.85, Coat_Weight=0.15, Coat_Roughness=0.3)
    nt = vinyl.node_tree
    t = nt.nodes.new("ShaderNodeTangent")
    t.axis = "Z"
    nt.links.new(t.outputs[0], nt.nodes["Principled BSDF"].inputs["Tangent"])
    # between two songs the groove runs wide, and shows as a ring
    grooves = [(2, 1.5), (16.5, 1.5), (17.2, 1.5)]
    for a, b in ((17.5, 24), (24.6, 31), (31.6, 38.5), (39.1, 45.6)):
        grooves += [(a, 1.44), (a + 0.15, 1.5), (a + 0.3, 1.5), (b - 0.3, 1.5), (b - 0.15, 1.5), (b, 1.44)]
    disc = turned("record", [(1.1, 0), (1.1, 1.5), *grooves, (45.9, 1.5), (46.6, 1.5), (47.2, 1.3), (47.4, 1.0), (47.4, 0.5), (46.6, 0)], vinyl, 256)
    paper = worn(stuff("label", hexa("#c05a3a"), 0.6), 0.3, 0.08, 0.02)
    label = cut("label", [ring(15.6), ring(1.1)[::-1]], 0.2, paper, 0.05, 1.5)
    band = cut("band", [ring(12.6), ring(11.9)[::-1]], 0.05, stuff("ink", hexa("#f0e2c6"), 0.6), 0.01, 1.71)
    disc = group([disc, label, band], 27, 0, 1.0)
    card = worn(stuff("card", (0.80, 0.76, 0.68), 0.8), 0.3, 0.06, 0.02)
    # the sleeve is a little fuller where the record is still in it, and its corners have been handled
    puff = lambda u, v: 2.9 + 0.7 * math.sin(math.pi * u) ** 0.5 * math.sin(math.pi * v) ** 0.5 - 1.1 * max(0, abs(u - 0.5) + abs(v - 0.5) - 0.88) / 0.12
    front = sheet("front", 98, 98, printed("sleeve", 0.42, Coat_Weight=0.12, Coat_Roughness=0.35), puff, 80, 0.4)
    back = cut("back", [rounded(98, 98, 0.8)], 0.5, card, 0.1)
    left = block("spine", 0.5, 98, 2.9, card, 0.12, -48.8)
    return 148, [group([group([front, back, left], -24), disc], 2, -2, 0, 14)]


# ---- the light, the camera, and one picture after another -------------------------------------------------------

THINGS = {"note": note, "photo": photo, "sticker": sticker, "watch": watch, "chess": chess, "draw": draw, "map": map_, "page": page, "window": window, "sound": sound, "box": box, "key": key, "decorate": decorate, "records": records}


def corners():
    """Every point of what is there, as the camera sees it."""
    cam = scene.camera.matrix_world.inverted()
    dg = bpy.context.evaluated_depsgraph_get()
    p = []
    for o in scene.objects:
        if o.type in ("MESH", "CURVE") and not o.is_shadow_catcher and not o.hide_render:
            e = o.evaluated_get(dg)
            me = e.to_mesh()
            c = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get("co", c)
            m = np.array(cam @ e.matrix_world)
            c = c.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
            p.append(c)
            e.to_mesh_clear()
    c = np.concatenate(p)
    return np.c_[c[:, 0] / -c[:, 2], c[:, 1] / -c[:, 2]]


def frame(fill, px):
    """Fill the square alike whatever lies there, with a little more room where the shadow falls."""
    cam = bpy.data.cameras.new("eye")
    o = bpy.data.objects.new("eye", cam)
    scene.collection.objects.link(o)
    o.location = Vector((0, -math.sin(TILT), math.cos(TILT))) * 760
    aim(o, (0, 0, 0))
    scene.camera = o
    bpy.context.view_layer.update()
    c = corners()
    lo, hi = c.min(0), c.max(0)
    half = (hi - lo).max() / 2 / fill
    cam.angle = 2 * math.atan(half)
    mid = (lo + hi) / 2 + np.array([0.035, -0.035]) * half
    cam.shift_x, cam.shift_y = (mid / (2 * half)).tolist()
    cam.clip_end = 5000
    scene.render.resolution_x = scene.render.resolution_y = px


def clear():
    for o in list(scene.objects):
        bpy.data.objects.remove(o)


def lie(name, px, samples):
    clear()
    size, things = THINGS[name]()
    e = group(things)
    e.scale = (100 / size,) * 3
    catcher()
    above = light(0.86, 0.0)
    # a window over the drawer, a little to the left
    above.data.energy = 5.2e6
    above.data.size, above.data.size_y = 420, 320
    above.location = (-300, 330, 640)
    aim(above, (0, 0, 0))
    frame(0.88, px)
    scene.cycles.samples = samples
    shoot(os.path.join(WORK, "shots", name + ".png"))


def knob(px, samples):
    """Seen from the front: a turned knob on a small rose. On the screen it is the size of a lentil, so what it reflects is
    kept simple: a pale room above, a dark one below, and one window with bars, up and to the left."""
    clear()
    turned("rose", smooth([(31, 0), (31, 1.2), (29.6, 2.6), (26, 3), (25, 4.2), (21, 5), (12, 5.4)], 90), brass(0.3), 160)
    face = [(21.5 * math.cos(a), 31 + 19 * math.sin(a)) for a in np.linspace(-0.5, math.pi / 2, 48)]
    turned("knob", [(9, 5), (8, 14), (9, 18), (14, 20.6), *face], worn(stuff("polished", (0.90, 0.60, 0.27), 0.16, 1.0), 0.12, 0.04, 0.01), 160)
    catcher()
    light(1.0, 0.3)
    nt = scene.world.node_tree
    c, sep, r = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(c.outputs["Generated"], sep.inputs[0])
    half = nt.nodes.new("ShaderNodeMapRange")
    half.inputs["From Min"].default_value = -1
    nt.links.new(sep.outputs[1], half.inputs["Value"])
    nt.links.new(half.outputs[0], r.inputs[0])
    e = r.color_ramp.elements
    e[0].position, e[0].color = 0.0, (0.42, 0.38, 0.33, 1)
    e[1].position, e[1].color = 1.0, (0.95, 0.95, 0.95, 1)
    for at_, v in ((0.2, 0.17), (0.42, 0.13), (0.62, 0.34), (0.82, 0.72)):
        e.new(at_).color = (v, v, v, 1)
    nt.links.new(r.outputs[0], nt.nodes["Background"].inputs[0])
    glow = stuff("panes", (0, 0, 0), 1)
    b = glow.node_tree.nodes["Principled BSDF"]
    b.inputs["Emission Color"].default_value = (1, 0.98, 0.95, 1)
    b.inputs["Emission Strength"].default_value = 18
    for i in range(2):
        for j in range(3):
            w = mesh("pane", [(-86, -62, 0), (86, -62, 0), (86, 62, 0), (-86, 62, 0)], [(0, 1, 2, 3)], glow, False)
            w.location = (-560 + 205 * i, 250 + 152 * j, 420)
            w.rotation_euler = (math.radians(180), 0, 0)
    look(-40, -44, 40, 36, px / 80, samples)
    shoot(os.path.join(WORK, "shots", "knob.png"))


names = NAMES + ["knob"] if len(ARGS) < 2 or ARGS[1] == "all" else ARGS[1].split(",")
size = int(ARGS[2]) if len(ARGS) > 2 else 576
count = int(ARGS[3]) if len(ARGS) > 3 else 320
for name in names:
    try:
        knob(size, count) if name == "knob" else lie(name, size, count)
    except Exception:
        import traceback

        traceback.print_exc()
        print("FAILED", name, flush=True)
