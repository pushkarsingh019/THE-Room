# What is painted on the two cups, after two crafts of Rajasthan that stand beside the two cushions:
#
#   lotus     Jaipur blue pottery: a white body of ground quartz, painted with a fine brush under a clear glaze. As on the old
#             jars of the Jaipur School of Art (in the Victoria and Albert Museum) the ground is painted and the flowers are
#             left white in it, drawn in cobalt, between borders of petals. The ground is what wears a person's colour.
#   mandana   a kulhad, the clay cup that chai is sold in, painted the way the women of Rajasthan paint their walls and
#             floors: white chalk (khadiya) on red earth (geru), lines beside lines, and the spaces between them filled with
#             strokes (bharat). It was dipped upside down in glaze, and that is what wears the colour.
#
# Both are our own drawings. Everything is in millimetres on the outside of the cup as if it were unrolled: x round it (0 is
# where a handle is), y up its side from the foot, over the lip and a little way down inside. Only numpy is needed. Try it without
# Blender:  python3 art/kinds/painted.py <folder>   (that needs Pillow). ceramics.py lays it on the cups.
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from kinds.rajasthan import ink, soft  # noqa: E402

ROUND = 250.0  # millimetres round a cup, as they are drawn (it is a little less at the foot, and the drawing with it)
FINE = 8  # dots in a millimetre

QUARTZ, COBALT, COPPER, YELLOW = map(ink, ("#f3efe4", "#1d2f86", "#1f9aa6", "#e0a52c"))
GERU, KHADIYA, SMOKE = map(ink, ("#9f5a3b", "#f1e8d8", "#54291c"))


class Side:
    """The side of a cup. `rgb` in linear light; `own` is 1 where a colour is the paint's own and 0 where it is the person's;
    `tone` how light theirs is there; `high` in millimetres; `glaze` is 0 where the clay is bare."""

    def __init__(self, high, seed, ground, glaze=1.0):
        self.r = np.random.default_rng(seed)
        self.tall = high
        self.w, self.h = round(ROUND * FINE), round(high * FINE)
        x, y = np.meshgrid((np.arange(self.w) + 0.5) / FINE, (np.arange(self.h) + 0.5) / FINE)
        # (nobody's hand is quite steady)
        self.x = (x + self.wander(17, 0.55)).astype(np.float32)
        self.y = (y + self.wander(17, 0.45)).astype(np.float32)
        self.rgb = np.ones((self.h, self.w, 3), np.float32) * ground
        self.own, self.tone = np.ones((2, self.h, self.w), np.float32)
        self.high = np.zeros((self.h, self.w), np.float32)
        self.glaze = np.full((self.h, self.w), glaze, np.float32)
        self.wet = self.wander(5.0, 1.0)  # how much paint the brush had in it
        self.hair = self.wander(0.55, 1.0)

    def wander(self, size, much):
        """Smooth unevenness, in lumps `size` millimetres across, about -much to much, that meets itself round the cup."""
        nx, ny = max(3, round(ROUND / size)), int(self.tall / size) + 3
        g = self.r.standard_normal((ny, nx))
        tx, ty = np.arange(self.w) / self.w * nx, np.arange(self.h) / FINE / size
        i, j = tx.astype(int), ty.astype(int)
        f, k = tx - i, ty - j
        f, k = f * f * (3 - 2 * f), (k * k * (3 - 2 * k))[:, None]
        a = g[:, i % nx] * (1 - f) + g[:, (i + 1) % nx] * f
        return ((a[j] * (1 - k) + a[j + 1] * k) * much * 0.6).astype(np.float32)

    def beside(self, x):
        """Millimetres round the cup from x, the short way."""
        return (self.x - x + ROUND / 2) % ROUND - ROUND / 2

    def each(self, n, at=0.0):
        """One of n alike round the cup: how far from the middle of the nearest, and which one that is."""
        wide = ROUND / n
        k = np.floor((self.x - at) / wide + 0.5)
        return self.x - at - k * wide, k.astype(int) % n

    # ---- laying paint on, where d < 0
    def paint(self, d, colour, up=0.05, edge=0.14, thin=0.16, own=1.0):
        """`thin`: how much lighter it is where the brush was nearly dry. It gathers a little along its edges as it dries."""
        a = np.clip(0.5 - (d + 0.10 * self.hair) / (2 * edge), 0, 1)
        rim = np.exp(-(((d + 0.35) / 0.28) ** 2))
        body = 1 + thin * (0.7 * self.wet + 0.3 * self.hair) - 0.5 * thin * rim
        a3 = a[..., None]
        self.rgb = self.rgb * (1 - a3) + np.asarray(colour, np.float32) * body[..., None] * a3
        self.own = self.own * (1 - a) + own * a
        self.high = self.high * (1 - a) + (self.high + up) * a

    def wash(self, d, much, colour, edge=0.3):
        """Thin paint, that lets some of what is under it through: `much` of it, a number or one for each place."""
        a = (np.clip(0.5 - (d + 0.12 * self.hair) / (2 * edge), 0, 1) * np.clip(much + 0.10 * self.wet, 0, 1))[..., None]
        self.rgb = self.rgb * (1 - a) + np.asarray(colour, np.float32) * a

    def left(self, d):
        """A ground painted round something: up to where d < 0 it is the person's own, washed on with a wide brush."""
        a = np.clip(0.5 - (d + 0.10 * self.hair) / 0.3, 0, 1)
        self.own = self.own * (1 - a)
        self.rgb *= (1 - a)[..., None]
        gathers = np.exp(-(((d + 0.5) / 0.45) ** 2))
        self.tone = self.tone * (1 - a) + (1 + 0.10 * self.wet - 0.16 * gathers) * a


# ---- shapes: how far outside of it each place is, in millimetres
def petal(along, side, a, b, wide, belly=0.5, point=0.8):
    """A petal from a to b, `wide` to each side where it is widest."""
    t = np.clip((along - a) / (b - a), 0, 1)
    w = wide * np.clip(np.sin(math.pi * t ** (math.log(0.5) / math.log(belly))), 0, 1) ** point
    return np.where((along > a) & (along < b), (np.abs(side) - w) * 0.92, np.hypot(np.minimum(np.abs(along - a), np.abs(along - b)), side))


def turned(x, y, at, way):
    """Seen from `at`, looking the way `way` (degrees, 0 is up, to the right from there): how far along, how far to the side."""
    a = math.radians(way)
    u, v = x - at[0], y - at[1]
    return u * math.sin(a) + v * math.cos(a), u * math.cos(a) - v * math.sin(a)


def line(x, y, points, wide):
    """A brush drawn through points, `wide` (half its width) a number or one for each point."""
    p = np.asarray(points, float)
    w = np.broadcast_to(wide, len(p)) if np.ndim(wide) == 0 else np.asarray(wide, float)
    d = np.full(x.shape, 1e3, np.float32)
    for a, b, wa, wb in zip(p, p[1:], w, w[1:]):
        e = b - a
        t = np.clip(((x - a[0]) * e[0] + (y - a[1]) * e[1]) / max(e @ e, 1e-9), 0, 1)
        d = np.minimum(d, np.hypot(x - a[0] - t * e[0], y - a[1] - t * e[1]) - (wa + (wb - wa) * t))
    return d


def bow(points, n=9):
    """A smooth line through points."""
    p = np.asarray(points, float)
    p = np.concatenate([2 * p[:1] - p[1:2], p, 2 * p[-1:] - p[-2:-1]])
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for t in np.arange(n) / n:
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return np.array([*out, p[-2]])


# ---------------------------------------------------------------- the cup from Jaipur
def lotus(lip=99.0, tall=114.0, low=22.0, top=77.0):
    """`lip`: where the rim is, along the side; the painted field goes from `low` to `top`."""
    c = Side(tall, 7, QUARTZ)
    n, mid = 6, (low + top) / 2 + 2.0
    step = ROUND / n
    y = c.y
    x, which = c.each(n, step / 2)  # a flower in the middle of each (a handle comes between two)
    g, _ = c.each(n)  # and a spray between them
    x = x - c.r.normal(0, 0.35, n)[which]  # (no two of them are quite the same)
    lean, grown = c.r.normal(0, 0.045, n)[which], c.r.normal(1, 0.025, n)[which]
    ring = lambda d, w=0.36: np.abs(d + 0.35) - w
    band = lambda at, w: np.abs(y - at) - w
    # ---- what stays white in the ground
    r, a = np.hypot(x, y - mid) / grown, np.arctan2(x, y - mid) + lean
    b = a - np.round(a / (math.pi / 4)) * math.pi / 4
    along, side = r * np.cos(b), r * np.sin(b)
    flower = petal(along, side, 2.5, 17.0, 5.3, 0.62, 0.66)
    s = np.abs(g)
    leaves = []
    for at, way, long_, wide in (((0.4, low + 5.5), 58, 15.0, 3.1), ((0.4, low + 14.0), 24, 11.5, 2.3)):
        u, v = turned(s, y, at, way)
        v = v + 0.040 * u * u - 0.36 * u  # (it bends up and over)
        leaves.append((u, v, long_, wide, petal(u, v, 0, long_, wide, 0.44, 0.85)))
    stem = line(g, y, bow([(0, low + 1.0), (0.5, low + 12), (-0.4, mid - 2), (0, top - 21)]), 0.8)
    u, v = turned(g, y, (0, top - 23), 0)
    bud = petal(u, v, 0, 18.5, 4.9, 0.40, 0.8)
    us, vs = turned(s, y, (0.6, top - 22.5), 40)
    vs = vs + 0.030 * us * us - 0.30 * us
    sepal = petal(us, vs, 0, 13.0, 2.4, 0.42)
    drop, rise = petal(top - y, x, -3.5, 5.6, 3.6, 0.45), petal(y - low, x, -3.5, 5.4, 3.8, 0.45)
    white = np.minimum.reduce([flower, stem, bud, sepal, drop, rise, *(l[-1] for l in leaves)])
    c.left(np.maximum(np.maximum(low - y, y - top), 0.45 - white))
    # ---- and what is drawn on it, in cobalt: an outline, and one loaded brush pressed down at the heart and lifted off
    c.paint(ring(flower, 0.40), COBALT)
    c.wash(np.maximum(flower + 0.8, 3.0 - r), np.clip(1.12 - (along - 3.5) / 8.2, 0, 1) * 0.85, COBALT)
    c.paint(petal(along, side, 4.5, 14.2, 0.62, 0.32), COBALT, thin=0.3)
    for sg in (-1, 1):
        q, o = turned(side * sg, along, (0.5, 5.0), 17)
        c.paint(petal(o * 0 + q, o, 0, 7.6, 0.45, 0.3), COBALT, thin=0.3)
    c.paint(r - 4.3, QUARTZ, thin=0)
    c.paint(np.abs(r - 3.9) - 0.48, COBALT)
    c.paint(r - 2.5, YELLOW, up=0.09)
    for u_, v_, long_, wide, e in leaves:
        c.wash(np.maximum(e + 0.5, -v_ - 0.2), 0.75, COPPER)
        c.paint(ring(e, 0.34), COBALT)
        c.paint(petal(u_, v_, 0.5, long_ - 1.8, 0.5, 0.3), COBALT)
    c.paint(np.abs(stem + 0.8) - 0.44, COBALT)
    c.wash(sepal + 0.5, 0.75, COPPER)
    c.paint(ring(sepal, 0.34), COBALT)
    c.paint(bud, QUARTZ, thin=0, up=0)
    c.wash(bud + 0.8, np.clip(1.1 - u / 11, 0, 1) * 0.85, COBALT)
    c.paint(ring(bud, 0.40), COBALT)
    c.paint(petal(u, v, 1.0, 15.5, 0.65, 0.3), COBALT)
    for e in (drop, rise):
        c.wash(np.maximum(e + 1.9, np.maximum(low - y, y - top)), 0.9, COPPER)
        c.paint(np.maximum(ring(e, 0.34), np.maximum(low - y, y - top)), COBALT)
    # ---- the borders: petals side by side, between lines. The upper one stands on the ground's colour as well
    m, end = 18, lip - 5.0
    q, _ = c.each(m, ROUND / m / 2)
    tip = petal(y, q, top - 1.0, end + 0.4, 5.3, 0.36, 0.62)
    c.left(np.maximum(np.maximum(top + 2.2 - y, y - end), 0.45 - tip))
    c.paint(np.maximum(ring(tip, 0.36), top + 1.8 - y), COBALT)
    c.wash(np.maximum(petal(y, q, top + 1.6, end - 4.6, 2.5, 0.36), top + 2.6 - y), 0.95, COBALT)
    c.paint(band(top + 1.5, 0.55), COBALT)
    c.paint(band(end + 0.9, 0.42), COBALT)
    c.paint(band(low - 1.4, 0.55), COBALT)
    leaf = petal(low - 2.0 - y, q, -3.0, 8.8, 5.0, 0.36, 0.62)
    c.wash(np.maximum(leaf + 0.8, y - low + 1.9), np.clip(1.15 - (low - 2 - y) / 10, 0, 1), COBALT)
    c.paint(np.maximum(ring(leaf, 0.36), y - low + 1.9), COBALT)
    c.paint(band(low - 13.2, 0.42), COBALT)
    c.paint(band(low - 15.4, 1.1), COPPER, thin=0.3)
    # the lip, and a border just inside it
    c.paint(band(lip - 0.2, 1.8), COBALT, thin=0.26)
    q, _ = c.each(30)
    c.paint(np.hypot(q, y - lip - 5.8) - 1.2, COBALT, thin=0.3)
    c.paint(band(lip + 9.0, 0.45), COBALT)
    return c


# ---------------------------------------------------------------- the kulhad
def mandana(lip=97.0, tall=112.0, low=11.0, dip=58.0):
    """`dip`: how far down it was dipped in the glaze."""
    c = Side(tall, 19, GERU, 0.0)
    y = c.y
    # ---- the glaze: it stops where the potter's hand stopped, and ran a little here and there
    edge = dip + c.wander(34, 1.5) + c.wander(9, 0.35)
    for at, wide, far in ((21, 6.0, 2.4), (88, 9.0, 1.6), (131, 5.5, 2.8), (187, 7.5, 2.0), (229, 5.5, 1.4)):
        edge = edge - far * np.exp(-((c.beside(at) / wide) ** 2))
    c.left(edge - y)
    c.glaze = soft(y - edge, -0.1, 0.25)
    roll = np.exp(-(((y - edge - 1.0) / 0.9) ** 2)) * c.glaze
    c.tone *= 1 - 0.20 * roll
    c.high += 0.32 * c.glaze + 0.22 * roll
    # ---- the chalk: squares standing on a corner, one inside the other, and the spaces between them filled
    chalk = lambda d, up=0.11: c.paint(d, KHADIYA, up=up, edge=0.2, thin=0.20)
    top = dip - 6.0
    n = 8
    wide, tall_ = ROUND / n, top - low - 3.0
    mid = (top + low) / 2
    x, _ = c.each(n)
    slope = tall_ / wide
    size = 1 / math.hypot(1, slope)
    # how far from the outline of the square, inward
    into = lambda x: (tall_ / 2 - np.abs(y - mid) - np.abs(x) * slope) * size
    d = into(x)
    chalk(np.abs(d - 0.2) - 1.05)
    chalk(np.abs(d - 3.6) - 0.42)
    # strokes across, from one line to the next
    run = (np.abs(x) - np.abs(y - mid) * slope) * size + 0.5 * c.wander(8, 0.5)
    chalk(np.maximum(np.abs((run / 2.3 + 0.5) % 1 - 0.5) * 2.3 - 0.34, np.maximum(1.0 - d, d - 3.4)))
    # a flower of four petals in the middle, with a dot in each corner
    chalk(np.hypot(x, y - mid) - 1.5)
    for way in (45, 135, 225, 315):
        u, v = turned(x, y, (0, mid), way)
        chalk(petal(u, v, 2.3, 7.8, 1.75, 0.6))
    for way, far in ((0, 7.0), (90, 6.2), (180, 7.0), (270, 6.2)):
        u, v = turned(x, y, (0, mid), way)
        chalk(np.hypot(u - far, v) - 0.75)
    # between the squares: a solid triangle standing on the lower line, and one hanging from the upper
    g, _ = c.each(n, wide / 2)
    for s, base in ((1, low), (-1, top)):
        e = (y - base) * s
        out = (tall_ / 2 - e - np.abs(g) * slope) * size
        chalk(np.maximum(-(out - 4.2), -e - 0.2))
        inner = np.maximum(-(out - 6.6), -(e - 1.6))
        c.paint(inner, GERU, up=-0.11, edge=0.2, thin=0.1)
        chalk(np.hypot(g, e - 3.7) - 0.85)
    # ---- lines round it, the thumb's dots, and dots on the glaze
    chalk(np.abs(y - top - 0.4) - 1.0)
    chalk(np.abs(y - low + 0.4) - 1.0)
    chalk(np.abs(y - top - 3.0) - 0.40)
    q, _ = c.each(40)
    chalk(np.hypot(q, y - low + 4.2) - 1.0)
    q, _ = c.each(32)
    chalk(np.hypot(q, y - lip + 12.0) - 1.25, 0.16)
    chalk(np.abs(y - lip + 8.6) - 0.42, 0.14)
    chalk(np.abs(y - lip + 15.4) - 0.42, 0.14)
    return c


DRAWN = {"lotus": lotus, "mandana": mandana}


def seen(c, worn):
    """The drawing on a ground of this colour, for looking at."""
    p = c.rgb + np.asarray(worn) * (c.tone * (1 - c.own))[..., None]
    return np.clip(p, 0, 1)[::-1] ** (1 / 2.2)


def cloth(hex_):
    """A person's colour as the room lays it on (the same as cloth() in src/client/lifelike/run.ts)."""
    v = np.array([int(hex_[i : i + 2], 16) / 255 for i in (1, 3, 5)]) ** 2.2
    grey = v @ (0.2126, 0.7152, 0.0722)
    return np.minimum(0.85, (grey + (v - grey) * 0.62) * min(1.5, max(0.55, 0.2 / max(0.03, grey))) + 0.012)


if __name__ == "__main__":
    from PIL import Image

    both = [lotus(), mandana()]
    save = lambda p, name: Image.fromarray((p * 255 + 0.5).astype(np.uint8)).save(os.path.join(sys.argv[1], name))
    tall = max(c.h for c in both)
    fit = lambda p: np.concatenate([np.ones((tall - p.shape[0], *p.shape[1:])), p])
    save(np.concatenate([fit(seen(c, cloth(w))) for c, w in zip(both, ("#ff4d8d", "#2d7ff9"))]), "cups.png")
    # and as small as they are in the room, in every colour there is
    small = []
    for c in both:
        rows = [Image.fromarray((seen(c, cloth(w)) * 255).astype(np.uint8)).crop((0, 0, c.w // 2, c.h)).resize((125, round(c.h / FINE)), Image.LANCZOS) for w in ("#ff4d8d", "#2d7ff9", "#16c172", "#c45cff", "#ffb000", "#6c4cf5")]
        small.append(np.concatenate([np.asarray(r) / 255 for r in rows], 1))
    save(np.concatenate(small), "small.png")
