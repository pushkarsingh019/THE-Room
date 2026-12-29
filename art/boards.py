# What the film, the map, the drawing board and the page hang in, photographed for the wall (see studio.py).
#   bash art/blender.sh art/boards.py -- <folder> <pixels to a room unit> <samples> [screen batten board clipboard clip label]
#   python3 art/boards.py <folder> src/client/wall/pictures/boards
# (4 pixels to a unit and 160 samples: wall/boards.css cuts the pictures for that size.) It needs three things from Poly
# Haven in assets3d/ of the cache: oak_veneer_05, american_walnut_veneer and rough_linen.
# Each frame is a small one: the browser keeps its corners as they are and stretches what is between them (border-image), so
# grain runs along every rail and nothing that must stay round lies outside a corner. The middle is clear; the shade that a
# rail throws on what is set in it is laid on by the browser (wall/boards.css), or the seams between the pieces would show.
import os
import sys


def paper(dst):
    """The tooth of good paper, as a small tile that goes on for ever, and how a sheet hangs that has been rolled up for
    years. Both are only shade: what is printed or written under them stays as it is."""
    import numpy as np
    from PIL import Image

    rng = np.random.default_rng(4)
    n = 256
    fy, fx = np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n, indexing="ij")
    f = np.hypot(fx, fy)
    noise = lambda low, high: np.fft.ifft2(np.fft.fft2(rng.normal(size=(n, n))) * (f > low) * np.exp(-((f / high) ** 2))).real  # noqa: E731
    tooth = noise(14, 60)
    # fibres: short hairs that lie every way
    hairs = np.zeros((n, n))
    for _ in range(260):
        x, y, a, bend = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(0, np.pi), rng.normal(0, 0.05)
        for _ in range(int(rng.uniform(8, 26))):
            hairs[int(y) % n, int(x) % n] += 1
            x, y, a = x + np.cos(a), y + np.sin(a), a + bend
    lit = tooth / tooth.std() + 0.6 * (hairs - hairs.mean())
    alpha = np.clip(np.round((lit - 0.2) * 1.5), 0, 5) * 2.4  # few steps: they pack well
    tile = np.zeros((n, n, 4), np.uint8)
    tile[..., :3], tile[..., 3] = (70, 52, 34), alpha
    # (the page is a site of its own to the browser, so it has the same tile among its own files)
    page = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../src/activities/page/static/grain.webp")
    for to in (os.path.join(dst, "tooth.webp"), page):
        Image.fromarray(tile, "RGBA").save(to, lossless=True, quality=100, method=6)

    w, h = 192, 152
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w])[:, None, None]
    # it bows between the two battens, and there are a few slack folds that run out from where it is held
    z = 0.10 * np.cos(2 * np.pi * (y * 1.55 + 0.12 * np.sin(2.6 * x + 0.4))) + 0.035 * np.cos(2 * np.pi * (y * 3.7 + 0.3 * x))
    for cx, tilt, wide, deep in ((0.13, 0.35, 0.05, 0.03), (0.41, -0.12, 0.07, 0.02), (0.72, 0.1, 0.06, 0.024), (0.93, -0.4, 0.05, 0.03)):
        z += deep * np.exp(-(((x - cx - tilt * y * 0.3) / (wide * (1 + 1.6 * y))) ** 2)) * np.exp(-y * 2.2)
    z += 0.05 * np.exp(-(1 - y) * 9)
    dy, dx = np.gradient(z)
    shade = 1 + dy * h * 0.055 - dx * w * 0.02  # the light comes from above
    shade -= shade.max()
    veil = np.zeros((h, w, 4), np.uint8)
    veil[..., :3], veil[..., 3] = (58, 44, 30), np.clip(-shade * 118, 0, 50)
    Image.fromarray(veil, "RGBA").save(os.path.join(dst, "hang.webp"), quality=70, alpha_quality=90, method=6)


def linen(dst):
    """Book cloth, for a board that something new is set in. The scan goes on for ever; only its weave is kept."""
    import numpy as np
    from PIL import Image

    im = Image.open(os.path.join(os.path.expanduser(os.environ.get("ROOM_ART", "~/.cache/room-art")), "assets3d/rough_linen/Diffuse.jpg")).convert("L").resize((448, 448), Image.LANCZOS)
    px = np.asarray(im).astype(np.float32)
    px = 1 + (px / px.mean() - 1) * 3.2
    cloth = np.clip(px[..., None] * np.array([139, 138, 120]), 0, 255).astype(np.uint8)
    Image.fromarray(cloth, "RGB").save(os.path.join(dst, "linen.webp"), quality=80, method=6)


def pack(src, dst):
    """The photographs as the browser gets them. A shadow has no end, but a picture has: what is left of it at the rim goes."""
    import numpy as np
    from PIL import Image

    os.makedirs(dst, exist_ok=True)
    for f in sorted(os.listdir(src)):
        if not f.endswith(".png"):
            continue
        px = np.asarray(Image.open(os.path.join(src, f)).convert("RGBA")).astype(np.float32) / 255
        a = px[..., 3]
        shade = np.clip((a - 0.05) / 0.85, 0, 1) * 0.9
        if f in ("clip.png", "label.png"):
            # these two lie on paper or wood with nothing round them: their shadow has to be gone where the picture ends
            h, w = a.shape
            y, x = np.mgrid[0:h, 0:w]
            shade *= np.clip(np.minimum(np.minimum(x, w - 1 - x), h - 1 - y) / (h * 0.13), 0, 1) ** 0.8
        px[..., 3] = np.where(a > 0.9, a, shade)
        if f == "screen.png":
            # In a dark room its bevels would be the brightest lines there are, and nothing in the browser dims this frame
            # (the room's light is not laid over a film). So they only glint.
            grey = px[..., :3].mean(-1, keepdims=True)
            px[..., :3] *= np.where(grey > 0.34, (0.34 + 0.12 * (1 - np.exp((0.34 - grey) / 0.3))) / np.maximum(grey, 0.01), 1)
        im = Image.fromarray((px * 255 + 0.5).astype(np.uint8), "RGBA")
        to = os.path.join(dst, f[:-4] + ".webp")
        im.save(to, quality=84, alpha_quality=100, method=6)
        print(f, im.size, os.path.getsize(to) // 1024, "KB")
    paper(dst)
    linen(dst)


if "bpy" not in sys.modules and "--" not in sys.argv:
    pack(*sys.argv[1:])
    sys.exit()

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from studio import *  # noqa: F403

ASSETS = os.path.join(CACHE, "assets3d")
out, scale, samples, *only = sys.argv[sys.argv.index("--") + 1 :]
scale, samples = float(scale), int(samples)


def clear():
    """Empty the studio for the next photograph."""
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)


def slab(name, x0, y0, x1, y1, z0, z1, m, edge=1.0, round_=0.0):
    """A board with its edges taken off (`edge`), and its corners rounded as seen from the front (`round_`)."""
    steps = 8 if round_ else 1
    ring = []
    r = max(round_, 1e-3)
    for cx, cy, a0 in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        for i in range(steps + 1) if round_ else (0,):
            a = math.radians(a0 + (90 * i / steps if round_ else 45))
            ring.append((cx + r * math.cos(a), cy + r * math.sin(a)) if round_ else (cx, cy))
    n = len(ring)
    v = [(x, y, z0) for x, y in ring] + [(x, y, z1) for x, y in ring]
    f = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = mesh(name, v, f, m, smooth=False)
    if edge:
        b = o.modifiers.new("edge", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = edge, 4, "ANGLE", math.radians(40)
        b.harden_normals = True
        o.data.shade_smooth()
    return o


def rail(name, profile, a, b, m, mitre=(0, 0)):
    """A moulding from a to b, two points on the wall. `profile` is (how far in from the outer edge, how far off the wall).
    `mitre` cuts its ends slantwise, so that four of them close into a frame."""
    a, b = Vector((*a, 0)), Vector((*b, 0))
    along = (b - a).normalized()
    inward = Vector((-along.y, along.x, 0))
    v = [a + inward * d + along * d * mitre[0] + Vector((0, 0, z)) for d, z in profile]
    v += [b + inward * d - along * d * mitre[1] + Vector((0, 0, z)) for d, z in profile]
    n = len(profile)
    f = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
    f += [(n - 1, 0, n, 2 * n - 1), tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    o = mesh(name, v, f, m)
    o.data.update()
    # keep the turn at each end sharp, and the front smooth
    for p in o.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    o.data.set_sharp_from_angle(angle=math.radians(50))
    return o


def rounded(w, z0, z1, r, steps=7):
    """The profile of a rail with its two front edges rounded."""
    left = [(r - r * math.cos(math.pi / 2 * i / steps), z1 - r + r * math.sin(math.pi / 2 * i / steps)) for i in range(steps + 1)]
    return [(0, z0)] + left + [(w - d, z) for d, z in reversed(left)] + [(w, z0)]


def wood(name, asset, size, front, turn=0.0, at=(0, 0), tint=(1, 1, 1), bright=1.0, contrast=1.0, colour=1.0, rough=0.5, bump=0.25, coat=0.0):
    """Real veneer from a scan, laid on by where a thing is, so that every rail has its own piece of the tree.
    `size` is how wide the scan is in room units, `front` how far off the wall it comes, `turn` the way its grain runs."""
    m = stuff(name, rough=rough, spec=0.35, Coat_Weight=coat, Coat_Roughness=0.22)
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    c = nt.nodes.new("ShaderNodeTexCoord")
    s = nt.nodes.new("ShaderNodeSeparateXYZ")
    # (how far a place lies behind the front is added on the side it faces: so the grain goes on round an edge)
    back = nt.nodes.new("ShaderNodeMath")
    back.operation, back.inputs[0].default_value = "SUBTRACT", front
    behind = nt.nodes.new("ShaderNodeVectorMath")
    behind.operation = "SCALE"
    add = nt.nodes.new("ShaderNodeVectorMath")
    k = nt.nodes.new("ShaderNodeMapping")
    k.inputs["Location"].default_value = (*at, 0)
    k.inputs["Rotation"].default_value = (0, 0, math.radians(turn))
    k.inputs["Scale"].default_value = (1 / size,) * 3
    nt.links.new(c.outputs["Object"], s.inputs[0])
    nt.links.new(s.outputs["Z"], back.inputs[1])
    nt.links.new(c.outputs["Normal"], behind.inputs[0])
    nt.links.new(back.outputs[0], behind.inputs["Scale"])
    nt.links.new(c.outputs["Object"], add.inputs[0])
    nt.links.new(behind.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], k.inputs[0])

    def scan(what, colour):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(os.path.join(ASSETS, asset, what + ".jpg"), check_existing=True)
        t.image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
        nt.links.new(k.outputs[0], t.inputs[0])
        return t.outputs[0]

    bc = nt.nodes.new("ShaderNodeBrightContrast")
    bc.inputs["Contrast"].default_value = contrast - 1
    nt.links.new(scan("Diffuse", True), bc.inputs[0])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    hue = nt.nodes.new("ShaderNodeHueSaturation")
    hue.inputs["Saturation"].default_value = colour
    nt.links.new(bc.outputs[0], hue.inputs["Color"])
    nt.links.new(hue.outputs[0], mix.inputs[6])
    mix.inputs[7].default_value = (*(t * bright for t in tint), 1)
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    p = nt.nodes.new("ShaderNodeBump")
    p.inputs["Distance"].default_value = bump
    nt.links.new(scan("Displacement", False), p.inputs["Height"])
    nt.links.new(p.outputs[0], b.inputs["Normal"])
    nt.links.new(p.outputs[0], b.inputs["Coat Normal"])
    return m


def screw(x, y, z, r, m, turn):
    """A brass screw with a round head and a slot, no two turned the same way."""
    p = [(r, 0)] + [(r * math.cos(a), r * 0.42 * math.sin(a)) for a in (math.pi / 2 * i / 10 for i in range(1, 10))] + [(0, r * 0.42)]
    o = turned("screw", p, m, 48)
    o.location = (x, y, z)
    s = slab("slot", -r * 1.2, -r * 0.12, r * 1.2, r * 0.12, r * 0.1, r, stuff("slot", (0.05, 0.03, 0.01), 0.8), 0)
    s.location, s.rotation_euler = (x, y, z), (0, 0, math.radians(turn))
    s.hide_render = True
    c = o.modifiers.new("slot", "BOOLEAN")
    c.object, c.operation, c.solver = s, "DIFFERENCE", "EXACT"
    return o


def paper_behind(x0, y0, x1, y1, z):
    """Where something else is set in: only the shadow that falls on it is kept."""
    o = mesh("set in", [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], [(0, 1, 2, 3)], stuff("set in", (0.8, 0.8, 0.8), 0.9), False)
    o.is_shadow_catcher = True
    return o


# ---- the film and a shared window: dark anodised metal round black glass -------------------------------------------


def screen(w=240, h=170, side=8, top=38, foot=9):
    x, y = w / 2, h / 2
    body = worn(stuff("anodised", (0.062, 0.06, 0.06), 0.38, 1.0), 2.2, 0.07, 0.03, 3)
    cut = stuff("cut edge", (0.62, 0.6, 0.58), 0.16, 1.0)
    # one plate with an opening: the outline of each, the edge turned down where the light catches it
    def outline(r):
        p = []
        for cx, cy, a0 in ((x - 7, y - 7, 0), (-x + 7, y - 7, 90), (-x + 7, -y + 7, 180), (x - 7, -y + 7, 270)):
            p += [(cx + r * math.cos(math.radians(a0 + 9 * i)), cy + r * math.sin(math.radians(a0 + 9 * i))) for i in range(11)]
        return p
    def opening(d):
        p = []
        for cx, cy, a0 in ((x - side - 1.5, y - top - 1.5, 0), (-x + side + 1.5, y - top - 1.5, 90), (-x + side + 1.5, -y + foot + 1.5, 180), (x - side - 1.5, -y + foot + 1.5, 270)):
            p += [(cx + (1.5 - d) * math.cos(math.radians(a0 + 9 * i)), cy + (1.5 - d) * math.sin(math.radians(a0 + 9 * i))) for i in range(11)]
        return p
    # (the cut is a shallow one: turned like this, it sends us the light that comes from above, and only that)
    rings = [(outline(7), 0), (outline(7), 13.5), (outline(6), 14), (opening(-0.6), 14), (opening(0), 13.7), (opening(0), 11)]
    n = 44
    v = [(px, py, z) for ring, z in rings for px, py in ring]
    def band(k):
        return [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    for k, m in ((0, body), (1, cut), (2, body), (3, cut), (4, body)):
        mesh(f"plate{k}", v, band(k), m, smooth=k in (1, 3))
    return w, h


# ---- the map: two oak battens that hold a sheet of paper between them ----------------------------------------------


def batten(w=440, h=130, head=31, foot=13):
    x, y = w / 2, h / 2
    oak = wood("oak", "oak_veneer_05", 560, 13, 0, (0.2, 0.52), (0.82, 0.69, 0.5), 0.9, 1.55, 0.66, 0.42, 0.7, 0.25)
    oak2 = wood("oak foot", "oak_veneer_05", 560, 13, 0, (0.6, 0.2), (0.82, 0.69, 0.5), 0.9, 1.55, 0.66, 0.42, 0.7, 0.25)
    top = rail("head", rounded(head, 0, 13, 5), (x, y), (-x, y), oak)
    bottom = rail("foot", rounded(foot, 0, 12, 5.5), (-x, -y), (x, -y), oak2)
    for o in (top, bottom):
        b = o.modifiers.new("ends", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = 0.9, 3, "ANGLE", math.radians(60)
    m = brass(0.26)
    for sx, turn in ((-1, 24), (1, -41)):
        turned("cup", [(0, 0.2), (5.6, 0.2), (5.9, 0.7), (5.4, 1.5), (4.4, 1.3), (3.9, 0.5), (0, 0.4)], m, 64).location = (sx * (x - 17), y - head / 2, 13)
        screw(sx * (x - 17), y - head / 2, 13.5, 4.1, m, turn)
    return w, h


# ---- the drawing board: enamel in a slim oak frame, and a ledge that pens lie on ----------------------------------


def board(w=460, h=200, side=10, head=34, ledge=11):
    x, y = w / 2, h / 2
    kinds = [wood(f"oak{i}", "oak_veneer_05", 560, 16, t, at, (1.0, 1.1, 1.1), 1.36, 1.15, 1.0, 0.5, 0.3, 0.08) for i, (t, at) in enumerate(((0, (0.2, 0.37)), (90, (0.1, 0.71)), (0, (0.5, 0.13)), (90, (0.77, 0.3))))]
    # the stiles stand under the head, and there is a hair of shadow where they meet
    rail("head", rounded(head, 0, 16, 2.4), (x, y), (-x, y), kinds[0])
    rail("left", rounded(side, 0, 15, 2.2), (-x, y - head - 0.25), (-x, -y), kinds[1])
    rail("right", rounded(side, 0, 15, 2.2), (x, -y), (x, y - head - 0.25), kinds[3])
    slab("ledge", -x, -y, x, -y + ledge, 0, 46, kinds[2], 1.6)
    # two pens and a felt to wipe with, left where somebody put them down
    top = -y + ledge
    def pen(cx, z, long, r, body, cap, turn):
        """A felt pen with its cap on, lying on the ledge from cx on."""
        g = bpy.data.objects.new("pen", None)
        scene.collection.objects.link(g)
        shape = [(0, 0), (r * 0.86, 0), (r, 0.5), (r, long * 0.62)]
        lid = [(r * 1.12, long * 0.62), (r * 1.16, long * 0.64), (r * 1.1, long * 0.97), (r * 0.8, long), (0, long)]
        for part, m in ((shape, body), (lid, cap)):
            o = turned("pen", part, m, 48)
            o.data.shade_smooth()
            o.data.set_sharp_from_angle(angle=math.radians(35))
            o.parent = g
        g.rotation_euler = (0, math.radians(90 + turn), 0)
        g.location = (cx, top + r * 0.55, z)
    white = stuff("barrel", (0.72, 0.71, 0.68), 0.32)
    pen(-x + 20, 34, 62, 3.7, white, stuff("ink", (0.02, 0.045, 0.11), 0.3), 2)
    slab("block", x - 78, top - 2, x - 26, top + 5.4, 18, 38, kinds[0], 1.0)
    slab("felt", x - 77.4, top - 2, x - 26.6, top + 1.7, 17.5, 38.6, worn(stuff("felt", (0.16, 0.165, 0.17), 0.95), 3, 0, 0.4), 0.5)
    return w, h


# ---- the page: a walnut clipboard with a few sheets on it, and its brass clip ----------------------------------------


def clipboard(w=260, h=260, side=9, top=15, foot=11):
    x, y = w / 2, h / 2
    walnut = wood("walnut", "american_walnut_veneer", 560, 6, 90, (0.3, 0.2), (1.0, 0.62, 0.4), 0.95, 1.25, 1.0, 0.42, 0.25, 0.3)
    slab("board", -x, -y, x, y, 0, 6, walnut, 1.4, 9)
    sheet = stuff("sheet", (0.83, 0.81, 0.76), 0.85)
    # the sheets under the first show a little, each a little askew
    for z, dx, dy, turn in ((6.1, 1.9, -4.6, -0.42), (6.7, -1.7, -3.0, 0.36), (7.3, 1.0, -1.5, -0.16)):
        o = slab("sheet", -x + side, -y + foot, x - side, y - top, 0, 0.35, sheet, 0)
        o.location, o.rotation_euler = (dx, dy, z), (0, 0, math.radians(turn))
    first = slab("first", -x + side, -y + foot, x - side, y - top, 7.9, 8.25, sheet, 0)
    first.is_shadow_catcher = True
    return w, h


def clip(w=214, h=46):
    """Photographed on a sheet of its own: it stays in the middle, whatever the size of the board."""
    m = worn(stuff("satin brass", BRASS, 0.27, 1.0), 0.5, 0.13, 0.05)
    # brushed along its length
    nt = m.node_tree
    n = next(k for k in nt.nodes if k.type == "TEX_NOISE")
    k = nt.nodes.new("ShaderNodeMapping")
    k.inputs["Scale"].default_value = (0.03, 1.7, 1.7)
    c = next(k for k in nt.nodes if k.type == "TEX_COORD")
    nt.links.new(c.outputs["Object"], k.inputs[0])
    nt.links.new(k.outputs[0], n.inputs["Vector"])
    half = 96
    # the plate: from the barrel at the top it bows out and comes down on the paper, where its lip is rolled
    line = [(-6.0, 13.5)] + [(-6 - 25 * t, 13.5 + 1.6 * math.sin(math.pi * t) - 6.5 * t * t) for t in (i / 14 for i in range(1, 15))]
    roll = [(-32.6 + 2.6 * math.sin(a), 5.8 + 2.6 * math.cos(a)) for a in (math.radians(20 - 20 * i) for i in range(0, 11))]
    path = [(y, z) for y, z in line] + roll
    nseg = 40
    v, f = [], []
    for i in range(nseg + 1):
        t = i / nseg * 2 - 1
        for j, (py, pz) in enumerate(path):
            # the upper corners are cut round
            r = 9
            up = max(0.0, 1 - (-6 - py) / r)
            inset = r * (1 - math.sqrt(max(0.0, 1 - up * up)))
            v.append((t * (half - inset), py, pz))
    k_ = len(path)
    f = [(i * k_ + j, i * k_ + j + 1, (i + 1) * k_ + j + 1, (i + 1) * k_ + j) for i in range(nseg) for j in range(k_ - 1)]
    o = mesh("plate", v, f, m)
    s = o.modifiers.new("thick", "SOLIDIFY")
    s.thickness, s.offset = 1.1, -1
    b = o.modifiers.new("edge", "BEVEL")
    b.width, b.segments, b.limit_method, b.angle_limit = 0.35, 3, "ANGLE", math.radians(60)
    # the barrel it turns on, with the spring's ends showing at either side
    def bar(x0, x1, yy, zz, r, mm):
        q = [(0, 0), (r * 0.8, 0), (r, r * 0.25), (r, x1 - x0 - r * 0.25), (r * 0.8, x1 - x0), (0, x1 - x0)]
        c_ = turned("bar", q, mm, 48)
        c_.data.set_sharp_from_angle(angle=math.radians(50))
        c_.rotation_euler = (0, math.radians(90), 0)
        c_.location = (x0, yy, zz)
    bar(-78, 78, -5.2, 12.2, 3.4, m)
    steel = stuff("steel", (0.3, 0.29, 0.27), 0.3, 1.0)
    for sx in (-1, 1):
        for i in range(6):
            a = sx * (78.6 + i * 1.25)
            bar(min(a, a + 1.5 * sx), max(a, a + 1.5 * sx), -5.2, 11.6, 2.7, steel)
        screw(sx * (half - 12), -17.5, 14.2, 3.2, m, 20 * sx + 12)
    wall = paper_behind(-400, -400, 400, 400, 3)
    wall.name = "sheet"
    return w, h


# ---- small things ----------------------------------------------------------------------------------------------------


def label(w=120, h=30):
    """A brass holder for a paper card, like those on the drawers of a library."""
    x, y = w / 2, h / 2
    m = brass(0.27)
    ear = 11
    p = [(0, 0), (0, 1.0), (0.3, 1.35), (0.9, 1.5), (1.5, 1.2), (1.9, 1.0), (3.0, 1.0), (3.4, 0.8), (3.4, 0)]
    ix = x - ear
    rail("t", p, (ix, y - 0.8), (-ix, y - 0.8), m, (1, 1))
    rail("b", p, (-ix, -y + 0.8), (ix, -y + 0.8), m, (1, 1))
    rail("l", p, (-ix, y - 0.8), (-ix, -y + 0.8), m, (1, 1))
    rail("r", p, (ix, -y + 0.8), (ix, y - 0.8), m, (1, 1))
    for sx, turn in ((-1, 62), (1, -8)):
        ring = turned("ear", [(0, 0), (8.6, 0), (8.6, 0.6), (8.2, 0.95), (0, 0.95)], m, 64)
        ring.scale = (0.98, 1.05, 1)
        ring.location = (sx * (ix + 1.2), 0, 0)
        screw(sx * (ix + 4.9), 0, 0.95, 2.4, m, turn)
    catcher(400)
    # the opening: the card lies in it
    paper_behind(-ix + 3.2, -y + 3.8, ix - 3.2, y - 3.8, 0.96)
    return w, h


for name in only or ("screen", "batten", "board", "clipboard", "clip", "label"):
    clear()
    light()
    w, h = {"screen": screen, "batten": batten, "board": board, "clipboard": clipboard, "clip": clip, "label": label}[name]()
    if name == "clip":
        look(-w / 2, -h, w / 2, 0, scale, samples)
    else:
        look(-w / 2, -h / 2, w / 2, h / 2, scale, samples)
    shoot(os.path.join(out, name + ".png"))
