# The covers of the two cushions, after two crafts of Rajasthan, each on a ground that wears its person's colour:
#
#   jaipur    bandhani: cloth tied into hundreds of tiny knots and dyed, so that each leaves a pale ring with a dot of the
#             ground in it. On it gota, gold ribbon folded into petals and sewn on, and a border of it in zigzag (lehariya).
#   jodhpur   shisha: little round mirrors held by a collar of thread, in a wheel of satin stitch and chain stitch, over a
#             small flower block-printed in the ground's own colour; a border of pointed flags like the toran over a door.
#
# All of it is drawn here, in millimetres from the middle of the cushion, with nothing but numpy: which thread lies where,
# how far it stands up, and how it shines. Try it without Blender:  python3 art/kinds/rajasthan.py <folder>
# (that needs Pillow). soft.py lays it on the cushions and puts real mirrors, tassels and pompoms on.
import math

import numpy as np

SIDE = 460.0  # millimetres that a drawing covers
PX = 2048  # (half of that is enough to try something out)


def ink(hex_):
    c = np.array([int(hex_[i : i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


IVORY, MARIGOLD, SAFFRON, MADDER, WINE = map(ink, ("#f2e4c6", "#eda11f", "#dd6a1b", "#b5242c", "#6a1428"))
GOLD, PEACOCK, LEAF, ROSE = map(ink, ("#d6a03c", "#138086", "#5c8a3c", "#d9527e"))


def soft(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


class Cloth:
    """What is sewn, printed and dyed on a cushion's front. `rgb` in linear light; `own` is 1 where a colour is the thread's
    own and 0 where it is the ground's; `tone` how light the ground is there; `high` in millimetres; `rough`."""

    def __init__(self, seed):
        self.r = np.random.default_rng(seed)
        a = (np.arange(PX) + 0.5) / PX * SIDE - SIDE / 2
        # (nobody draws or sews quite straight)
        x, y = np.meshgrid(a.astype(np.float32), a.astype(np.float32))
        self.x, self.y = x + self.wander(46, 0.9), y + self.wander(46, 0.9)
        self.rgb = np.zeros((PX, PX, 3), np.float32)
        self.own, self.high = np.zeros((2, PX, PX), np.float32)
        self.tone, self.rough = np.ones((PX, PX), np.float32), np.full((PX, PX), 0.88, np.float32)
        self.fray = self.wander(1.6, 0.22)  # where one stitch ends a little further out than the next
        self.yarn = self.wander(2.6, 1.0)
        self.mirrors = []  # (x, y, r, colour of its collar)

    def wander(self, size, much):
        """Smooth unevenness, in lumps `size` millimetres across, about -much to much."""
        n = max(4, int(SIDE / size) + 3)
        g = self.r.standard_normal((n, n)).astype(np.float32)
        t = np.linspace(0, n - 1.001, PX)
        i, f = t.astype(int), (t % 1).astype(np.float32)
        f = f * f * (3 - 2 * f)
        g = g[i] * (1 - f[:, None]) + g[i + 1] * f[:, None]
        return (g[:, i] * (1 - f) + g[:, i + 1] * f) * much * 0.6

    # ---- shapes: how far outside of it each place is, in millimetres (less than 0 is in it)
    def polar(self, at=(0, 0)):
        x, y = self.x - at[0], self.y - at[1]
        return np.hypot(x, y), np.arctan2(x, y)  # (0 is up)

    def round_(self, n, at=(0, 0), turn=0.0):
        """One of n alike round a point: how far along it, how far to its side, and which one it is."""
        r, a = self.polar(at)
        k = np.round((a - turn) / (2 * math.pi / n))
        b = a - turn - k * 2 * math.pi / n
        return r * np.cos(b), r * np.sin(b), k.astype(int) % n

    @staticmethod
    def leaf(along, side, a, b, wide, belly=0.5):
        """A petal from a to b, `wide` to each side where it is widest."""
        t = np.clip((along - a) / (b - a), 0, 1)
        p = math.log(0.5) / math.log(belly)
        w = wide * np.clip(np.sin(math.pi * t**p), 0, 1) ** 0.8
        # (past its two ends it is as far away as they are, so that what goes round it is pointed as well)
        return np.where((along > a) & (along < b), np.abs(side) - w, np.hypot(np.minimum(np.abs(along - a), np.abs(along - b)), side))

    # ---- laying something on
    def lay(self, d, colour, up=0.7, thread=None, pitch=1.5, rough=0.55, edge=1.0, much=0.30, where=None):
        """Satin stitch wherever d < 0, `up` millimetres high and round at its edges. `thread` counts millimetres across the
        threads, so that they are seen lying side by side. `colour` is one, or one for each place."""
        if thread is None:
            f = np.zeros_like(d)
        else:
            d = d + self.fray
            f = 0.5 + 0.5 * np.cos((thread + 0.25 * self.yarn) * 2 * math.pi / pitch)
        a = np.clip(0.5 - d / 0.35, 0, 1)
        if where is not None:
            a = a * where
        body = np.sqrt(np.clip(-d / edge, 0, 1))
        shade = (1 - much + much * 1.35 * f) * (0.80 + 0.20 * body) * (1 + 0.05 * self.yarn) if thread is not None else 0.86 + 0.14 * body
        a3 = a[..., None]
        self.rgb = self.rgb * (1 - a3) + np.asarray(colour, np.float32) * shade[..., None] * a3
        self.own = self.own * (1 - a) + a
        self.high = self.high * (1 - a) + (up * body + 0.22 * f * (thread is not None)) * a + 0.0
        self.rough = self.rough * (1 - a) + rough * a

    def chain(self, d, run, colour, wide=1.5, link=5.0):
        """A line of chain stitch along d = 0: loops, each coming out of the one before. `run` is how far along the line."""
        t = (run / link) % 1
        w = wide * (0.62 + 0.38 * np.sin(math.pi * np.clip(t * 1.1, 0, 1)))
        self.lay(np.abs(d) - w, colour, 0.8, thread=run + np.abs(d) * 1.4, pitch=link, much=0.42, edge=1.1)

    def mirror(self, x, y, r, collar=IVORY, wide=3.4):
        """A mirror, and the collar of buttonhole stitch that holds it."""
        d, a = self.polar((x, y))
        self.lay(np.abs(d - r - wide * 0.42) - wide * 0.72, collar, 1.1, thread=a * (r + wide), pitch=max(1.3, 2 * math.pi * (r + wide) / round(2 * math.pi * (r + wide) / 1.6)), edge=1.6, much=0.34)
        self.lay(d - r, ink("#8f969a"), 0.2, rough=0.3)
        self.mirrors.append((x, y, r, tuple(float(c) for c in collar)))

    def knots(self, points, colour=IVORY, size=3.0):
        """Bandhani: each knot kept the dye out in a small ring that is never quite round, with a dot of the ground in it."""
        for (px, py), s in zip(points, self.r.normal(1, 0.10, len(points))):
            px, py = px + self.r.normal(0, 0.35), py + self.r.normal(0, 0.35)
            m = size * 1.9
            i0, i1, j0, j1 = (int(np.clip((v + SIDE / 2) / SIDE * PX, 0, PX)) for v in (py - m, py + m, px - m, px + m))
            if i1 <= i0 or j1 <= j0:
                continue
            q = np.s_[i0:i1, j0:j1]
            x, y = self.x[q] - px, self.y[q] - py
            t = self.r.uniform(0, math.pi / 2)
            u, v = x * math.cos(t) + y * math.sin(t), y * math.cos(t) - x * math.sin(t)
            d = (np.abs(u) ** 2.8 + np.abs(v) ** 2.8) ** (1 / 2.8) / s  # between round and square, as they are
            ring = soft(d, size * 1.08, size * 0.86) * soft(d, size * 0.26, size * 0.44)
            halo = soft(d, size * 1.7, size * 0.9)
            a = ring[..., None] * 0.94
            self.rgb[q] = self.rgb[q] * (1 - a) + colour * a
            self.own[q] = np.maximum(self.own[q] * (1 - ring), ring * 0.94)
            self.tone[q] *= 1 - 0.14 * halo * (1 - ring)
            self.high[q] += 0.9 * soft(d, size * 1.5, 0)  # the cloth keeps a little of the knot


def ringed(r, n, turn=0.0):
    a = np.arange(n) * 2 * math.pi / n + turn
    return np.stack([np.sin(a) * r, np.cos(a) * r], -1)


def along(line, gap):
    """Points every `gap` millimetres along a line."""
    line = np.asarray(line, float)
    far = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    t = np.linspace(0, far[-1], max(2, round(far[-1] / gap) + 1))
    return np.stack([np.interp(t, far, line[:, k]) for k in (0, 1)], -1)


def mango(big, more=0.0, n=60):
    """The outline of a kairi, the mango that Europe calls paisley: a round body that runs out into a tip, curled over to
    one side. `big` from end to end, and `more` millimetres larger all round. Its tip looks up and to the right."""
    t = np.linspace(0, 1, n)
    turn = math.radians(-22) + math.radians(128) * t**1.35
    step = big * 1.02 / n
    spine = np.stack([np.cumsum(np.sin(turn)), np.cumsum(np.cos(turn))], -1) * step - (big * 0.20, big * 0.30)
    r = np.maximum(big * 0.31 * (1 - t) ** 0.95 * (1 + 0.55 * t) + more, 0.4)
    side = np.stack([np.cos(turn), -np.sin(turn)], -1)
    foot = np.linspace(0, math.pi, 24)[1:-1, None]
    way = np.array([math.sin(turn[0]), math.cos(turn[0])])
    under = spine[0] + (side[0] * np.cos(foot) - way * np.sin(foot)) * r[0]
    return np.concatenate([(spine - side * r[:, None]), (spine + side * r[:, None])[::-1], under])


def inside(c, line):
    """How far outside of a closed line each place is."""
    q = np.asarray(line, np.float32)
    lo, hi = q.min(0) - 14, q.max(0) + 14
    d = np.full(c.x.shape, 1e3, np.float32)
    i0, i1, j0, j1 = (int(np.clip((v + SIDE / 2) / SIDE * PX, 0, PX)) for v in (lo[1], hi[1], lo[0], hi[0]))
    s = np.s_[i0:i1, j0:j1]
    x, y = c.x[s], c.y[s]
    near, odd = np.full(x.shape, 1e9, np.float32), np.zeros(x.shape, bool)
    for a, b in zip(q, np.roll(q, -1, 0)):
        e = b - a
        l2 = float(e @ e)
        if l2 < 1e-9:
            continue
        t = np.clip(((x - a[0]) * e[0] + (y - a[1]) * e[1]) / l2, 0, 1)
        near = np.minimum(near, (x - a[0] - t * e[0]) ** 2 + (y - a[1] - t * e[1]) ** 2)
        if a[1] != b[1]:
            odd ^= ((a[1] > y) != (b[1] > y)) & (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])
    d[s] = np.sqrt(near) * np.where(odd, -1, 1)
    return d


def square(c):
    """How far out toward the seam, how far along that side, and which side."""
    ax, ay = np.abs(c.x), np.abs(c.y)
    flat = ay >= ax
    return np.maximum(ax, ay), np.where(flat, c.x, c.y), flat


def jaipur():
    c = Cloth(11)
    # ---- the dye: rings of knots round the flower, and a mango in each corner
    for r, n, col in ((80, 52, MARIGOLD), (90, 58, IVORY)):
        c.knots(ringed(r, n), col)
    scallop = [(math.sin(a) * r, math.cos(a) * r) for a in np.linspace(0, 2 * math.pi, 721) for r in [112 + 13 * abs(math.sin(4 * a))]]
    c.knots(along(scallop, 9.4)[:-1], IVORY)
    c.knots(along([(x * 1.1, y * 1.1) for x, y in scallop], 10.2)[:-1], MARIGOLD, 2.7)
    corners = [(sx, sy) for sx in (-1, 1) for sy in (-1, 1)]
    put = lambda sx, sy, *how: (mango(*how) + (124, 124)) * (sx, sy)
    for sx, sy in corners:
        body = put(sx, sy, 58)
        c.knots(along(np.concatenate([body, body[:1]]), 7.6)[:-1], IVORY, 2.8)
        d = inside(c, put(sx, sy, 58, -7.5))
        c.lay(d - 1.8, WINE, 0.5, thread=c.x + c.y, much=0.2)
        c.lay(d, GOLD, 1.0, thread=(c.x * sx - c.y * sy) * 0.7, pitch=1.9, rough=0.34, edge=2.4)
    # and small ones all over what is left, as close as patience allows
    gap = 10.4
    rows = [((i + (j % 2) / 2) * gap, j * gap * 0.866) for j in range(-19, 20) for i in range(-17, 18)]
    rows = np.array([q for q in rows if max(abs(q[0]), abs(q[1])) < 170])
    r, a = np.hypot(*rows.T), np.arctan2(*rows.T)
    free = r > (112 + 13 * np.abs(np.sin(4 * a))) * 1.1 + 8.5
    for sx, sy in corners:
        o = put(sx, sy, 58, 7.0)
        near = np.array([np.hypot(*(o - q).T).min() for q in rows])
        x, y = rows.T
        odd = np.zeros(len(rows), bool)
        for p, q in zip(o, np.roll(o, -1, 0)):
            if p[1] != q[1]:
                odd ^= ((p[1] > y) != (q[1] > y)) & (x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0])
        free &= ~odd & (near > 1.0)
    c.knots(rows[free], IVORY, 1.75)
    # ---- the border: gold ribbon folded to and fro on a band of wine red
    far, run, _ = square(c)
    c.lay(np.abs(far - 193) - 12.5, WINE, 0.35, thread=far, pitch=1.6, much=0.16, rough=0.7)
    fold = 180.5 * 2 / 15
    t = np.abs(((run / fold + 0.5) % 1) - 0.5) * 2
    zig = (far - 193) - (t - 0.5) * 15.5
    turn = np.where(((run / fold + 0.5) % 1) > 0.5, 1, -1)
    c.lay(np.maximum(np.abs(zig) * 0.62 - 2.7, np.abs(far - 193) - 11), GOLD, 1.1, thread=run * 0.55 + turn * far * 0.8, pitch=1.8, rough=0.32, edge=1.3, much=0.26)
    for at, col in ((179.5, MARIGOLD), (206.5, MARIGOLD)):
        c.lay(np.abs(far - at) - 2.1, col, 1.2, thread=run + far * 0.9, pitch=2.6, edge=1.8, much=0.4)
    c.lay(np.abs(far - 175.6) - 0.9, IVORY, 0.7, thread=run, pitch=2.4, much=0.4)
    # ---- the flower: two rings of gold ribbon petals
    l, s, k = c.round_(16, turn=math.pi / 16)
    d = c.leaf(l, s, 30, 66, 6.8, 0.6)
    c.lay(d - 1.9, WINE, 0.5, thread=l, much=0.2)
    c.lay(d, IVORY, 0.9, thread=l + np.abs(s) * 0.9, pitch=1.7, edge=2.2)
    l, s, k = c.round_(8)
    d = c.leaf(l, s, 14, 72, 14.5, 0.56)
    c.lay(d - 2.2, WINE, 0.6, thread=l, much=0.2)
    c.lay(d, GOLD, 1.5, thread=l * 0.8 + np.abs(s) * 1.0, pitch=2.0, rough=0.30, edge=4.0, much=0.24)
    c.lay(c.leaf(l, s, 26, 58, 4.6, 0.55), MADDER, 1.7, thread=l + np.abs(s) * 0.8, edge=1.8)
    c.lay(np.abs(s) - 0.6, IVORY, 1.8, thread=l, pitch=2.2, where=(l > 30) & (l < 54))
    r, a = c.polar()
    c.lay(r - 21, WINE, 1.2, thread=a * 18)
    # (the middle is a mirror, as in the other one: what the two have in common)
    c.lay(np.abs(r - 18.4) - 1.8, IVORY, 1.6, thread=a * 18.4, pitch=2 * math.pi * 18.4 / 48, much=0.4)
    c.mirror(0, 0, 11.5, MARIGOLD, 4.2)
    return c


def jodhpur():
    c = Cloth(23)
    # ---- the print: a small flower in the ground's own colour, in rows that are shifted by half
    gx, gy = 27.0, 23.5
    row = np.round(c.y / gy)
    x = c.x - (row % 2) * gx / 2
    x, y = x - np.round(x / gx) * gx, c.y - row * gy
    r, a = np.hypot(x, y), np.arctan2(x, y)
    petal = r - 5.4 * (0.62 + 0.38 * np.abs(np.cos(2.5 * a)))
    flower = soft(petal, 0.5, -0.5) * soft(r, 1.0, 1.9)
    stem = soft(np.abs(x - 1.5 * np.sin(y * 0.35)) - 0.6, 0.4, -0.4) * soft(y, -11, -10) * soft(y, -5.0, -6.0)
    dots = soft(np.hypot(np.abs(x) - 10.5, y) - 1.2, 0.5, -0.4)
    worn = 0.75 + 0.25 * np.clip(c.wander(5, 1.0) + 0.6, 0, 1)  # a block never prints quite evenly
    c.tone += 0.62 * np.clip(flower + stem + dots, 0, 1) * worn
    far, run, _ = square(c)
    # ---- the border: pointed flags, one row hanging into the other
    n = 180.0 * 2 / 15
    c.lay(np.abs(far - 193) - 13, MADDER, 0.45, thread=run, pitch=1.6, much=0.24, rough=0.62)
    t = np.abs(((run / n + 0.5) % 1) - 0.5) * 2  # 0 in the middle of a flag
    d = np.maximum((t * n / 2 - (205 - far) * 0.47) * 0.9, np.abs(far - 193) - 12)
    c.lay(d - 1.5, IVORY, 0.6, thread=far, much=0.2)
    which = np.round(run / n).astype(int) % 2
    c.lay(d, np.where(which[..., None] == 0, MARIGOLD, PEACOCK), 1.0, thread=run, pitch=1.6, edge=2.2)
    c.chain(far - 178.6, run, IVORY)
    c.chain(far - 207.2, run, MARIGOLD)
    # ---- in the corners and on the sides: small flowers with a mirror in each
    spots = [(sx * 141, sy * 141, 9.0, 1) for sx in (-1, 1) for sy in (-1, 1)] + [(0, 149, 6.5, 0), (0, -149, 6.5, 0), (149, 0, 6.5, 0), (-149, 0, 6.5, 0)]
    for px, py, big, corner in spots:
        k_ = big / 9.0
        l, s, k = c.round_(8, (px, py), 0 if corner else math.pi / 8)
        near = np.hypot(c.x - px, c.y - py) < 40
        d = c.leaf(l, s, 9 * k_, 28 * k_, 6.2 * k_, 0.6)
        c.lay(d - 1.4, IVORY, 0.6, thread=l, much=0.2, where=near)
        c.lay(d, np.where((k % 2 == 0)[..., None], MADDER if corner else SAFFRON, SAFFRON if corner else ROSE), 1.1, thread=l + np.abs(s) * 0.8, edge=2.0, where=near)
        c.mirror(px, py, big * 0.86, MARIGOLD, 3.2)
    # ---- the wheel
    r, a = c.polar()
    l, s, k = c.round_(24)
    d = c.leaf(l, s, 82, 112, 5.6, 0.42)
    c.lay(d - 1.3, IVORY, 0.6, thread=l, much=0.2)
    c.lay(d, np.where((k % 2 == 0)[..., None], PEACOCK, MARIGOLD), 1.1, thread=l + np.abs(s) * 0.9, edge=2.0)
    tip = c.round_(24)
    c.lay(np.hypot(tip[0] - 117, tip[1]) - 2.3, IVORY, 1.2, thread=tip[1], pitch=1.4, edge=2.0)
    c.lay(np.abs(r - 66) - 19, MADDER, 0.5, thread=a * 66, pitch=1.6, much=0.24, rough=0.62)
    c.chain(r - 85, a * 85, IVORY, link=2 * math.pi * 85 / 104)
    c.chain(r - 47.5, a * 47.5, IVORY, link=2 * math.pi * 47.5 / 58)
    l, s, k = c.round_(12, turn=math.pi / 12)
    c.lay(c.leaf(l, s, 52, 80, 4.0, 0.5), MARIGOLD, 1.0, thread=l + np.abs(s) * 0.8, edge=1.8)
    for i, (px, py) in enumerate(ringed(66, 12)):
        c.mirror(px, py, 8.2, IVORY if i % 2 else MARIGOLD, 3.2)
    c.lay(r - 45, WINE, 0.5, thread=a * 30, pitch=1.7, much=0.2, where=r < 46)
    l, s, k = c.round_(12)
    d = c.leaf(l, s, 17, 44.5, 6.6, 0.62)
    c.lay(d - 1.0, IVORY, 0.7, thread=l, much=0.2)
    c.lay(d, np.where((k % 2 == 0)[..., None], SAFFRON, ROSE), 1.3, thread=l + np.abs(s) * 0.9, edge=2.6)
    c.mirror(0, 0, 14.5, MARIGOLD, 4.6)
    return c


DRAWN = {"jaipur": jaipur, "jodhpur": jodhpur}


def seen(name, worn):
    """The drawing with a light from the upper left, on a ground of this colour, for looking at."""
    c = DRAWN[name]()
    rgb = c.rgb + ink(worn) * c.tone[..., None] * (1 - c.own[..., None])
    gy, gx = np.gradient(c.high, SIDE / PX)
    n = np.stack([-gx, -gy, np.full_like(gx, 2.2)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    to = np.array([-0.5, 0.55, 0.67])
    light = np.clip(n @ (to / np.linalg.norm(to)), 0, 1) / 0.67
    return np.clip(rgb * light[..., None], 0, 1)[::-1] ** (1 / 2.2)


if __name__ == "__main__":
    import os
    import sys
    from concurrent.futures import ThreadPoolExecutor

    from PIL import Image

    PX = 1024
    with ThreadPoolExecutor() as two:
        p = np.concatenate(list(two.map(seen, ("jaipur", "jodhpur"), ("#d8456f", "#2f62b8"))), 1)
    Image.fromarray((p * 255).astype(np.uint8)).save(os.path.join(sys.argv[1], "drawn.png"))
