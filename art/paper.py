# Paper on the wall: notes, photos, the tape and the pins that hold them, and the slip that says who left something.
#
#   bash art/blender.sh art/paper.py -- <work> [sheets pin tape]   # photographs them
#   python3 art/paper.py <work> src/client/wall/pictures/paper        # turns the photographs into what is shipped
#
# A note can have any colour and any size. So a sheet is photographed in white, and what is kept is only how much lighter
# or darker each spot is than the same sheet lying flat; the colour is painted under that in the browser. The picture is
# cut in nine: the corners keep their size, and the edges between them, which are the same all along, are drawn out. (The
# shadow behind it is soft, and simply grows with the sheet.)
# The shape of the curl is written down twice, here (`bent`) and in src/client/wall/sheet.ts: the two must agree.
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))

# ---- the shapes a sheet can have (room units) ---------------------------------------------------------------
# side 1 is the right foot corner, -1 the left; `past` is how far in from the corner the curl begins, `most` how far the
# corner has turned (radians), `way` which way it points (radians below level). `foot` is how far the whole lower edge has
# turned outward.
SIZE = 260  # the sheet that is photographed
CORNER, TOP = 110, 40  # how much of it, at the foot and at the head, keeps its size
AROUND = 90  # how far round it the shadow is kept
SHEETS = {
    "one": dict(foot=0.16, off=3.0, curls=[(1, 64, 1.2, 0.95)]),
    "both": dict(foot=0.14, off=3.0, curls=[(1, 56, 1.0, 0.9), (-1, 40, 0.8, 0.8)]),
    "foot": dict(foot=0.62, off=2.5, curls=[(-1, 34, 0.45, 0.8)]),
    # a print is stiffer: it only bows
    "print": dict(foot=0.2, off=2.2, curls=[(1, 58, 0.5, 0.85), (-1, 50, 0.34, 0.8)]),
}


def bent(x, y, w, h, foot, off, curls):
    """Where a spot on the flat sheet (x to the right, y down from its top) comes to lie: x, y, and z off the wall."""
    z = np.zeros_like(x) + 0.6
    # held at the top, it stands off the wall a little more the further down it goes
    t = np.clip(y / TOP, 0, 1)
    z = z + off * t * t * (3 - 2 * t)
    for side, past, most, way in curls:
        dx, dy = side * math.cos(way), math.sin(way)
        s = np.clip((x - (w if side > 0 else 0)) * dx + (y - h) * dy + past, 0, None)
        # it turns more and more toward the corner; the run along the bend, for an angle that grows with the square
        q = most * (s / past) ** 2
        run = s * (1 - q**2 / 10 + q**4 / 216)
        z = z + s * (q / 3 - q**3 / 42 + q**5 / 1320)
        x, y = x + (run - s) * dx, y + (run - s) * dy
    s = np.clip(y - (h - CORNER), 0, None)
    q = foot * (s / CORNER) ** 2
    z = z + s * (q / 3 - q**3 / 42)
    return x, y - s * (q**2 / 10), z


# ---- photographing ------------------------------------------------------------------------------------------


def photograph(work, wanted):
    sys.path.insert(0, HERE)
    import studio as st
    from studio import bpy, brass, catcher, light, look, mesh, scene, shoot, stuff, turned, worn

    def clear():
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)

    def paper(name, colour, through=0.18):
        """Paper lets a little light through, so where it leaves the wall it is not dark underneath."""
        m = stuff(name, colour, 0.92, spec=0.15)
        nt = m.node_tree
        out, b = nt.nodes["Material Output"], nt.nodes["Principled BSDF"]
        t = nt.nodes.new("ShaderNodeBsdfTranslucent")
        t.inputs[0].default_value = (*colour, 1)
        mix = nt.nodes.new("ShaderNodeMixShader")
        mix.inputs[0].default_value = through
        nt.links.new(b.outputs[0], mix.inputs[1])
        nt.links.new(t.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out.inputs[0])
        return m

    def grid(name, w, h, nx, ny, shape, m):
        """A sheet of nx by ny patches; `shape` says where each of its spots lies."""
        u, v = np.meshgrid(np.linspace(0, w, nx + 1), np.linspace(0, h, ny + 1))
        x, y, z = shape(u, v)
        verts = np.stack([x - w / 2, h / 2 - y, z], -1).reshape(-1, 3)
        n = nx + 1
        faces = [(j * n + i, (j + 1) * n + i, (j + 1) * n + i + 1, j * n + i + 1) for j in range(ny) for i in range(nx)]
        return mesh(name, verts, faces, m)

    def wall():
        o = mesh("plaster", [(-900, -900, 0), (900, -900, 0), (900, 900, 0), (-900, 900, 0)], [(0, 1, 2, 3)], stuff("plaster", (0.7, 0.7, 0.7), 0.9), False)
        o.visible_camera = False
        return o

    if "sheets" in wanted:
        half = SIZE / 2
        for name, how in {"flat": dict(foot=0, off=0, curls=[]), **SHEETS}.items():
            clear()
            light()
            grid("sheet", SIZE, SIZE, 130, 130, lambda u, v: bent(u, v, SIZE, SIZE, **how), paper("white", (0.8, 0.8, 0.8), 0.06 if name == "print" else 0.18))
            back = wall()
            look(-half, -half, half, half, 2, 192)
            shoot(f"{work}/sheet-{name}.png")
            if name == "flat":
                continue
            bpy.data.objects.remove(back)
            catcher()
            bpy.data.objects["sheet"].visible_camera = False
            look(-half - AROUND, -half - AROUND, half + AROUND, half + AROUND, 1.5, 192)
            shoot(f"{work}/shadow-{name}.png")

    if "pin" in wanted:
        clear()
        light()
        # a tack: a low dome with a rolled rim, pressed in until the rim touches the paper
        dome = [(0, 4.6)] + [(7.1 * math.sin(a), 0.9 + 3.7 * math.cos(a)) for a in np.linspace(0.06, math.pi / 2, 28)]
        rim = [(7.1 + 0.45 * math.sin(a), 0.5 + 0.45 * math.cos(a)) for a in np.linspace(0.2, math.pi * 0.8, 8)]
        turned("pin", dome + rim + [(6.6, 0.0)], brass(0.2))
        look(-9, -9, 9, 9, 12, 384)
        shoot(f"{work}/pin.png")

        # and the paper round it, which is pressed in a little: only what that does to the light is kept
        def pressed(u, v):
            d = np.hypot(u - 60, v - 60)
            return u, v, 1.5 - 1.7 * np.exp(-((d / 8.5) ** 2)) + 0.12 * np.sin(np.arctan2(v - 60, u - 60) * 3 + 1) * np.exp(-(((d - 11) / 5) ** 2))

        grid("round it", 120, 120, 240, 240, pressed, paper("white", (0.8, 0.8, 0.8)))
        bpy.data.objects["pin"].visible_camera = False
        look(-24, -24, 24, 24, 5, 384)
        shoot(f"{work}/pin-round.png")

    if "tape" in wanted:
        for i in range(len(TAPES)):
            clear()
            light()
            w, h, turn, seed = TAPES[i]
            r = np.random.default_rng(seed)
            left, right, _ = torn(w, h, seed)
            waves = [(r.uniform(0.05, 0.35), r.uniform(-0.12, 0.12), r.uniform(0, 7), r.uniform(0.03, 0.12)) for _ in range(9)]
            c, s = math.cos(turn), math.sin(turn)

            def lie(u, v):
                # from one torn end to the other, and turned a little
                a, b = np.interp(v[:, 0], np.linspace(0, h, len(left)), left)[:, None], np.interp(v[:, 0], np.linspace(0, h, len(right)), right)[:, None]
                x = a + (u / w) * (b - a) - w / 2
                y = v - h / 2
                x, y = x * c - y * s, x * s + y * c
                # the lower half lies on the print, the upper half on the wall: it steps down over the print's edge
                k = np.clip((y + 1.6) / 2.2, 0, 1)
                z = 0.5 + 1.5 * k * k * (3 - 2 * k)
                for fx, fy, p, a in waves:
                    z = z + a * np.sin(x * fx * 2 + y * fy * 2 + p)
                # its ends have come loose a little
                e = np.clip((np.abs(u - w / 2) - w / 2 + 9) / 9, 0, 1)
                return x + w / 2, y + h / 2, z + 1.1 * e * e

            m = worn(stuff("tape", (0.8, 0.8, 0.8), 0.55, spec=0.35), 0.5, 0.1, 0.05)
            grid("tape", w, h, int(w * 4), int(h * 4), lie, m)
            wall()
            look(-TAPE_BOX[0] / 2, -TAPE_BOX[1] / 2, TAPE_BOX[0] / 2, TAPE_BOX[1] / 2, 6, 128)
            shoot(f"{work}/tape-{i}.png")


# ---- tape ---------------------------------------------------------------------------------------------------

TAPES = [(86, 25, -0.05, 3), (78, 24, 0.035, 11), (92, 25, 0.085, 23)]  # how long, how wide, how crooked, which tear
TAPE_BOX = (108, 40)


def torn(w, h, seed, rough=1.0):
    """The two torn ends of a strip, as how far in they are from its box, top to bottom; and the strip's outline."""
    r = np.random.default_rng(seed)
    n = 97
    t = np.linspace(0, 1, n)

    def end():
        e = 2.2 * r.uniform(-1, 1) * (t - 0.5) * 2
        for f, a in ((1.3, 1.5), (3.1, 0.9), (7, 0.6), (15, 0.45), (31, 0.3)):
            e = e + a * rough * np.sin(t * f * 2 * math.pi + r.uniform(0, 7)) * r.uniform(0.5, 1)
        return e - e.min()

    left, right = end(), w - end()
    y = t * h
    return left, right, np.concatenate([np.stack([right, y], -1), np.stack([left, y], -1)[::-1]])


# ---- what is shipped ----------------------------------------------------------------------------------------


def blur(a, r):
    """A soft blur that wraps round, so that what is made with it can be laid edge to edge."""
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.fftfreq(a.shape[1])[None, :]
    return np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * (math.pi * r) ** 2 * (fx**2 + fy**2))).real


def even(a):
    return (a - a.mean()) / a.std()


def fibres(n, count, seed, long=(8, 34), stray=0.5):
    """Fibres lying every which way, as height: bent hairs, crossing each other, wrapping round at the edges."""
    r = np.random.default_rng(seed)
    a = np.zeros((n, n))
    for _ in range(count):
        size = r.uniform(*long)
        steps = int(size * 2)
        way = r.uniform(0, 2 * math.pi) + np.cumsum(r.normal(0, stray / math.sqrt(steps), steps)) + np.linspace(0, r.normal(0, 0.9), steps)
        x, y = r.uniform(0, n) + np.cumsum(np.cos(way)) / 2, r.uniform(0, n) + np.cumsum(np.sin(way)) / 2
        np.add.at(a, (y.astype(int) % n, x.astype(int) % n), r.uniform(0.3, 1))
    return a


def pack(work, out):
    from PIL import Image

    os.makedirs(out, exist_ok=True)

    def read(name):
        a = np.asarray(Image.open(f"{work}/{name}.png").convert("RGBA")).astype(float) / 255
        return a[..., :3], a[..., 3]

    def linear(c):
        return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

    def save(name, a, **how):
        path = f"{out}/{name}.webp"
        Image.fromarray(np.clip(np.round(a * 255), 0, 255).astype(np.uint8)).save(path, "WEBP", **{"method": 6, "quality": 84, **how})
        print(f"{name:14} {a.shape[1]} x {a.shape[0]}  {os.path.getsize(path) / 1024:.1f} KB")

    # the paper itself: a fine tooth, fibres, and a slight cloudiness, lit from above and a little from the left
    n = 384
    r = np.random.default_rng(5)
    hairs = blur(fibres(n, 2900, 7, (10, 40)), 0.45)
    tooth = even(blur(r.normal(size=(n, n)), 0.7)) * 0.6 + even(blur(r.normal(size=(n, n)), 1.5)) * 0.4
    height = tooth + even(hairs) * 0.5
    slope = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * 0.8 + (np.roll(height, 1, 1) - np.roll(height, -1, 1)) * 0.35
    cloud = even(blur(r.normal(size=(n, n)), 9)) * 0.4 + even(blur(r.normal(size=(n, n)), 40)) * 0.6
    few = blur(fibres(n, 26, 9, (18, 60), 0.9), 0.55)  # a few hairs that took more of the colour, or less
    less = blur(fibres(n, 22, 10, (18, 60), 0.9), 0.55)
    grain = 0.972 - 0.0125 * even(slope) + 0.0045 * cloud - 0.022 * np.clip(few * 1.6, 0, 1) + 0.022 * np.clip(less * 1.6, 0, 1)
    save("grain", np.clip(grain, 0, 1), quality=92)

    # what the paper does to ink: it does not reach the bottom of every hollow, and a pen gives now more, now less
    miss = np.clip(even(tooth + even(hairs) * 0.4) - 1.0, 0, 3) * 0.075
    flow = np.clip(even(blur(r.normal(size=(n, n)), 7)), -1.5, 1.5) * 0.028 + 0.042
    a = np.round(np.clip(miss + flow, 0, 0.3) * 32) / 32
    save("tooth", np.dstack([np.ones((n, n, 3)), a]), quality=60)

    flat = None
    if os.path.exists(f"{work}/sheet-flat.png"):
        flat = linear(read("sheet-flat")[0]).mean(-1)
        for name in SHEETS:
            c, a = read(f"sheet-{name}")
            seen = a > 0.99
            how = np.where(seen, seen_as(linear(c).mean(-1) / np.maximum(flat, 0.05), 1.7), 0)
            # carried on past the sheet's edge, which is cut in the browser and never quite where it is here
            much = seen.astype(float)
            for _ in range(28):
                g = sum(np.roll(how * much, s, ax) for s in (1, -1) for ax in (0, 1))
                m = sum(np.roll(much, s, ax) for s in (1, -1) for ax in (0, 1))
                new = (much == 0) & (m > 0)
                how, much = np.where(new, g / np.maximum(m, 1), how), np.where(new, 1, much)
            how = np.where(much > 0, how, 1)
            how = shrink(how, 2)
            middle = np.median(how[TOP + 10 : SIZE - CORNER - 5, CORNER + 5 : -CORNER - 5])
            # lying flat it is a little under its full colour, so that what bends toward the light has somewhere to go
            how = nine(how / middle) * (0.985 if name == "print" else 0.92)
            save(f"bend-{name}", shade(how), quality=80)
        for name in SHEETS:
            _, a = read(f"shadow-{name}")
            save(f"cast-{name}", ink(1 - seen_as(1 - third(a), 1.7)))

    # held in the hand, a sheet throws a wide soft shadow with no corners to speak of
    y, x = np.abs(np.mgrid[-99.5:100, -99.5:100]) / 100
    far = lambda t: 1 / (1 + np.exp((t - 0.85) * 27))
    save("cast-held", ink(0.42 * far(x) * far(y)), quality=60)

    # a fold that was pressed flat again: the two halves do not lie quite level, and the colour has worn off the ridge
    w, h = 384, 66
    x, y = np.meshgrid(np.arange(w), (np.arange(h) - h / 2 + 0.5) / 1.5)
    along = lambda r_, k: even(blur(np.repeat(r.normal(size=(1, w)), 8, 0), r_)[0])[None] * k
    d = y - along(26, 0.22) - along(5, 0.08)
    how = 1 + 0.045 * np.exp(-np.abs(d) / 7) * np.sign(-d) * (1 + along(20, 0.3)) - 0.15 * np.exp(-(((d - 0.45) / 0.5) ** 2)) * (1 + along(4, 0.4))
    how += np.clip(0.1 + along(3, 0.1), 0, 0.3) * np.exp(-(((d + 0.45) / 0.45) ** 2))
    save("crease", shade(how), quality=80)

    # a window in a satin print: tall, quite without edges, and a little lower than it hangs
    y, x = np.mgrid[0 : 1 : 160j, 0 : 1 : 120j]
    lean = x + (y - 0.5) * 0.16
    pane = np.exp(-(((lean - 0.36) / 0.17) ** 4)) * np.exp(-(((y - 0.44) / 0.36) ** 4))
    bar = 1 - 0.35 * np.exp(-(((y - 0.4) / 0.035) ** 2)) - 0.25 * np.exp(-(((lean - 0.36) / 0.03) ** 2))
    a = blur(np.pad(pane * bar, 40), 6)[40:-40, 40:-40]
    save("sheen", np.dstack([np.ones((*a.shape, 3)), 0.2 * a / a.max()]), quality=60)

    save("slip", slip(), quality=82)

    if os.path.exists(f"{work}/pin.png"):
        c, a = read("pin")
        # old brass has more in it than a picture of brass: deeper in the shade, and a little yellower
        c = np.clip(c, 0, 1) ** 1.12 * np.array([1.12, 1.07, 0.95])[None, None]
        save("pin", np.dstack([c, a]), quality=86)
        c, _ = read("pin-round")
        how = linear(c).mean(-1)
        # it fades out before the picture ends, so that no edge of it can be seen
        d = np.hypot(*np.mgrid[-1 : 1 : how.shape[0] * 1j, -1 : 1 : how.shape[1] * 1j])
        how = 1 + (how / np.median(how[d > 0.96]) - 1) * np.clip((0.98 - d) / 0.3, 0, 1)
        save("pin-round", shade(np.maximum(how, 0.2) ** 1.6))

    for i, (w, h, turn, seed) in enumerate(TAPES):
        if not os.path.exists(f"{work}/tape-{i}.png"):
            continue
        c, a = read(f"tape-{i}")
        r = np.random.default_rng(seed)
        m = max(a.shape)
        long = blur(fibres(m, 300, seed, (40, 160), 0.5), 1.0)[: a.shape[0], : a.shape[1]]
        pulp = even(blur(r.normal(size=(m, m)), 9))[: a.shape[0], : a.shape[1]]
        light_ = seen_as(linear(c).mean(-1) / np.median(linear(c).mean(-1)[a > 0.99]), 1.5)
        body = np.clip(long * 1.2, 0, 1)
        tint = np.array([0.925, 0.885, 0.795])[None, None] * np.clip(light_, 0, 1.1)[..., None] + (0.03 * body + 0.006 * pulp)[..., None]
        through = a * np.clip(0.77 + 0.08 * body + 0.02 * pulp, 0, 1)
        # and the thin shadow along its lower edge
        under = np.clip(np.roll(blur(a, 4), 4, 0) - a, 0, 1) * 0.3
        whole = np.maximum(through, under)
        colour = np.where((under > through)[..., None], np.array([36, 20, 8]) / 255, np.clip(tint, 0, 1))
        save(f"tape-{i}", np.dstack([colour, whole]), quality=74, alpha_quality=45)
        # its outline, for TAPES in src/client/wall/sheet.ts
        _, _, line = torn(w, h, seed)
        x, y = line[:, 0] - w / 2, line[:, 1] - h / 2
        x, y = x * math.cos(turn) - y * math.sin(turn), x * math.sin(turn) + y * math.cos(turn)
        print("  outline", " ".join(f"{p:.1f},{q:.1f}" for p, q in list(zip(x, y))[::8]))


def seen_as(much, by=2.2):
    """A share of the light, as the browser counts it: it mixes colours as they are written down, not as light."""
    return np.clip(much, 0, None) ** (1 / by)


def shrink(a, k):
    if k == 1:
        return a
    return a[: a.shape[0] // k * k, : a.shape[1] // k * k].reshape(a.shape[0] // k, k, a.shape[1] // k, k, *a.shape[2:]).mean((1, 3))


def third(a):
    """Two pixels for every three: a shadow has nothing sharper in it."""
    a = np.repeat(np.repeat(a, 2, 0), 2, 1)
    return shrink(a, 3)


def nine(a):
    """The edges between the corners are drawn out in the browser, so they must be the same all along: only the two
    corners' own ends are kept, and what lies between goes smoothly from one to the other."""
    a = a.copy()
    e = 4
    x0, x1, y0, y1 = CORNER, SIZE - CORNER, TOP, SIZE - CORNER
    t = np.linspace(0, 1, x1 - x0)[None, :]
    a[:, x0:x1] = a[:, x0 - e : x0 + e].mean(1)[:, None] * (1 - t) + a[:, x1 - e : x1 + e].mean(1)[:, None] * t
    t = np.linspace(0, 1, y1 - y0)[:, None]
    a[y0:y1] = a[y0 - e : y0 + e].mean(0)[None, :] * (1 - t) + a[y1 - e : y1 + e].mean(0)[None, :] * t
    return a


def slip():
    """A strip torn off a sheet by hand, for a few words. Both ends are torn; what lies between is drawn out as needed."""
    w, h, m, k = 90, 34, 6, 4  # its size, the room left round it for its shadow, pixels to a unit
    r = np.random.default_rng(31)
    left, right, _ = torn(w, h, 41, 1.7)
    y, x = (np.mgrid[0 : (h + 2 * m) * k, 0 : (w + 2 * m) * k] + 0.5) / k - m
    at = lambda e: np.interp(y, np.linspace(0, h, len(e)), e)
    inside = np.minimum(np.minimum(x - at(left), at(right) - x), np.minimum(y - 0.3, h - 0.3 - y))
    ragged = even(blur(r.normal(size=x.shape), 1.1)) * 0.35
    ends = np.minimum(x - at(left), at(right) - x)
    a = np.clip((inside + np.where(ends < 4, ragged, 0)) * 2 + 0.5, 0, 1)
    # torn paper is thinner at the tear, and shows its white inside
    core = np.clip(1 - (ends + ragged * 2) / 2.6, 0, 1)
    grain = even(blur(r.normal(size=x.shape), 1.2)) * 0.006 + even(blur(r.normal(size=x.shape), 4)) * 0.004
    c = np.array([0.975, 0.955, 0.905])[None, None] * (1 + grain)[..., None] + (core * 0.05)[..., None]
    c = c * (1 - 0.05 * np.clip((y - h * 0.45) / h, 0, 1))[..., None]
    s = np.clip(np.roll(blur(a, 6), 5, 0), 0, 1) * 0.34
    whole = np.maximum(a, s)
    c = np.where((a < 0.5)[..., None], np.array([36, 20, 8]) / 255, c)
    return np.dstack([np.clip(c, 0, 1), whole])


def shade(how):
    """Darker is a thin brown over the paper, lighter a thin white: both do the same to every colour."""
    dark = np.clip(1 - how, 0, 1)
    pale = np.clip((how - 1) * 0.9, 0, 0.6)
    a = np.where(dark > 0, dark, pale)
    c = np.where((dark > 0)[..., None], np.array([0.2, 0.12, 0.06])[None, None], 1.0)
    return np.dstack([c, a])


def ink(a):
    return np.dstack([np.broadcast_to(np.array([36, 20, 8]) / 255, (*a.shape, 3)), a])


if __name__ == "__main__":
    if "bpy" in sys.modules or "--" in sys.argv:
        args = sys.argv[sys.argv.index("--") + 1 :]
        photograph(os.path.expanduser(args[0]), args[1:] or ["sheets", "pin", "tape"])
    else:
        pack(os.path.expanduser(sys.argv[1]), sys.argv[2])
