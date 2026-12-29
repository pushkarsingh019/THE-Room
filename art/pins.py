# How a drawing becomes a hard enamel pin: brass struck with raised walls, enamel melted into the cells between them, and
# the whole polished flat. The sixteen drawings themselves are in pin_drawings.py; stickers.py photographs what comes out.
#   python3 art/pins.py [name ...]        (needs numpy, scipy and Pillow; without names it makes them all)
# For each pin it writes its colours, what is brass and what is see-through, and its height, into ~/.cache/room-art; and
# a quick look at all of them on one sheet, for judging a drawing without waiting for a render.
#
# A drawing is 100 x 100, y down, and stands for a pin about 50 mm across: one unit is half a millimetre.
import math
import os
import re
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.sparse import diags
from scipy.sparse.linalg import cg

WORK = os.path.join(os.path.expanduser(os.environ.get("ROOM_ART", "~/.cache/room-art")), "wall", "stickers", "maps")
N = 2048  # dots across a drawing
S = N / 100
THICK = 5.2  # 2.6 mm
WALL, FINE = 1.05, 0.62  # how wide the walls between two colours are, and the lines struck inside one
RIM = 1.7

_ax = (np.arange(N, dtype=np.float32) + 0.5) / S
X, Y = np.meshgrid(_ax, _ax)

# Colours that have been mixed with a little of each other, so that they belong to one room.
MADDER, ROSE, BLUSH = "#8c2b2a", "#c4847c", "#e2bcab"
CLAY, SAFFRON, BUTTER = "#b45f3b", "#d59a33", "#ecd298"
IVORY, SAND = "#f1e9d7", "#d9c6a3"
MOSS, LEAF, SAGE = "#2f4a3a", "#55724f", "#95a685"
PETROL, DUSK, MIST = "#27525d", "#7898a4", "#c0cfd0"
INK, PLUM, SOOT = "#1d2940", "#57304c", "#201f28"


def rgb(c):
    return np.array([int(c[i : i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


# ---- shapes: lists of rings, each a list of points --------------------------------------------------------

# a hand never draws the same line twice: every point is nudged by a slow, tiny drift
_r = np.random.default_rng(7)
_drift = [nd.zoom(nd.gaussian_filter(_r.normal(size=(40, 40)), 1.4), 4, order=3) for _ in range(2)]
_drift = [d / d.std() * 0.07 for d in _drift]


def nudged(p):
    q = np.clip(p.T[::-1] * (159 / 100), 0, 159)
    return p + np.stack([nd.map_coordinates(d, q, order=1) for d in _drift], 1)


def path(d, step=14):
    """Rings from an SVG path (M L H V C S Q Z, both cases)."""
    t = re.findall(r"[A-Za-z]|-?\d*\.?\d+", d)
    out, ring, i, cmd = [], [], 0, "M"
    p = start = last = np.zeros(2)

    def take(n):
        nonlocal i
        v = [float(a) for a in t[i : i + n]]
        i += n
        return np.array(v)

    while i < len(t):
        if t[i].isalpha():
            cmd = t[i]
            i += 1
        k, rel = cmd.upper(), cmd.islower()
        o = p if rel else np.zeros(2)
        if k == "Z":
            out.append(np.array(ring))
            ring, p = [], start
            continue
        if k == "M":
            if ring:
                out.append(np.array(ring))
            p = start = last = o + take(2)
            ring = [p]
            cmd = "l" if rel else "L"
            continue
        if k in "LHV":
            q = o + take(2) if k == "L" else np.array([o[0] + take(1)[0], p[1]]) if k == "H" else np.array([p[0], o[1] + take(1)[0]])
            last = q
            ring.append(q)
        elif k in "CS":
            a = o + take(2) if k == "C" else 2 * p - last
            b, q = o + take(2), o + take(2)
            for s in np.linspace(0, 1, step + 1)[1:]:
                ring.append((1 - s) ** 3 * p + 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s**3 * q)
            last = b
        elif k == "Q":
            a, q = o + take(2), o + take(2)
            for s in np.linspace(0, 1, step + 1)[1:]:
                ring.append((1 - s) ** 2 * p + 2 * (1 - s) * s * a + s * s * q)
            last = q
        p = q
    if ring:
        out.append(np.array(ring))
    return out


def circle(x, y, r, ry=None, turn=0.0, n=120):
    a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    e = np.stack([r * np.cos(a), (ry or r) * np.sin(a)], 1)
    return moved([e], x, y, turn)


def arc(x, y, r, a0, a1, n=60):
    a = np.radians(np.linspace(a0, a1, n))
    return np.stack([x + r * np.cos(a), y + r * np.sin(a)], 1)


def moved(rings, x=0.0, y=0.0, turn=0.0, size=1.0, flip=False):
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    m = np.array([[c, s], [-s, c]]) * size
    return [(np.asarray(r) * ((-1, 1) if flip else (1, 1))) @ m + (x, y) for r in rings]


def smooth(points, closed=True, step=10):
    """A soft line through every point."""
    p = np.array(points, float)
    n = len(p)
    out = []
    for i in range(n if closed else n - 1):
        a, b, c, d = (p[(i + k) % n] if closed else p[min(max(i + k, 0), n - 1)] for k in (-1, 0, 1, 2))
        for s in np.linspace(0, 1, step, endpoint=False):
            out.append(0.5 * (2 * b + (c - a) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (3 * b - a - 3 * c + d) * s**3))
    return np.array(out if closed else out + [p[-1]])


def along(line, gap, closed=True):
    """Points at even distances along a line."""
    p = np.vstack([line, line[:1]]) if closed else np.asarray(line)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(1, round(d[-1] / gap))
    at = np.linspace(0, d[-1], n + (not closed), endpoint=not closed)
    return np.stack([np.interp(at, d, p[:, k]) for k in (0, 1)], 1)


def ribbon(line, width, taper=(0.0, 0.0)):
    """The outline of a line drawn with a nib. `taper` says over how much of each end it thins out."""
    p = np.asarray(line, float)
    t = np.gradient(p, axis=0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    s /= max(s[-1], 1e-6)
    w = np.ones(len(p)) * width / 2
    if taper[0]:
        w *= 0.35 + 0.65 * np.clip(s / taper[0], 0, 1) ** 0.7
    if taper[1]:
        w *= 0.35 + 0.65 * np.clip((1 - s) / taper[1], 0, 1) ** 0.7
    side = np.stack([-t[:, 1], t[:, 0]], 1) * w[:, None]
    ends = [circle(*p[0], w[0], n=16)[0], circle(*p[-1], w[-1], n=16)[0]]
    # piece by piece, so that a line may cross itself or turn sharply
    return ends + [np.array([p[i] + side[i], p[i + 1] + side[i + 1], p[i + 1] - side[i + 1], p[i] - side[i]]) for i in range(len(p) - 1)]


def leaf(x, y, turn, long, wide, bend=0.0, fat=0.85, veins=6):
    """A leaf growing from (x, y): its two halves, its midrib and its veins. `turn` 0 points up; `bend` leans its tip."""
    s = np.linspace(0, 1, 40)
    mid = np.stack([bend * s**2, -long * s], 1)
    w = wide / 2 * np.sin(math.pi * s**fat) ** 0.9 * (1 - 0.15 * s)
    left, right = mid - np.stack([w, 0 * w], 1), mid + np.stack([w, 0 * w], 1)
    ribs = []
    for k in range(veins):
        a = 0.1 + 0.72 * k / max(1, veins - 1)
        for side in (left, right):
            b = min(0.97, a + 0.16)
            i, j = int(a * 39), int(b * 39)
            e = mid[j] + (side[j] - mid[j]) * 0.8
            c = (mid[i] + e) / 2 + (0, long * 0.03)
            ribs.append(np.array([(1 - q) ** 2 * mid[i] + 2 * q * (1 - q) * c + q * q * e for q in np.linspace(0, 1, 8)]))
    put = lambda r: moved(r, x, y, turn)
    return dict(whole=put([np.vstack([left, right[::-1]])]), left=put([np.vstack([left, mid[::-1]])]), right=put([np.vstack([right, mid[::-1]])]), rib=put([mid])[0], veins=put(ribs))


# ---- from dots back to a line ----------------------------------------------------------------------------


def outline(d):
    """Every closed line where the picture `d` crosses nought, in units; the inside is on its right."""
    # which sides of each square of four dots the line enters and leaves by, and then the pieces strung together
    n = d.shape[0]
    a, b, c, e = d[:-1, :-1], d[:-1, 1:], d[1:, 1:], d[1:, :-1]
    kind = (a > 0) * 8 + (b > 0) * 4 + (c > 0) * 2 + (e > 0) * 1
    ys, xs = np.nonzero((kind > 0) & (kind < 15))
    walk = {1: [(3, 2)], 2: [(2, 1)], 3: [(3, 1)], 4: [(1, 0)], 5: [(3, 0), (1, 2)], 6: [(2, 0)], 7: [(3, 0)], 8: [(0, 3)], 9: [(0, 2)], 10: [(0, 1), (2, 3)], 11: [(0, 1)], 12: [(1, 3)], 13: [(1, 2)], 14: [(2, 3)]}
    nxt, at = {}, {}

    def side(y, x, which):
        # a name for the side of a square that both its neighbours agree on, and where on it the line crosses
        k = [(y, x, 0), (y, x + 1, 1), (y + 1, x, 0), (y, x, 1)][which]
        if k not in at:
            p, q = ((k[0], k[1]), (k[0], k[1] + 1)) if k[2] == 0 else ((k[0], k[1]), (k[0] + 1, k[1]))
            u, v = float(d[p]), float(d[q])
            t = u / (u - v) if u != v else 0.5
            at[k] = ((p[1] + (q[1] - p[1]) * t + 0.5) * 100 / n, (p[0] + (q[0] - p[0]) * t + 0.5) * 100 / n)
        return k

    for y, x in zip(ys.tolist(), xs.tolist()):
        for s, f in walk[int(kind[y, x])]:
            nxt[side(y, x, s)] = side(y, x, f)
    out = []
    while nxt:
        first, k = next(iter(nxt.items()))
        ring = [at[first]]
        del nxt[first]
        while k in nxt:
            ring.append(at[k])
            k = nxt.pop(k)
        ring = np.array(ring)
        if len(ring) > 20:
            out.append(ring)
    return out


# ---- from shapes to dots ----------------------------------------------------------------------------------


def dots(rings):
    im = Image.new("L", (2 * N, 2 * N))
    d = ImageDraw.Draw(im)
    for r in rings:
        if len(r) > 2:
            d.polygon([tuple(q) for q in nudged(np.asarray(r, float)) * 2 * S], fill=255)
    return np.asarray(im.reduce(2), np.float32) / 255


def reach(m, pad=3.0):
    """The part of the picture a shape is in, with some room round it."""
    ys, xs = np.flatnonzero(m.max(1) > 0), np.flatnonzero(m.max(0) > 0)
    if not len(ys):
        return slice(0, 1), slice(0, 1)
    k = int(pad * S)
    return slice(max(0, ys[0] - k), ys[-1] + k), slice(max(0, xs[0] - k), xs[-1] + k)


def depth(m, pad=3.0):
    """How far inside a shape each dot is, in units; less than nothing outside it."""
    out = np.full(m.shape, -99.0, np.float32)
    at = reach(m, pad)
    on = m[at] > 0.5
    out[at] = (nd.distance_transform_edt(on) - nd.distance_transform_edt(~on)) / S
    return out


edge = lambda d: np.clip(d * S + 0.5, 0, 1)
grown = lambda m, by, pad=3.0: edge(depth(m, pad + abs(by)) + by)


class Pin:
    def __init__(self):
        z = lambda *s: np.zeros((N, N, *s), np.float32)
        self.colour, self.metal, self.glass, self.under, self.raised, self.body, self.wire = z(3), z(), z(), z(), z(), z(), z()
        self.colour[:] = rgb(SOOT)

    def cell(self, shape, colour, wall=WALL, under=None):
        """A cell of enamel with a brass wall round it. With `under` (a pattern) the enamel is clear, over struck brass."""
        m = shape if isinstance(shape, np.ndarray) and shape.shape == (N, N) else dots(shape)
        at = reach(m)
        k = m[at]
        self.colour[at] += (rgb(colour) - self.colour[at]) * k[..., None]
        self.glass[at] += ((under is not None) - self.glass[at]) * k
        if under is not None:
            self.under[at] += (under[at] - self.under[at]) * k
        self.metal[at] *= 1 - k
        self.raised[at] *= 1 - k
        if wall:
            self.metal[at] = np.maximum(self.metal[at], edge(wall / 2 - np.abs(depth(k))))
        self.body[at] = np.maximum(self.body[at], k)
        return m

    def line(self, *lines, w=FINE, taper=(0.0, 0.0), inside=None):
        """Brass lines struck inside a cell."""
        m = dots([r for l in lines for r in ribbon(l, w, taper)])
        self.brass(m if inside is None else m * inside)

    def brass(self, shape):
        m = shape if isinstance(shape, np.ndarray) and shape.shape == (N, N) else dots(shape)
        self.metal = np.maximum(self.metal, m)
        self.body = np.maximum(self.body, m)

    def rod(self, *lines, w=1.5, taper=(0.0, 0.0)):
        """Bare brass wire that reaches out of the pin: no rim round it."""
        m = dots([r for l in lines for r in ribbon(l, w, taper)])
        self.wire = np.maximum(self.wire, m)
        self.metal = np.maximum(self.metal, m)

    def beads(self, points, r):
        """Small round studs, standing a little proud."""
        for x, y in points:
            a, b = (slice(max(0, int((v - r - 0.3) * S)), int((v + r + 0.3) * S)) for v in (y, x))
            d = np.hypot(X[a, b] - x, Y[a, b] - y)
            self.metal[a, b] = np.maximum(self.metal[a, b], edge(r - d))
            self.body[a, b] = np.maximum(self.body[a, b], edge(r - d))
            self.raised[a, b] = np.maximum(self.raised[a, b], 0.75 * np.sqrt(np.maximum(0, r * r - d * d)))


# ---- the height of it all ---------------------------------------------------------------------------------


def dome(wall, long):
    """0 at the walls, rising to 1 far from them, the way a liquid stands between its edges."""
    n = wall.shape[0]
    k = (long * n / 100) ** 2
    free = ~wall
    ix = np.full(wall.shape, -1)
    ix[free] = np.arange(free.sum())
    f = free.ravel()
    lx = (free[:, :-1] & free[:, 1:]).astype(float) * -k
    h, v = np.zeros(wall.shape), np.zeros(wall.shape)
    h[:, :-1] = lx
    v[:-1] = (free[:-1] & free[1:]).astype(float) * -k
    a = diags([np.where(f, 1 + 4 * k, 1.0), h.ravel()[:-1], h.ravel()[:-1], v.ravel()[:-n], v.ravel()[:-n]], [0, 1, -1, n, -n], format="csr")
    b = np.where(f, 1.0, 0.0)
    u, _ = cg(a, b, x0=b, rtol=1e-4, maxiter=600)
    return u.reshape(wall.shape).astype(np.float32)


def noise(scale, seed):
    r = np.random.default_rng(seed)
    n = max(4, int(100 / scale))
    return nd.zoom(r.normal(size=(n + 6, n + 6)).astype(np.float32), N / n, order=3)[:N, :N]


def finish(p, seed):
    # soft corners and no gaps too small to file out
    whole = grown(grown(p.body, 0.9), -0.9 + RIM)
    whole = edge((nd.gaussian_filter(whole, 0.28 * S) - 0.5) * 1.6)
    whole = np.maximum(whole, p.wire)
    inside = depth(whole)
    metal = np.maximum(p.metal, np.clip(1 - grown(p.body, 0.0) + (inside < RIM * 0.72), 0, 1) * (whole > 0))
    # the die rounds every corner of every cell a little
    metal = np.clip((nd.gaussian_filter(metal, 0.09 * S) - 0.5) * 3.2 + 0.5, 0, 1)
    deep = depth(metal)
    small = N // 4
    shrink = lambda a: a[2::4, 2::4]
    grow = lambda a: nd.zoom(a, N / a.shape[0], order=1)
    cells = nd.gaussian_filter(grow(dome(shrink(metal) > 0.5, 2.2)), 0.22 * S)
    r = 0.2
    lip = lambda d, r: r - np.sqrt(np.maximum(0, r * r - np.clip(r - d, 0, r) ** 2))
    brass = THICK - lip(deep, r) + p.raised + 0.006 * noise(1.6, seed + 1)
    enamel = THICK - 0.13 + 0.17 * cells
    # the wheel leaves the whole face very slightly round, and never quite true
    face = 1.7 * (1 - ((X - 50) ** 2 + (Y - 50) ** 2) / 2500) + 0.05 * noise(16, seed) + 0.012 * noise(6, seed + 2)
    high = np.where(metal > 0.5, brass, enamel) + face - 1.5 * lip(inside, 1.25)
    # steps softer than one dot, or their edges glitter
    on = (whole > 0.5).astype(np.float32)
    high = np.where(on, nd.gaussian_filter(high * on, 1.5) / np.maximum(nd.gaussian_filter(on, 1.5), 1e-3), 0)
    return dict(whole=whole, inside=inside, metal=metal, high=high)


def save(name, p, f):
    os.makedirs(WORK, exist_ok=True)
    at = os.path.join(WORK, name)
    # a colour reaches under its walls, so that no line has a fringe
    near = nd.distance_transform_edt(f["metal"] > 0.6, return_distances=False, return_indices=True)
    colour = p.colour[near[0], near[1]]
    glass = p.glass[near[0], near[1]]
    under = p.under[near[0], near[1]]
    im = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im(colour).save(at + "-colour.png", compress_level=1)
    im(np.stack([f["metal"], glass, nd.gaussian_filter(under, 1.2)], 2)).save(at + "-what.png", compress_level=1)
    np.savez(at + ".npz", high=f["high"].astype(np.float32), inside=f["inside"].astype(np.float32))
    return colour, glass, under


def glance(p, f, maps, size=512):
    """A rough idea of the pin, lit from the upper left."""
    colour, glass, under = maps
    gy, gx = np.gradient(nd.gaussian_filter(f["high"], 1.5) * S)
    uy, ux = np.gradient(under * 6)
    tilt = np.clip(-(gx + gy * 1.6) * 0.28, -0.6, 0.6)
    m = f["metal"][..., None]
    brass = np.array([0.86, 0.67, 0.36]) * (0.86 + tilt)[..., None]
    lit = colour * (1 + np.where(glass > 0.5, np.clip(-(ux + uy) * 0.5, -0.45, 0.6), 0) + tilt * 0.5)[..., None]
    a = f["whole"][..., None]
    out = (lit * (1 - m) + brass * m) * a + np.array([0.86, 0.83, 0.78]) * (1 - a)
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).resize((size, size), Image.LANCZOS)


def make(name, size):
    from pin_drawings import DRAWINGS

    p = Pin()
    DRAWINGS[name](p)
    f = finish(p, sorted(DRAWINGS).index(name) * 10)
    return glance(p, f, save(name, p, f), size)


def main():
    from multiprocessing import get_context

    from pin_drawings import DRAWINGS

    names = [n for n in sys.argv[1:] if n in DRAWINGS] or list(DRAWINGS)
    size = 512 if len(names) > 1 else 1024
    with get_context("fork").Pool(min(6, len(names))) as pool:
        looks = pool.starmap(make, [(n, size) for n in names], chunksize=1)
    across = min(4, len(looks))
    sheet = Image.new("RGB", (across * size, math.ceil(len(looks) / across) * size), (219, 212, 199))
    for i, im in enumerate(looks):
        sheet.paste(im, (i % across * size, i // across * size))
    sheet.save(os.path.join(WORK, "..", "glance.png"))
    print("made", *names)


if __name__ == "__main__":
    main()
