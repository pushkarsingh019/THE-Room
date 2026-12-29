# Paper and wood: a stack of books, a framed picture, a small shelf.
import inspect

from forms import _uv
from kinds.stuff import *  # noqa: F403 (and forms, craft, Mat)
from nodes import S

BLUE, INK = (0.105, 0.165, 0.215), (0.045, 0.055, 0.062)
SPRUCE = (0.075, 0.105, 0.062)


# ---- drawing: what is stamped on a book, printed on paper, written with a pencil ------------------------------------
def _arc(cx, cy, rx, ry, a0, a1, n=14):
    return [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]


def _bowl(x, r, y0, y1):
    """The round part of a B, a D or a P: out from the stem at the top, round, and back at the bottom."""
    return [(x, y1), *_arc(r - (y1 - y0) / 2 if r > (y1 - y0) / 2 + x else x, (y0 + y1) / 2, min((y1 - y0) / 2, r - x), (y1 - y0) / 2, 90, -90), (x, y0)]


def _alphabet():
    """Our own capitals, so that no foundry's are needed: each a width, its strokes, and where it has serifs."""
    s = [tuple(p) for p in curve([(0.55, 0.80), (0.44, 0.96), (0.25, 0.99), (0.08, 0.80), (0.20, 0.60), (0.42, 0.45), (0.56, 0.25), (0.40, 0.03), (0.17, 0.02), (0.04, 0.20)], fine=5)]
    return {
        "A": (0.84, [[(0.0, 0), (0.40, 1)], [(0.40, 1), (0.84, 0)], [(0.13, 0.33), (0.69, 0.33)]], [(0.0, 0), (0.84, 0)]),
        "B": (0.62, [[(0.1, 0), (0.1, 1)], _bowl(0.1, 0.52, 0.53, 1), _bowl(0.1, 0.60, 0, 0.53)], [(0.1, 0), (0.1, 1)]),
        "C": (0.80, [_arc(0.48, 0.5, 0.45, 0.5, 48, 312, 22)], []),
        "D": (0.86, [[(0.1, 0), (0.1, 1)], _bowl(0.1, 0.84, 0, 1)], [(0.1, 0), (0.1, 1)]),
        "E": (0.58, [[(0.1, 0), (0.1, 1)], [(0.1, 1), (0.54, 1), (0.54, 0.86)], [(0.1, 0.53), (0.44, 0.53)], [(0.1, 0), (0.57, 0), (0.57, 0.15)]], [(0.1, 0), (0.1, 1)]),
        "F": (0.54, [[(0.1, 0), (0.1, 1)], [(0.1, 1), (0.54, 1), (0.54, 0.86)], [(0.1, 0.50), (0.44, 0.50)]], [(0.1, 0), (0.1, 1)]),
        "G": (0.86, [_arc(0.48, 0.5, 0.45, 0.5, 48, 305, 22), [(0.78, 0.04), (0.78, 0.42)]], [(0.78, 0.42)]),
        "H": (0.86, [[(0.1, 0), (0.1, 1)], [(0.76, 0), (0.76, 1)], [(0.1, 0.52), (0.76, 0.52)]], [(0.1, 0), (0.1, 1), (0.76, 0), (0.76, 1)]),
        "I": (0.20, [[(0.1, 0), (0.1, 1)]], [(0.1, 0), (0.1, 1)]),
        "K": (0.74, [[(0.1, 0), (0.1, 1)], [(0.64, 1), (0.13, 0.46)], [(0.27, 0.60), (0.72, 0)]], [(0.1, 0), (0.1, 1), (0.64, 1), (0.72, 0)]),
        "L": (0.56, [[(0.1, 0), (0.1, 1)], [(0.1, 0), (0.55, 0), (0.55, 0.16)]], [(0.1, 0), (0.1, 1)]),
        "M": (1.02, [[(0.12, 0), (0.17, 1)], [(0.17, 1), (0.51, 0.06)], [(0.51, 0.06), (0.84, 1)], [(0.84, 1), (0.91, 0)]], [(0.12, 0), (0.91, 0)]),
        "N": (0.90, [[(0.12, 0), (0.12, 1)], [(0.12, 1), (0.78, 0)], [(0.78, 0), (0.78, 1)]], [(0.12, 0), (0.78, 1)]),
        "O": (0.96, [_arc(0.48, 0.5, 0.46, 0.5, 0, 360, 30)], []),
        "P": (0.60, [[(0.1, 0), (0.1, 1)], _bowl(0.1, 0.58, 0.44, 1)], [(0.1, 0), (0.1, 1)]),
        "R": (0.72, [[(0.1, 0), (0.1, 1)], _bowl(0.1, 0.55, 0.48, 1), [(0.33, 0.48), (0.72, 0)]], [(0.1, 0), (0.1, 1), (0.72, 0)]),
        "S": (0.60, [s], []),
        "T": (0.74, [[(0.37, 0), (0.37, 1)], [(0.02, 0.86), (0.03, 1), (0.71, 1), (0.72, 0.86)]], [(0.37, 0)]),
        "U": (0.82, [[(0.1, 1), (0.1, 0.33), *_arc(0.41, 0.33, 0.31, 0.33, 180, 360, 12), (0.72, 1)]], [(0.1, 1), (0.72, 1)]),
        "W": (1.18, [[(0.0, 1), (0.31, 0)], [(0.31, 0), (0.59, 1)], [(0.59, 1), (0.88, 0)], [(0.88, 0), (1.17, 1)]], [(0.0, 1), (1.17, 1)]),
        "Y": (0.76, [[(0.0, 1), (0.37, 0.48)], [(0.74, 1), (0.37, 0.48)], [(0.37, 0.48), (0.37, 0)]], [(0.0, 1), (0.74, 1), (0.37, 0)]),
        " ": (0.42, [], []),
    }


class Plate:
    """Something drawn, 0..1 at each point, measured in millimetres from its middle: `w` across, `h` high."""

    def __init__(self, w, h, fine=16):
        self.w, self.h, self.fine = w, h, fine
        self.a = np.zeros((round(h * fine), round(w * fine)), dtype=np.float32)

    def line(self, pts, wide):
        """A stroke `wide` millimetres wide, or as wide as wide(direction) says, as a broad pen makes it."""
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            r = (wide(math.atan2(y1 - y0, x1 - x0)) if callable(wide) else wide) / 2
            f, m = self.fine, r + 0.2
            lo = [max(0, int((min(a, b) - m + s / 2) * f)) for a, b, s in ((x0, x1, self.w), (y0, y1, self.h))]
            hi = [max(0, int((max(a, b) + m + s / 2) * f) + 1) for a, b, s in ((x0, x1, self.w), (y0, y1, self.h))]
            part = self.a[lo[1] : hi[1], lo[0] : hi[0]]
            if not part.size:
                continue
            y, x = np.mgrid[lo[1] : lo[1] + part.shape[0], lo[0] : lo[0] + part.shape[1]].astype(np.float32)
            x, y = (x + 0.5) / f - self.w / 2 - x0, (y + 0.5) / f - self.h / 2 - y0
            dx, dy = x1 - x0, y1 - y0
            t = np.clip((x * dx + y * dy) / max(dx * dx + dy * dy, 1e-9), 0, 1)
            np.maximum(part, np.clip(0.5 + (r - np.hypot(x - t * dx, y - t * dy)) * f, 0, 1), out=part)
        return self

    def dot(self, x, y, r):
        return self.line([(x, y), (x, y)], 2 * r)

    def words(self, text, x, y, high, apart=0.24, weight=1.0):
        """A line of capitals with its middle at x, y."""
        abc = _alphabet()
        long = sum(abc[c][0] + apart for c in text) - apart
        x -= long * high / 2
        y -= high / 2
        nib = lambda a: high * weight * (0.060 + 0.105 * abs(math.sin(a - 0.33)))
        for c in text:
            wide, strokes, serifs = abc[c]
            for s in strokes:
                self.line([(x + px * high, y + py * high) for px, py in s], nib)
            for px, py in serifs:
                self.line([(x + (px - 0.13) * high, y + py * high), (x + (px + 0.13) * high, y + py * high)], high * weight * 0.065)
            x += (wide + apart) * high
        return self

    def sun(self, x, y, r, rays=16, wide=0.35):
        """The ornament all of them share: a small sun, half its rays short."""
        self.line(_arc(x, y, r, r, 0, 360, 40), wide)
        for k in range(rays):
            a = 2 * math.pi * k / rays
            out = r * (2.05 if k % 2 else 1.65)
            self.line([(x + math.cos(a) * r * 1.35, y + math.sin(a) * r * 1.35), (x + math.cos(a) * out, y + math.sin(a) * out)], wide)
        return self


def drawn(name, draw, *what, **how):
    """The path of a picture that draw(*what, **how) works out as an array (rows from the bottom up; grey, or red green
    blue), kept until the drawing changes."""
    code = "".join(inspect.getsource(f) for f in (draw, Plate, _alphabet, _cloud, _chance))
    key = hashlib.sha1((code + repr(what) + repr(how)).encode()).hexdigest()[:12]
    path = os.path.join(KEEP, f"{name}-{key}.png")
    if not os.path.exists(path):
        a = np.asarray(draw(*what, **how), dtype=np.float32)
        if a.ndim == 2:
            a = np.repeat(a[..., None], 3, 2)
        img = bpy.data.images.new(name, a.shape[1], a.shape[0])
        img.pixels.foreach_set(np.concatenate([a, np.ones((*a.shape[:2], 1), dtype=np.float32)], 2).ravel())
        os.makedirs(KEEP, exist_ok=True)
        img.filepath_raw, img.file_format = path, "PNG"
        img.save()
        bpy.data.images.remove(img)
    return path


def printed(m, path, w, h, x=0.0, y=0.0):
    """A drawing `w` by `h` metres, with its middle at x, y of the UV map (which is in metres). Nothing outside it."""
    s = m.scan(path, "mask", m.at("UV", scale=(1 / w, 1 / h, 1), move=(0.5 - x / w, 0.5 - y / h, 0)), box=False)
    s.socket.node.extension = "CLIP"
    return m.grey(s)


# ---- books ----------------------------------------------------------------------------------------------------------
# A book lies on its back cover with its spine toward us: x runs from its head (left) to its tail, y from the spine to the
# fore-edge, z through it, and its middle is the origin. On the outside of a cover the UV map is (x, how far round from the
# middle of the spine), in metres, so that whatever is stamped on it can be measured out with a ruler.
def _nz(x, y, z, seed):
    return mathutils.noise.noise(Vector((x, y, z + seed * 9.7)))


def _spine(L, W, bulge, seed, lean=0.0, bow=0.0004, knock=1.0):
    """How a book has given way with use: a rule that moves a point of a new one."""
    mathutils.noise.seed_set(seed + 1)
    kick = [(mathutils.noise.random_unit_vector(), 0.4 + 0.6 * mathutils.noise.random()) for _ in range(4)]

    def give(x, y, z):
        ax, sx, sz = abs(x), 1 if x > 0 else -1, 1 if z > 0 else -1
        # a corner of a board is a little round, and has been dropped on
        r = 0.0026
        dx, dy = ax - (L / 2 - r), y - (W / 2 - r)
        if dx > 0 and dy > 0:
            f = max(dx, dy) / math.hypot(dx, dy)
            x, y = sx * (L / 2 - r + dx * f), W / 2 - r + dy * f
        near = max(0.0, 1 - math.hypot(L / 2 - ax, W / 2 - y) / 0.013) ** 2
        if near:
            way, hard = kick[(0 if x > 0 else 1) + (0 if z > 0 else 2)]
            x -= sx * near * 0.0017 * hard * knock
            y -= near * 0.0014 * hard * knock * (1 + way.x)
            z += near * 0.0010 * way.z * hard * knock
        # the cloth at the head and the tail of the spine has sunk in
        back = max(0.0, 1 - (y + W / 2) / (bulge + 0.004))
        end = max(0.0, 1 - (L / 2 - ax) / 0.009) ** 2
        x -= sx * back * end * 0.0013 * (1 + _nz(z * 160, sx, 0, seed))
        y += back * end * 0.0009
        # the boards have drawn toward the pages, and nothing is flat
        z -= sz * bow * max(0.0, 2 * y / W) ** 2 + sz * bow * 0.6 * (2 * x / L) ** 2
        z += 0.0003 * _nz(x * 13, y * 13, 0, seed) + 0.0002 * _nz(x * 31, y * 31, 0, seed)
        return x + 0.0002 * _nz(x * 30, y * 30, 5, seed), y + lean * z, z

    return give


def _between(a, b):
    """Triangles that close the gap between two lines of points (where they are, and their numbers) that run side by side."""
    f, i, j = [], 0, 0
    while i < len(a) - 1 or j < len(b) - 1:
        far = lambda p, q: math.hypot(p[0][0] - q[0][0], p[0][1] - q[0][1])
        if j == len(b) - 1 or (i < len(a) - 1 and far(a[i + 1], b[j]) <= far(a[i], b[j + 1])):
            f.append((a[i][1], a[i + 1][1], b[j][1]))
            i += 1
        else:
            f.append((a[i][1], b[j + 1][1], b[j][1]))
            j += 1
    return f


def _cover_mesh(name, outer, inner, uvs, xs, inset, give, mat):
    """What is round the leaves: its outline [(y, z), …] from the front edge over the top, round the spine and back
    underneath, and the same on the inside, drawn along x. `inset` is how far each row is drawn in, to round the ends off."""
    ring = outer + inner
    n = len(ring)
    inward = []
    for i in range(n):
        ty, tz = ring[(i + 1) % n][0] - ring[i - 1][0], ring[(i + 1) % n][1] - ring[i - 1][1]
        k = math.hypot(ty, tz) or 1
        inward.append((-tz / k, ty / k))
    v, uv = [], []
    for x, d in zip(xs, inset):
        for (y, z), (a, b), (s, off) in zip(ring, inward, uvs):
            v.append(give(x, y + a * d, z + b * d))
            uv.append((x + off, s))
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(len(xs) - 1) for i in range(n)]
    a, b = [(q, i) for i, q in enumerate(outer)], [(q, len(outer) + i) for i, q in enumerate(inner)]
    end, last = _between(a, b[::-1]), (len(xs) - 1) * n
    f += [q[::-1] for q in end] + [tuple(last + i for i in q) for q in end]
    o = _uv(add(name, v, f, mat, True), uv)
    o.data.set_sharp_from_angle(angle=math.radians(50))
    return o


def _rows(L, r=0.0005, steps=(0.0015, 0.003, 0.006, 0.011, 0.022), middle_=5):
    """Where along x a book is cut into rows: close together at its ends, where it is worn. With how far each is drawn in."""
    d = [0.0, r * 0.3, r, *steps]
    inner = L / 2 - d[-1]
    xs = [-(L / 2 - k) for k in d] + [-inner + 2 * inner * k / middle_ for k in range(1, middle_)] + [L / 2 - k for k in reversed(d)]
    return xs, [r - math.sqrt(max(0.0, r * r - max(0.0, r - (L / 2 - abs(x))) ** 2)) for x in xs]


def hard_case(name, L, W, T, bulge, give, mat, board=0.0026, gape=0.0):
    """The cover of a bound book: two boards and a round spine in one piece of cloth, with a groove where they hinge.
    `gape` is how far its front stands open, in metres: a book that has been read does not quite close."""
    h, e = T / 2, 0.0008
    ys = -W / 2 + bulge  # where the round of the spine begins
    yb = ys + 0.0085  # where the board begins
    top = [(W / 2, h - board / 2), (W / 2, h - e), (W / 2 - 0.3 * e, h - 0.3 * e), (W / 2 - e, h)]
    top += [(W / 2 - d, h) for d in (0.003, 0.006, 0.011, 0.022)]
    top += [(W / 2 - 0.022 + (yb + e - W / 2 + 0.022) * k / 4, h) for k in range(1, 5)]
    top += [(yb + 0.0001, h - 0.4 * e), (yb - 0.0008, h - 0.0011), (yb - 0.0022, h - 0.0018), (yb - 0.0038, h - 0.0019), (yb - 0.0054, h - 0.0012), (yb - 0.0068, h - 0.0002), (ys + 0.0004, h + 0.0004)]
    top += [(ys - bulge * math.sin(a) ** 0.9, (h + 0.0005) * math.cos(a) ** 0.8) for a in (math.pi / 2 * k / 9 for k in range(1, 9))]
    outer = top + [(-W / 2, 0.0)] + [(y, -z) for y, z in reversed(top)]
    t = 0.0012
    inn = [(W / 2, h - board + 0.0003), (W / 2 - 0.0004, h - board), (yb, h - board), (ys + 0.001, h - board)]
    inn += [(ys + t - bulge * math.sin(a) ** 0.9, (h - board) * math.cos(a) ** 0.8) for a in (math.pi / 2 * k / 4 for k in range(1, 4))]
    inner = [(y, -z) for y, z in inn] + [(-W / 2 + t, 0.0)] + list(reversed(inn))
    run, mid = [0.0], len(top)
    for a, b in zip(outer, outer[1:]):
        run.append(run[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    uvs = [(run[mid] - s, 0.0) for s in run] + [(-(y + W), 0.31) for y, z in inner]
    xs, inset = _rows(L)
    lifted = lambda x, y, z: give(x, y, z + (gape * max(0.0, (y + W / 2) / W) ** 1.6 if z > h - board - 0.0004 else 0.0))
    return _cover_mesh(name, outer, inner, uvs, xs, inset, lifted, mat)


def soft_case(name, L, W, T, give, mat, thick=0.0004):
    """The cover of a paperback: one piece of card round the pages, with a nearly square spine."""
    h, e = T / 2, 0.0007
    top = [(W / 2, h - thick / 2), (W / 2 - 0.0001, h)] + [(W / 2 - d, h) for d in (0.002, 0.005, 0.011, 0.022)]
    top += [(W / 2 - 0.022 + (-W / 2 + 0.009 - W / 2 + 0.022) * k / 4, h) for k in range(1, 5)]
    top += [(-W / 2 + 0.0072, h - 0.00025), (-W / 2 + 0.0055, h), (-W / 2 + 0.003, h), (-W / 2 + e, h), (-W / 2 + 0.25 * e, h - 0.25 * e), (-W / 2, h - e)]
    top += [(-W / 2 + 0.0005 * math.sin(math.pi * k / 10) ** 2, h - e - (h - e) * k / 5) for k in range(1, 5)]
    outer = top + [(-W / 2 + 0.0005, 0.0)] + [(y, -z) for y, z in reversed(top)]
    inn = [(W / 2 - 0.0001, h - thick), (-W / 2 + 0.003, h - thick), (-W / 2 + 0.0010, h - thick)]
    inner = [(y, -z) for y, z in inn] + list(reversed(inn))
    run, mid = [0.0], len(top)
    for a, b in zip(outer, outer[1:]):
        run.append(run[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    uvs = [(run[mid] - s, 0.0) for s in run] + [(-(y + W), 0.31) for y, z in inner]
    xs, inset = _rows(L, 0.00015)
    return _cover_mesh(name, outer, inner, uvs, xs, inset, give, mat)


def pages(name, L, y0, y1, T, bulge, give, mat, seed=0, deckle=0.0):
    """The leaves, as one block: round at the back and hollow at the front, as the spine has pulled them. With `deckle`
    metres the leaves are uncut, and no two reach equally far. UV: (along the leaf, through the block), in metres."""
    h, hollow = T / 2, bulge * 0.62
    rows = max(8, round(T / 0.00040)) if deckle else 8
    front = [(y1 - hollow * (1 - (2 * k / rows - 1) ** 2), -h + T * k / rows) for k in range(rows + 1)]
    round_ = [(y0 + bulge - bulge * math.cos(a), h * math.sin(a)) for a in (math.pi / 2 * (1 - k / 5) for k in range(11))] if bulge else [(y0, h), (y0, -h)]
    flat = lambda z: [(y1 + (y0 + bulge - y1) * k / 5, z) for k in range(1, 5)]
    ring = front + flat(h) + round_ + list(reversed(flat(-h)))
    n = len(ring)
    long = 44 if deckle else 16
    each = [(_nz(k * 0.83, 1.7, 0, seed) + 0.8 * _nz(k * 0.21, 8.1, 0, seed)) for k in range(rows + 1)]
    # they have been damp and dry again, and lie in waves
    lie = lambda x, y, z: give(x, y, z + (0.0011 * _nz(x * 15, y * 11, 2, seed) + 0.0006 * _nz(x * 34, y * 20, 6, seed)) * (1 - (z / h) ** 2))
    v, uv, f = [], [], []
    for j in range(long + 1):
        x = -L / 2 + L * j / long
        for i, (y, z) in enumerate(ring):
            dy = 0.0
            if deckle and i <= rows:
                dy = deckle * (0.75 * each[i] + 0.75 * _nz(x * 55, i * 0.71, 3, seed) + 0.3 * _nz(x * 190, i * 1.3, 9, seed)) - deckle * 0.4
            v.append(lie(x, y + dy, z))
            uv.append((x + 0.8 * y, z))
    f = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(long) for i in range(n)]
    # the ends, where one looks at the leaves from above or below
    for end in (0, long):
        first, x, wide, high = len(v), -L / 2 + L * end / long, 8, 12
        for k in range(high + 1):
            z = -h + T * k / high
            a, b = y0 + bulge - bulge * math.sqrt(max(0.0, 1 - (z / h) ** 2)), y1 - hollow * (1 - (z / h) ** 2) - deckle * 0.4
            for i in range(wide + 1):
                y = a + (b - a) * i / wide
                v.append(lie(x, y, z))
                uv.append((0.8 * y + x, z))
        q = [(first + k * (wide + 1) + i, first + k * (wide + 1) + i + 1, first + (k + 1) * (wide + 1) + i + 1, first + (k + 1) * (wide + 1) + i) for k in range(high) for i in range(wide)]
        f += q if end else [c[::-1] for c in q]
    o = _uv(add(name, v, f, mat, True), uv)
    o.data.set_sharp_from_angle(angle=math.radians(40))
    return o


def leaves(name, tint, age=0.5, gaps=1.0):
    """The edges of a few hundred leaves: some stand out and catch the light, some have come apart from the next one."""
    m = Mat(name)
    n = lambda along, across, detail=2.0, move=0.0: m.noise(m.at("UV", scale=(along, across, 1), move=(move, move * 3, 0)), 1.0, detail, 0.6)
    fine, few, thick = n(9, 5200), n(5, 1700, 2, 1.3), n(3, 520, 3, 2.7)
    open_ = m.step(n(13, 1500, 1, 4.1), 0.635, 0.70) * m.step(n(6, 260, 1, 7.7), 0.44, 0.60) * gaps
    line = fine * 0.45 + few * 0.35 + thick * 0.20
    light, dark_ = tuple(min(1, c * 1.10) for c in tint), (tint[0] * 0.70, tint[1] * 0.63, tint[2] * 0.54)
    colour = m.mix(m.step(line, 0.33, 0.60), dark_, light)
    o = m.at()
    # brown where the air has got at them, grey where dust has lain, and a few spots
    colour = m.mix(age * m.step(m.noise(o, 17, 4, 0.6), 0.35, 0.75) * 0.55, colour, m.mix(1.0, colour, (0.86, 0.72, 0.52), "MULTIPLY"))
    spots = m.step(m.cells(o, 210), 0.20, 0.07) * m.step(m.noise(o, 45, 2), 0.58, 0.68)
    colour = m.mix(spots * 0.4 * age, colour, (0.33, 0.19, 0.085))
    colour = m.mix(open_ * 0.85, colour, (0.12, 0.075, 0.04))
    colour = m.mix(m.corner(0.006) * 0.45, colour, (0.20, 0.13, 0.07))
    return m.out(base=colour, rough=0.92, spec=0.15, height=[(line, 0.00045), (1.0 - open_, 0.0004), (m.noise(o, 60, 3), 0.0004)])


def bookcloth(name, tint, size, art=None, gilt=1.0, cover=None, fade=0.5, move=0.0, coarse=0.17):
    """Cloth over board. `art` is what is stamped on the spine, `cover` on the front; in gold leaf, or with gilt=0 in ink.
    `fade` is what the sun has done to its spine, `coarse` how many metres the scan of the weave covers."""
    L, W, T = size
    m = Mat(name)
    p = m.at("UV", scale=1 / coarse, move=(move, move * 1.7, 0))
    d = m.scan("rough_linen", at=p, box=False)
    o = m.at()
    x, s = m.at("UV").part(0), m.at("UV").part(1)
    spine = m.step(m.sum("ABSOLUTE", s), T * 0.74, T * 0.56)
    pale = tuple(min(1, 0.62 * c + 0.38 * (0.32 * sum(tint) + 0.05) + 0.02) for c in tint)
    colour = m.mix(fade * spine * m.step(m.noise(o, 14, 4), 0.2, 0.6), tint, pale)
    colour = m.mix(1.0, colour, m.mix(m.noise(o, 11, 4, 0.62), (0.86, 0.86, 0.87), (1.10, 1.09, 1.07)), "MULTIPLY")
    weave = m.grey(m.scan("rough_linen", "Displacement", p, box=False))
    colour = colour * (m.grey(d) * (2.0 / middle(d.image)) - 1.0) * m.step(weave, 0.15, 0.75, 0.80, 1.16)
    # hands: darker and smoother along the hinge and the front edge, a ring or two of nothing in particular
    hand = m.step(m.noise(o, 26, 4, 0.65), 0.46, 0.70)
    colour = m.mix(0.16 * hand, colour, m.mix(1.0, colour, (0.62, 0.55, 0.47), "MULTIPLY"))
    # and through at the corners of the boards, where it has been dropped and pushed into bags
    near = m.sum("SQRT", m.sum("MAXIMUM", L / 2 - 0.002 - m.sum("ABSOLUTE", x), 0.0) ** 2 + m.sum("MAXIMUM", W + T * 0.45 - m.sum("ABSOLUTE", s), 0.0) ** 2)
    corner = m.step(near + (m.noise(o, 240, 4, 0.7) - 0.5) * 0.009, 0.0062, 0.0030) * m.step(x, L / 2 + 0.012, L / 2 + 0.010)  # (beyond that is the inside)
    ends = m.step(m.sum("ABSOLUTE", x), L / 2 - 0.0016, L / 2 - 0.0004) * spine
    rub = m.sum("MAXIMUM", m.edge(0.0016) * m.step(m.noise(o, 170, 4, 0.7), 0.36, 0.60), m.sum("MAXIMUM", corner, ends * m.step(m.noise(o, 300, 3, 0.7), 0.40, 0.60)))
    bare = tuple(min(1, 0.50 * c + 0.23 * k) for c, k in zip(tint, (1.0, 0.86, 0.66)))
    colour = m.mix(rub * 0.75, colour, bare)
    dust = m.step(m.facing().part(2), 0.6, 1.0) * m.step(m.noise(o, 34, 5, 0.7), 0.35, 0.75)
    colour = m.mix(dust * 0.07, colour, (0.55, 0.51, 0.45))
    colour = m.mix(m.corner(0.005) * 0.5, colour, tuple(c * 0.35 for c in tint))
    stamp = None
    for what in (art, cover):
        if what:
            one = printed(m, *what)
            stamp = one if stamp is None else m.sum("MAXIMUM", stamp, one)
    metal, rough, height = 0.0, 0.90 - 0.18 * hand, [(weave, 0.00030)]
    if stamp:
        # it has gone from the tops of the threads first
        stays = m.step(m.noise(o, 130, 4, 0.7) + 0.35 * (0.5 - weave), 0.30, 0.42) * m.step(m.noise(o, 23, 2), 0.24, 0.40)
        stamp = stamp * (0.25 + 0.75 * stays)
        gold = m.mix(m.noise(o, 90, 3), (0.62, 0.42, 0.17), (0.85, 0.62, 0.29))
        colour = m.mix(stamp, colour, gold if gilt else INK)
        metal = stamp * gilt * 0.78
        rough = m.mix(stamp, rough, 0.36 if gilt else 0.62)
        height = [(weave * (1.0 - 0.75 * stamp), 0.00030), (1.0 - stamp, 0.00012)]
    return m.out(base=colour, rough=rough, metal=metal, spec=0.22, sheen=0.12, sheen_rough=0.5, height=height)


def card(name, size, art, sky, sea, paper=(0.70, 0.62, 0.48), line=0.16):
    """The cover of a paperback, printed in two flat colours that meet at a line, and read until the spine is creased."""
    L, W, T = size
    m = Mat(name)
    o, uv = m.at(), m.at("UV")
    x, s = uv.part(0), uv.part(1)
    grain = m.noise(o, 1400, 2)
    colour = m.mix(m.step(x, line * L - 0.0002, line * L + 0.0002), sky, sea)
    colour = m.mix(m.step(m.sum("ABSOLUTE", x - line * L), 0.0011, 0.0008), colour, paper)
    colour = m.mix(printed(m, *art) * 0.92, colour, INK)
    spine = m.step(m.sum("ABSOLUTE", s), T * 0.56, T * 0.48)
    colour = m.mix(spine * 0.16, colour, (0.60, 0.53, 0.40))
    colour = m.mix(1.0, colour, m.mix(m.noise(o, 13, 5, 0.6), (0.84, 0.83, 0.79), (1.06, 1.06, 1.06)), "MULTIPLY")
    grime = m.step(m.noise(m.at(scale=(0.35, 1, 1)), 120, 6, 0.72), 0.50, 0.74)
    colour = m.mix(grime * 0.30, colour, (0.23, 0.19, 0.14))
    # each time it was opened wide, a crease; the print has cracked off along it
    creases = None
    for k, at in enumerate((-0.24, 0.05, 0.13)):
        off = m.sum("ABSOLUTE", s - at * T + (m.noise(m.at(scale=(1, 0, 0), move=(k * 3.1, 0, 0)), 24, 3) - 0.5) * 0.0016)
        one = m.step(off, 0.00040, 0.00006) * m.step(m.noise(m.at(move=(0, 0, k * 1.3)), 19, 4), 0.40 + 0.04 * k, 0.58)
        creases = one if creases is None else m.sum("MAXIMUM", creases, one)
    hinge = m.step(m.sum("ABSOLUTE", m.sum("ABSOLUTE", s) - (T / 2 + 0.0067)), 0.0007, 0.0001) * 0.6
    # and off its edges, which one knows by where they are
    far = lambda v, at, near: m.step(m.sum("ABSOLUTE", v - at), near, near * 0.25)
    round_ = m.sum("ABSOLUTE", s)
    edges = m.sum("MAXIMUM", far(round_, T / 2 - 0.0002, 0.0009), m.sum("MAXIMUM", far(m.sum("ABSOLUTE", x), L / 2, 0.0008), far(round_, T / 2 + W, 0.0010)))
    worn_ = m.sum("MAXIMUM", creases * m.step(m.noise(o, 420, 3, 0.7), 0.34, 0.54), edges * 0.7 * m.step(m.noise(o, 150, 5, 0.72), 0.44, 0.62))
    colour = m.mix(worn_ * 0.9, colour, (0.74, 0.68, 0.56))
    colour = m.mix(hinge * 0.25, colour, (0.74, 0.68, 0.56))
    colour = m.mix(m.corner(0.005) * 0.4, colour, (0.10, 0.08, 0.06))
    hand = m.step(m.noise(o, 21, 5, 0.65), 0.40, 0.72)
    return m.out(base=colour, rough=0.46 + 0.16 * hand + 0.3 * worn_, spec=0.4, height=[(1.0 - m.sum("MAXIMUM", creases, hinge), 0.00016), (m.noise(o, 95, 3), 0.00016), (grain, 0.00002), (m.noise(m.at(scale=(0.2, 1, 1)), 700, 3, 0.7), 0.00003)])


def paper(name, tint):
    """A loose piece of it."""
    m = Mat(name)
    o = m.at()
    colour = m.mix(m.noise(o, 70, 4), tuple(c * 0.90 for c in tint), tint)
    m.out(base=colour, rough=0.9, spec=0.2, height=[(m.noise(o, 900, 3), 0.00005), (m.noise(o, 40, 2), 0.0006)])
    return m.through(tint, 0.25)


def silk(name, tint):
    """A ribbon: ribs across it, a shine along them."""
    m = Mat(name)
    uv = m.at("UV")
    rib = m.wave(uv, 900, way="Y")
    colour = m.mix(rib, tuple(c * 0.75 for c in tint), tuple(min(1, c * 1.2) for c in tint))
    colour = m.mix(m.step(m.noise(m.at(), 60, 3), 0.4, 0.7) * 0.4, colour, tuple(min(1, 0.6 * c + 0.12) for c in tint))
    return m.out(base=colour, rough=0.52, spec=0.45, sheen=0.3, height=[(rib, 0.00006), (m.noise(m.at(), 230, 3), 0.0002)])


def strip(name, line, across, mat, thick=0.00025, wide=5):
    """Something flat and thin along a line, `across` (a direction and half a width, or a rule for them) wide. Its UV map
    is (across, along), in metres."""
    p = [Vector(q) for q in line]
    n = len(p) - 1
    run = [0.0]
    for a, b in zip(p, p[1:]):
        run.append(run[-1] + (b - a).length)
    side = across if callable(across) else (lambda t: Vector(across))
    o = sheet(name, lambda u, v: tuple(p[round(v * n)] + side(v) * (2 * u - 1)), wide, n, mat)
    half = side(0.5).length
    for l in o.data.uv_layers[0].data:
        l.uv = ((2 * l.uv.x - 1) * half, run[round(l.uv.y * n)])
    k = o.modifiers.new("thick", "SOLIDIFY")
    k.thickness, k.offset = thick, 0
    return o


def head_bands(L, y0, T, bulge, give, mat):
    """The little striped roll of silk at the head and the tail, where the leaves meet the spine."""
    out = []
    for sx in (-1, 1):
        line = [give(sx * (L / 2 + 0.0004), y0 + 0.0009 + bulge - bulge * math.sin(a), T / 2 * math.cos(a) * 0.97) for a in (math.pi * k / 10 for k in range(11))]
        out.append(tube("band", line, 0.0010, mat, 6))
    return out


def striped(a=(0.60, 0.52, 0.38), b=RUST):
    m = Mat("band")
    return m.out(base=m.mix(m.step(m.wave(m.at("UV"), 330, way="Y"), 0.35, 0.65), a, b), rough=0.7, spec=0.3)


def book(name, L, W, T, cover, page, seed=0, soft=False, lean=0.0, deckle=0.0, more=None, knock=1.0, gape=0.0):
    """One book, lying down, its middle at the origin. `more(give)` makes what is kept between its leaves."""
    bulge = 0.0 if soft else 0.17 * T + 0.0022
    board = 0.0004 if soft else 0.0026
    give = _spine(L, W, bulge, seed, lean, 0.0 if soft else 0.0004, knock * (0.35 if soft else 1.0))
    if soft:
        parts = [soft_case(name, L, W, T, give, cover), pages("pages", L - 0.0006, -W / 2 + 0.0012, W / 2 - 0.0006, T - 2 * board - 0.0001, 0.0, give, page, seed)]
    else:
        y0 = -W / 2 + 0.0030
        t = T - 2 * board - 0.0001
        parts = [hard_case(name, L, W, T, bulge, give, cover, board, gape), pages("pages", L - 0.0066, y0, W / 2 - 0.0034, t, bulge, give, page, seed, deckle)]
        parts += head_bands(L - 0.0066, y0, t, bulge, give, striped())
    if more:
        parts += more(give)
    return together(name, parts)


# what is stamped on them; the words are our own
def _title(text, w, h, high, x=0.0, ornament=None, rules=(), dots=()):
    p = Plate(w, h, 12).words(text, x, 0, high)
    for r in rules:
        p.line([(r, -h / 2 + 0.6), (r, h / 2 - 0.6)], 0.45)
    for r in dots:
        for k in range(int(h / 2.2)):
            p.dot(r, (k + 0.5) * 2.2 - int(h / 2.2) * 1.1, 0.42)
    if ornament is not None:
        p.sun(ornament, 0, high * 0.42, 12, 0.34)
    return p.a


def _rising(w, h):
    """For the front of a cover: a sun half out of the water."""
    p = Plate(w, h, 12)
    p.line(_arc(0, 0, 7, 7, 0, 180, 40), 0.45)
    for k in range(1, 12):
        a = math.pi * k / 12
        far = 15.5 if k % 2 else 12.5
        p.line([(9.2 * math.cos(a), 9.2 * math.sin(a)), (far * math.cos(a), far * math.sin(a))], 0.45)
    for k, half in enumerate((17, 11, 6)):
        p.line([(-half, -k * 2.2), (half, -k * 2.2)], 0.45)
    return p.a


def spine_art(text, L, T, high, **how):
    w, h = round(L * 1000), round(T * 1000 * 0.98)
    return (drawn("spine", _title, text, w, h, high, **how), w / 1000, h / 1000)


def glasses():
    """Reading glasses with a brass wire round each lens, opened. The middle of the front is the origin."""
    wire, horn = brass("spectacles", 0.25, 0.16), Mat("horn")
    p = horn.at()
    horn.out(base=horn.mix(horn.step(horn.noise(p, 75, 4, 0.6), 0.42, 0.62), (0.035, 0.014, 0.006), (0.22, 0.085, 0.022)), rough=0.16, spec=0.5)
    lens = Mat("lens")
    lens.out(base=(0.97, 0.985, 0.98), rough=0.0, glass=1.0, ior=1.45)
    # clear glass hardly throws a shadow, but the renderer thinks it does: light on its way to something else goes past it
    x, way = lens.new("ShaderNodeMixShader"), lens.new("ShaderNodeLightPath")
    past = S(lens, way.outputs["Is Shadow Ray"]) * 0.90
    lens.put(x.inputs[0], past)
    lens.nt.links.new(lens.b.outputs[0], x.inputs[1])
    lens.nt.links.new(lens.new("ShaderNodeBsdfTransparent").outputs[0], x.inputs[2])
    lens.nt.links.new(x.outputs[0], lens.nt.nodes["Material Output"].inputs[0])
    made = []
    for s in (-1, 1):
        c = Vector((s * 0.0335, 0, 0))
        eye = lambda a, k=1.0: c + Vector((k * 0.0225 * abs(math.cos(a)) ** 0.88 * (1 if math.cos(a) > 0 else -1), 0.0012 * s * k * math.cos(a), k * 0.0200 * abs(math.sin(a)) ** 0.92 * (1 if math.sin(a) > 0 else -1) - k * 0.0012 * math.cos(2 * a)))
        made.append(tube("rim", [eye(2 * math.pi * k / 44) for k in range(44)], 0.00085, wire, 8, closed=True))
        for face in (-1, 1):  # a thin lens, a little hollow behind
            v = [tuple(eye(0, 0) + Vector((0, face * 0.0008 - 0.0012, 0)))]
            for j in range(1, 5):
                v += [tuple(eye(2 * math.pi * k / 44, j / 4) + Vector((0, face * 0.0008 * (1 - 0.6 * (j / 4) ** 2) - 0.0012 * (1 - (j / 4) ** 2), 0))) for k in range(44)]
            f = [(0, 1 + k, 1 + (k + 1) % 44) for k in range(44)]
            f += [(1 + j * 44 + k, 1 + (j + 1) * 44 + k, 1 + (j + 1) * 44 + (k + 1) % 44, 1 + j * 44 + (k + 1) % 44) for j in range(3) for k in range(44)]
            made.append(add("lens", v, f if face < 0 else [tuple(reversed(q)) for q in f], lens.mat, True))
        # the end piece, the arm, and its tip of horn, bent to go behind an ear
        hinge = Vector((s * 0.0635, 0.0045, 0.0075))
        made.append(tube("end", curve([(s * 0.0555, 0.0004, 0.0065), (s * 0.0605, 0.0004, 0.0076), (s * 0.0632, 0.0018, 0.0077), hinge], fine=4), 0.0011, wire, 8))
        made.append(tube("pin", [hinge + Vector((0, 0.0002, -0.0022)), hinge + Vector((0, 0.0002, 0.0022))], 0.00135, wire, 8))
        bent = [hinge, (s * 0.0650, 0.030, 0.0068), (s * 0.0662, 0.062, 0.0060), (s * 0.0655, 0.090, 0.0045), (s * 0.0635, 0.103, 0.0010), (s * 0.0605, 0.116, -0.0085), (s * 0.0585, 0.126, -0.0200)]
        arm = curve(bent, fine=5)
        made.append(tube("arm", arm[:21], 0.00078, wire, 8))
        n = len(arm) - 19
        made.append(tube("tip", arm[19:], [0.0011 + 0.0009 * math.sin(math.pi * min(1, 0.12 + 0.80 * k / (n - 1))) for k in range(n)], horn.mat, 10))
        # what it sits on the nose with
        made.append(tube("stalk", curve([(s * 0.0115, 0.0005, 0.0015), (s * 0.0095, 0.0050, 0.0030), (s * 0.0085, 0.0065, -0.0020)], fine=4), 0.0005, wire, 6))
        pad = sheet("pad", lambda u, v: (s * (0.0080 - 0.0010 * math.sin(math.pi * v) * math.cos(2 * math.pi * u)), 0.0068 - s * 0.0026 * math.sin(math.pi * v) * math.sin(2 * math.pi * u), -0.0030 - 0.0058 * math.cos(math.pi * v)), 12, 8, lens.mat, True)
        made.append(pad)
    made.append(tube("bridge", curve([(-0.0113, 0, 0.0035), (-0.0075, -0.0012, 0.0078), (0, -0.0022, 0.0092), (0.0075, -0.0012, 0.0078), (0.0113, 0, 0.0035)], fine=6), 0.00095, wire, 8))
    return together("glasses", made)


def books(turn=0, who=None):
    """Six books that have been read, and the glasses they were read with."""
    made, z = [], 0.0
    page = [leaves(f"leaves {k}", t, a, g) for k, (t, a, g) in enumerate([((0.71, 0.635, 0.49), 0.6, 1.0), ((0.77, 0.715, 0.595), 0.3, 0.7), ((0.72, 0.64, 0.50), 0.5, 0.6), ((0.62, 0.515, 0.365), 1.0, 0.8)])]

    def slip(give):
        """A piece of paper torn off something, that keeps somebody's place."""
        line = [give(-0.119 - 0.021 * t, 0.014 + 0.001 * t, 0.0030 + 0.0010 * t - 0.0026 * t * t) for t in (k / 10 for k in range(-8, 11))]
        torn = lambda t: Vector((0.0012 + (0.0016 if t > 0.98 else 0), 0.0098 - 0.0012 * max(0.0, t - 0.6), 0.0004))
        return [strip("slip", line, torn, paper("slip", (0.66, 0.595, 0.47)), 0.00016)]

    def ribbon(give):
        """It comes out at the foot of the leaves, and hangs over the books below."""
        way = curve([(0.067, 0.030, 0.0010), (0.0680, 0.055, 0.0009), (0.0684, 0.0622, 0.0006), (0.0687, 0.0660, -0.0035), (0.0689, 0.0672, -0.0100), (0.0692, 0.0675, -0.0175), (0.0698, 0.0673, -0.0255), (0.0705, 0.0681, -0.0318), (0.0712, 0.0712, -0.0342), (0.0722, 0.0755, -0.0343), (0.0730, 0.0792, -0.0350)], fine=5)
        return [strip("ribbon", way, lambda t: Vector((0.0021, 0.0007 * math.sin(6 * t + 1), 0.0002)), silk("ribbon", (0.42, 0.27, 0.10)), 0.00025, 4)]

    stack = [
        # length, breadth, thickness; how it lies: across, deep, turned (degrees)
        dict(size=(0.238, 0.168, 0.0275), at=(0.000, 0.000, 0.6), tint=(0.062, 0.080, 0.094), art=("NORTH LIGHT", 6.6, dict(x=-8, ornament=88, rules=(-112, -110.4, 110.4, 112))), page=0, seed=3, lean=0.05, more=slip, fade=0.45),
        dict(size=(0.216, 0.148, 0.0225), at=(0.004, 0.003, -2.2), tint=(0.50, 0.43, 0.32), art=("TWO MORNINGS", 5.0, dict(x=-20, ornament=84)), gilt=0.0, page=1, seed=8, lean=-0.06, fade=0.25),
        dict(size=(0.190, 0.130, 0.0255), at=(-0.006, 0.000, 183.0), tint=SPRUCE, art=("THE FERRY", 5.6, {}), page=2, seed=5, lean=0.10, deckle=0.0011, more=ribbon, fade=0.5),
        dict(size=(0.197, 0.128, 0.0150), at=(0.006, -0.004, 1.6), soft=True, page=3, seed=11, lean=0.12),
        dict(size=(0.186, 0.122, 0.0190), at=(-0.003, 0.001, -3.4), tint=(0.31, 0.088, 0.036), art=("LAMPS", 5.8, dict(x=-14, dots=(-86, 86))), page=0, seed=14, lean=-0.10, fade=0.6),
        dict(size=(0.162, 0.104, 0.0105), at=(0.004, -0.002, 7.5), tint=BLUE, page=2, seed=21, lean=0.05, fade=0.4, gape=0.0016),
    ]
    for k, b in enumerate(stack):
        L, W, T = b["size"]
        if b.get("soft"):
            cover = card(f"cover {k}", b["size"], spine_art("LOW WATER", L, T, 4.6, x=-30), (0.36, 0.43, 0.425), (0.115, 0.195, 0.225))
        else:
            text, high, how = b.get("art") or (None, 0, {})
            front = (drawn("rising", _rising, 40, 40), 0.040, 0.040, 0.0, T * 0.6 + W * 0.52) if k == 5 else None
            cover = bookcloth(f"cover {k}", b["tint"], b["size"], text and spine_art(text, L, T, high, **how), b.get("gilt", 1.0), front, fade=b["fade"], move=k * 0.37, coarse=(0.13, 0.18, 0.12, 0, 0.145, 0.115)[k])
        o = book(f"book {k}", L, W, T, cover, page[b["page"]], b["seed"], b.get("soft", False), b["lean"], b.get("deckle", 0.0), b.get("more"), gape=b.get("gape", 0.0))
        x, y, a = b["at"]
        o.location, o.rotation_euler = (x, y, z + T / 2), (0, 0, math.radians(a))
        z += T - 0.0001
        made.append(o)
    g = glasses()
    g.rotation_euler = (math.radians(-18.4), 0, math.radians(13))  # (its arms rest on the far edge of the book)
    g.location = (0.004, -0.030, z + 0.0208)
    return [*made, g]


# ---- the picture ----------------------------------------------------------------------------------------------------
def _cloud(shape, cell, seed, octaves=3):
    """Soft noise 0..1 over a picture, in lumps of `cell` points."""
    rng, out, total = np.random.default_rng(seed), np.zeros(shape, dtype=np.float32), 0.0
    for k in range(octaves):
        c = max(1.0, cell / 2**k)
        g = rng.random((int(shape[0] / c) + 3, int(shape[1] / c) + 3)).astype(np.float32)
        y, x = np.arange(shape[0]) / c, np.arange(shape[1]) / c
        i, j = y.astype(int), x.astype(int)
        u, v = y - i, x - j
        u, v = (u * u * (3 - 2 * u))[:, None], (v * v * (3 - 2 * v))[None, :]
        a = g[i][:, j] * (1 - v) + g[i][:, j + 1] * v
        b = g[i + 1][:, j] * (1 - v) + g[i + 1][:, j + 1] * v
        out += ((a * (1 - u) + b * u) * 0.55**k).astype(np.float32)
        total += 0.55**k
    return out / total


def _chance(a, b, seed):
    """A number 0..1 for each pair of whole numbers."""
    s = np.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453
    return (s - np.floor(s)).astype(np.float32)


def _evening(what, w, h, fine):
    """A linocut in four inks, a low sun over the water between two shores, and a lit window on each of them. The size of
    the sheet in millimetres; `what` is "ink" for its colours or "relief" for how far the ink stands off the paper."""
    shape = (round(h * fine), round(w * fine))
    Y, X_ = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32)
    X_, Y = (X_ + 0.5) / fine - w / 2, (Y + 0.5) / fine - h / 2 - 5.0  # (from the middle of the print, which is a little above that of the sheet)
    HW, HH, SEA, SUN = 79.0, 99.0, -20.0, (13.0, 9.0, 15.5)
    wob = lambda seed, cell=7.0, k=1.0: (_cloud(shape, cell * fine, seed) - 0.5) * k
    cut = lambda d: np.clip(0.5 + d * fine, 0, 1)  # how much of a point is on the near side of an edge d millimetres away

    def block(dx, dy, seed):
        """One lino block, laid down dx, dy out of true: where on it each point is, and its cut edge."""
        x, y = X_ - dx - Y * dy * 0.004, Y - dy + X_ * dx * 0.003
        return x, y, np.minimum(cut(HW - np.abs(x) + wob(seed, 9, 0.7)), cut(HH - np.abs(y) + wob(seed + 1, 9, 0.7)))

    def gouge(along, off, deep, blunt=0.0):
        """A cut of a v-tool, `along` 0..1 from its one end to the other, `off` millimetres from its middle. It goes in
        slowly and is flicked out: a lens, fatter toward its end the more `blunt` it is."""
        top = 0.5 + 0.22 * blunt
        u = np.where(along < top, (top - along) / (top - 0.03), (along - top) / (0.97 - top))
        k = np.clip(1 - u * u, 0, 1)
        return cut(deep * np.where(along < top, k, k ** (1 - 0.5 * blunt)) - np.abs(off)) * (k > 0)

    # the sky, rolled in three colours at once; the light is cut out of it in rings that get thinner as they go
    x, y, one = block(0, 0, 11)
    sx, sy, sr = SUN
    r, a = np.hypot(x - sx, y - sy), np.arctan2(x - sx, y - sy)
    gap = 6.4
    ring = np.round((r - sr - 5.5) / gap)
    round_ = 2 * math.pi * (sr + 5.5 + ring * gap)
    size = round_ / np.maximum(1, np.round(round_ / (9.0 + 9.0 * _chance(ring, 0, 5))))
    along = np.mod(a / (2 * math.pi) + _chance(ring, 3, 1), 1) * round_ / size
    cell = np.floor(along)
    there = _chance(ring, cell, 2) < np.clip(1.05 - 0.052 * ring, 0.12, 0.97)
    off = r - (sr + 5.5 + ring * gap) + (_chance(ring, cell, 7) - 0.5) * 1.5 + wob(17, 14, 1.2) + (along - cell - 0.5) * (_chance(ring, cell, 8) - 0.5) * 1.3
    light = gouge(along - cell, off, np.clip(0.95 - 0.034 * ring, 0.30, 1) * (0.7 + 0.5 * _chance(ring, cell, 9)), 0.8) * there * (ring >= 0) * (y > SEA + 1.0)
    sky = one * (1 - light) * (1 - cut(sr - 0.3 - r + wob(21, 5, 0.35)))

    x2, y2, _ = block(0.55, -0.42, 13)
    sun = cut(sr - np.hypot(x2 - sx, y2 - sy) + wob(22, 5, 0.35))

    # the far hills
    x3, y3, three = block(-0.2, 0.5, 15)
    ridge = SEA + 3.0 + 15.0 * np.exp(-(((x3 + 62) / 34) ** 2)) + 7.5 * np.exp(-(((x3 + 20) / 17) ** 2)) + 12.0 * np.exp(-(((x3 - 74) / 24) ** 2)) + wob(23, 9, 3.4)[shape[0] // 2]
    hills = three * cut(ridge - y3) * cut(y3 - SEA + 0.7)

    # the water: short cuts lying flat, closer together far out, and many of them where the sun is on it
    x4, y4, four = block(-0.42, 0.30, 16)
    deep = SEA - y4
    row = 15.0 * np.log1p(np.maximum(deep, 0) / 13.0)
    k = np.floor(row)
    apart = (13.0 + np.maximum(deep, 0)) / 15.0
    size = apart * (3.4 + 3.6 * _chance(k, 1, 3))
    along = x4 / size + _chance(k, 2, 4) * 9
    cell = np.floor(along)
    mid = (cell + 0.5 - _chance(k, 2, 4) * 9) * size
    path = np.exp(-(((mid - sx - 4 * np.sin(k * 0.9)) / (7.0 + 0.24 * np.maximum(deep, 0))) ** 2))
    there = _chance(k, cell, 6) < 0.13 + 0.86 * path
    off = (row - k - 0.5) * apart + (_chance(k, cell, 5) - 0.5) * 0.28 * apart + wob(27, 12, 0.6)
    glint = gouge(along - cell, off, apart * (0.10 + 0.25 * path) * (0.75 + 0.5 * _chance(k, cell, 8))) * there * (deep > 1.2)
    water = four * cut(deep) * (1 - glint)

    # the two shores
    x5, y5, five = block(0.30, 0.24, 18)
    rough_ = wob(31, 6, 2.6)[shape[0] // 3] + wob(32, 30, 5)[shape[0] // 3]
    left = np.minimum(SEA - 1 - 0.0085 * np.maximum(x5 + 84, 0) ** 2 + 9.0 * np.exp(-(((x5 + 60) / 22) ** 2)) + rough_, 60)
    foot = -86 + 0.52 * (x5 + 80) + 5.0 * np.sin((x5 + 80) * 0.085) + 0.7 * rough_
    near = cut(left - y5) * cut(y5 - foot)
    right = SEA - 14 - 0.030 * np.maximum(86 - x5, 0) ** 2 + 10.5 * np.exp(-(((x5 - 78) / 17) ** 2)) + 0.6 * rough_[::-1]
    far = cut(right - y5) * cut(y5 - (SEA - 24 - 0.05 * (86 - x5) + 0.3 * rough_))

    def house(at, foot_, wide, high):
        """A small house, and its one lit window."""
        u, v = x5 - at + 0.03 * (y5 - foot_), y5 - foot_
        wall = np.minimum(cut(wide / 2 - np.abs(u)), cut(high - v))
        roof = np.minimum(cut((high + wide * 0.50 - v - np.abs(u) * 0.95) * 0.7), cut(v - high + 0.4))
        flue = np.minimum(cut(wide * 0.055 - np.abs(u - wide * 0.27)), np.minimum(cut(high + wide * 0.56 - v), cut(v - high)))
        pane = np.minimum(cut(wide * 0.105 - np.abs(u + wide * 0.14)), cut(high * 0.21 - np.abs(v - high * 0.52)))
        return np.maximum(np.maximum(wall, roof), flue) * (v > -4), pane

    at_l, at_r = -52.0, 68.0
    level = lambda line, at: float(line[0][np.argmin(np.abs(X_[0] - at))])
    h1, w1 = house(at_l, level(left, at_l) - 0.8, 11.0, 6.4)
    h2, w2 = house(at_r, level(right, at_r) - 0.6, 6.4, 3.9)
    # the tool went down the slopes, following them
    slope = (left - y5) / 3.1 + wob(41, 16, 1.3)
    k = np.floor(slope)
    along = (x5 + 0.4 * y5) / (10 + 8 * _chance(k, 4, 1)) + _chance(k, 5, 2) * 5
    cell = np.floor(along)
    grass = gouge(along - cell, (slope - k - 0.5) * 3.1, 0.30 + 0.32 * _chance(k, cell, 3)) * (_chance(k, cell, 4) < 0.50) * (k > 0)
    slope = (right - y5) / 2.4 + wob(42, 16, 1.0)
    k = np.floor(slope)
    along = x5 / 9 + _chance(k, 5, 6) * 5
    grass_r = gouge(along - np.floor(along), (slope - k - 0.5) * 2.4, 0.26) * (_chance(k, np.floor(along), 9) < 0.5) * (k > 0)
    # and what the tool left standing where it should have cleared
    rng = np.random.default_rng(6)
    left_over = Plate(w, h, fine)
    for _ in range(46):
        px = rng.uniform(-76, 20)
        py = level(left, px) + abs(rng.normal(0, 5.0)) + 1.8
        d, run = rng.normal(-0.35 if px > -45 else 0.1, 0.12), rng.uniform(1.0, 4.5)
        if abs(px - at_l) > 11 and py < SEA + 30:
            left_over.line([(px, py + 5.0), (px + run, py + 5.0 + d * run)], rng.uniform(0.09, 0.20))
    chatter = left_over.a * 0.75
    land = five * np.maximum(np.maximum(np.maximum(near * (1 - grass), far * (1 - grass_r)), np.maximum(h1, h2)), chatter)
    panes = np.maximum(w1, w2)
    land, water, hills = land * (1 - panes), water * (1 - panes), hills * (1 - panes)

    # how ink lies on paper: thin in places, with pinholes where the paper was too rough for it, and thick along its edges
    grain, tooth = _cloud(shape, 0.34 * fine, 51, 2), _cloud(shape, 1.5 * fine, 52, 3)

    def laid(ink, seed, cover_):
        even = _cloud(shape, 26 * fine, seed, 4)
        holes = np.clip((grain * 0.66 + tooth * 0.34 + (0.5 - even) * 0.42 - cover_) * 9, 0, 1)
        return ink * (1 - 0.80 * holes) * (0.93 + 0.18 * (even - 0.5)) * (0.97 + 0.05 * (grain - 0.5))

    sky, sun, hills, water, land = (laid(i, 60 + n, c) for n, (i, c) in enumerate([(sky, 0.745), (sun, 0.735), (hills, 0.735), (water, 0.725), (land, 0.745)]))
    if what == "relief":
        return np.clip(0.18 * grain + 0.10 * tooth + 0.22 * sky + 0.12 * sun + 0.12 * hills + 0.16 * water + 0.22 * land, 0, 1)
    c = np.array([0.925, 0.897, 0.832], dtype=np.float32) * (0.965 + 0.018 * tooth + 0.05 * grain)[..., None]
    t = np.clip((Y - SEA) / (HH - SEA), 0, 1)[..., None]
    down = np.clip((SEA - Y) / (HH + SEA), 0, 1)[..., None]
    warm, straw, dusk = (np.array(q, dtype=np.float32) for q in ((0.930, 0.660, 0.435), (0.915, 0.795, 0.595), (0.660, 0.715, 0.695)))
    roll = warm + (straw - warm) * np.clip(t / 0.42, 0, 1) ** 0.8 + (dusk - straw) * np.clip((t - 0.36) / 0.60, 0, 1) ** 1.2
    roll = roll + (straw - roll) * down * 0.55
    for ink, tint, thick in ((sky, roll, 0.90), (sun, (0.800, 0.305, 0.165), 0.86), (hills, (0.545, 0.500, 0.470), 0.80), (water, (0.215, 0.345, 0.375), 0.88), (land, (0.120, 0.145, 0.160), 0.93)):
        over = np.asarray(tint, dtype=np.float32) * (thick + (1 - thick) * c / 0.9)
        c = c + (over - c) * ink[..., None]
    # in pencil underneath: which one of how many, what it is called, who made it. Nobody can read it
    p = Plate(w, h, fine)
    hand = np.random.default_rng(23)

    def scrawl(x0, x1, y0, tall, loops):
        """Something like writing: ups and downs that lean over, no two alike, some of them loops and some tall."""
        pts, x, high = [], x0, True
        for k in range(2 * loops):
            up = (tall * (1.25 if hand.random() < 0.18 or k == 0 else 0.48) * hand.uniform(0.75, 1.1)) if high else -tall * (0.55 if hand.random() < 0.10 else 0.0) * hand.uniform(0.6, 1)
            pts.append((x + (0.35 * up if high else hand.uniform(-0.55, 0.25) * tall * 0.4), y0 + 4.0 + up + 0.02 * (x - x0)))
            x += (x1 - x0) / (2 * loops) * hand.uniform(0.35, 1.65)
            high = not high
        return p.line([tuple(q) for q in curve(pts, fine=9)], lambda a: 0.17 + 0.14 * abs(math.sin(a - 0.5)))

    under = -HH - 7.0
    scrawl(-77, -74, under, 2.9, 2)
    p.line([(-71.6, under + 3.0), (-69.4, under + 7.6)], 0.24)
    scrawl(-68.5, -64, under - 0.2, 2.4, 3)
    scrawl(-13, 11, under, 3.0, 9)
    scrawl(48, 72, under + 0.2, 4.4, 8)
    p.line([tuple(q) for q in curve([(72, under + 4.6), (66, under + 2.7), (55, under + 2.9), (77, under + 4.2)])], 0.2)
    lead = np.clip(p.a * (0.35 + 1.1 * grain), 0, 1)[..., None] * 0.62
    return np.clip(c + (np.array([0.30, 0.295, 0.29], dtype=np.float32) - c) * lead, 0, 1)


def _moulding(name, half, down, mat, face, deep, gap=(0.0, 0.0), seed=0):
    """One side of a frame, cut at 45 degrees at both ends, `half` metres each way from the middle, its outer edge `down`
    metres under the middle of the picture. `gap` is how far each end falls short of the corner. It is made lying along
    y, its front toward x: only that way round does a scan laid on by boxes run along it on all of its faces."""
    ring = [(0, 0), (0, deep * 0.5), (0, deep - 0.0016), (0.0004, deep - 0.0005), (0.0014, deep), (face * 0.35, deep + 0.0003), (face * 0.65, deep + 0.0003), (face - 0.0014, deep), (face - 0.0004, deep - 0.0005)]
    ring += [(face, deep - 0.0014), (face, deep - 0.0080), (face - 0.0055, deep - 0.0080), (face - 0.0055, 0)]
    n, rows = len(ring), 12
    v = []
    for k in range(rows + 1):
        # just before each end the edge is broken a little, or it would look printed
        t = [0.0, 0.0004, *[j / (rows - 2) for j in range(1, rows - 2)], 0.9996, 1.0][k]
        shy = 0.00025 if k in (0, rows) else 0.0
        for w, d in ring:
            x = -(half - w - gap[0]) * (1 - t) + (half - w - gap[1]) * t
            d_ = d - (shy if d > deep * 0.6 else 0)
            v.append((d_ - 0.0002 * _nz(x * 9, w * 30, 1, seed), x, -down + w + 0.00025 * _nz(x * 6, 3, d * 30, seed)))
    f = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(rows) for i in range(n)]
    f = [q[::-1] for q in f] + [tuple(range(n)), tuple(rows * n + i for i in reversed(range(n)))]
    o = add(name, v, f, mat, True)
    o.data.set_sharp_from_angle(angle=math.radians(35))
    return o


def mount_board(tint=(0.76, 0.725, 0.64)):
    """Thick card, cut on a slant so that its white core shows. It has yellowed a little, most along the cut."""
    m = Mat("mount")
    p = m.at()
    slant = m.step(m.sum("ABSOLUTE", m.at("Normal").part(1)), 0.96, 0.85)
    colour = m.mix(m.noise(p, 9, 4, 0.6), tuple(c * 0.95 for c in tint), tuple(min(1, c * 1.03) for c in tint))
    colour = m.mix(m.step(m.noise(p, 1500, 2), 0.60, 0.72) * 0.10, colour, (0.45, 0.36, 0.25))
    colour = m.mix(slant, colour, (0.84, 0.82, 0.76))
    return m.out(base=colour, rough=0.92, spec=0.2, height=[(m.noise(p, 1300, 3, 0.7), 0.00006), (m.noise(p, 30, 2), 0.0004)])


def picture(turn=0, who=None, across=0.34, high=0.44, crooked=0.55):
    """A linocut under a cream mount, in an oak frame somebody made at home: one of its corners has opened."""
    face, deep = 0.0145, 0.0225
    made = []
    sides = [(across / 2, high / 2, 0, (0.0, 0.0)), (high / 2, across / 2, 1, (0.0, 0.0007)), (across / 2, high / 2, 2, (0.0, 0.0)), (high / 2, across / 2, 3, (0.0, 0.0))]
    for half, down, k, gap in sides:
        move = ((0.50, 0.1, 1.17), (0.25, 0.4, 0.79), (0.81, 0.7, 0.61), (0.46, 0.2, 1.12))[k]  # (where the scan has no knots)
        o = _moulding("frame", half, down, oak(f"oak {k}", (0.35, 0.225, 0.125), size=0.62, keep=2.1, move=move, rough=0.42), face, deep, gap, k)
        o.matrix_basis = mathutils.Matrix.Rotation(-math.pi / 2 * k, 4, "Y") @ mathutils.Matrix.Rotation(-math.pi / 2, 4, "Z")
        made.append(o)
    # the mount, with the hole in it a little above the middle
    W2, H2, w2, h2, up = across / 2 - face + 0.004, high / 2 - face + 0.004, 0.1085, 0.1335, 0.004
    y, cut = -(deep - 0.0083), 0.0016
    rect = lambda a, b, c, y_: [(-a, y_, c - b), (a, y_, c - b), (a, y_, c + b), (-a, y_, c + b)]
    v = rect(W2, H2, 0, y) + rect(w2, h2, up, y) + rect(w2 - cut, h2 - cut, up, y + cut)
    made.append(add("mount", v, [(k + a, k + (a + 1) % 4, k + 4 + (a + 1) % 4, k + 4 + a) for k in (0, 4) for a in range(4)], mount_board()))
    # the print behind it, on paper that has never lain quite flat
    sw, sh, k = 0.200, 0.244, 1.142  # (drawn a little smaller than it is)
    ink = Mat("print")
    uv = ink.at("UV")
    sheet_of = lambda what: drawn("evening-" + what, _evening, what, sw * 1000, sh * 1000, 7)
    lies = ink.grey(ink.scan(sheet_of("relief"), "relief", uv, box=False))
    ink.out(base=ink.scan(sheet_of("ink"), at=uv, box=False), rough=0.93 - 0.35 * lies, spec=0.28, height=[(lies, 0.00016), (ink.noise(ink.at(), 700, 3, 0.7), 0.00005)])
    lie = lambda u, t: (k * sw * (u - 0.5), y + cut + 0.0005 + 0.0006 * _nz(u * 2.3, t * 2.9, 0, 4), k * sh * (t - 0.5) + up)
    made.append(sheet("print", lie, 20, 24, ink.mat))
    # brown paper over the back, and what keeps it off the wall
    kraft = Mat("kraft")
    kraft.out(base=kraft.mix(kraft.noise(kraft.at(scale=(1, 1, 6)), 60, 4), (0.27, 0.165, 0.085), (0.36, 0.235, 0.13)), rough=0.85, height=(kraft.noise(kraft.at(), 40, 3), 0.0006))
    a, b = across / 2 - 0.004, high / 2 - 0.004
    made.append(add("back", [(-a, 0.0002, -b), (a, 0.0002, -b), (a, 0.0002, b), (-a, 0.0002, b)], [(3, 2, 1, 0)], kraft.mat))
    felt = dark("felt", (0.05, 0.045, 0.04), 0.9)
    for s in (-1, 1):
        o = slab("felt", ring(0.0045, 20), 0, 0.0021, felt, 0.0004, 2)
        o.rotation_euler, o.location = (-math.pi / 2, 0, 0), (s * (a - 0.004), 0.0001, -b + 0.004)
        made.append(o)
    # it hangs from a wire, so its top leans out from the wall, and nobody has straightened it for a while
    lean = math.radians(0.45)
    hang = mathutils.Matrix.Translation((0, -0.0022 - lean * high / 2, 0)) @ mathutils.Matrix.Rotation(lean, 4, "X") @ mathutils.Matrix.Rotation(math.radians(crooked), 4, "Y")
    for o in made:
        o.matrix_basis = hang @ o.matrix_basis
    return made


# ---- the shelf ------------------------------------------------------------------------------------------------------
def _plank(L, D, T, mat, seed=2):
    """A board with the outside of the tree still on its front edge. Its top is at z = 0, its back at y = 0. The UV map is
    (along, how far round from the top front edge): positive on top, down to -T over the front, and on underneath."""
    d = [0.0, 0.0004, 0.0012, 0.003, 0.007]
    xs = [-L / 2 + k for k in d] + [-L / 2 + 0.007 + (L - 0.014) * k / 84 for k in range(1, 84)] + [L / 2 - k for k in reversed(d)]
    v, uv = [], []
    for x in xs:
        end = max(0.0, 0.0012 - (L / 2 - abs(x)))
        inset = 0.0012 - math.sqrt(max(0.0, 0.0012**2 - end**2))
        edge = D + 0.0065 * _nz(x * 6.5, 0, 0, seed) + 0.0030 * _nz(x * 19, 4, 0, seed)
        under = 0.0045 + 0.0055 * _nz(x * 7.5, 9, 0, seed)  # the lower edge stands out further: the tree was round
        chip = [0.0016 * max(0.0, _nz(x * 27, 3 + k * 5, 0, seed)) for k in (0, 1)]  # neither of its edges is a straight line
        line = [(-edge * k / 6, 0.0, edge * (1 - k / 6)) for k in range(6)] + [(-edge + 0.0016 + chip[0], -chip[0] * 0.3, 0.0016)]
        for k in range(13):
            t = k / 12
            bulge = 0.0036 * math.sin(math.pi * min(1, t * 1.02)) ** 0.7
            ridge = 0.0011 * _nz(x * 13, t * 5.0, 2, seed) * math.sin(math.pi * t) ** 0.5 + 0.0005 * _nz(x * 45, t * 9, 6, seed)
            line.append((-(edge + under * t + bulge + ridge) + 0.0004, -T * t - 0.0002 - chip[0] * max(0.0, 1 - 4 * t) + chip[1] * max(0.0, 4 * t - 3), -T * t))
        low = edge + under
        line += [(-low + 0.0018, -T, -T - 0.0018)] + [(-low * (1 - k / 5), -T, -T - low * k / 5) for k in range(1, 6)]
        n = len(line)
        for y, z, r in line:
            v.append((x, y + inset * (1 if y < -D * 0.7 else 0), z - inset * (1 if z > -T / 2 else -1)))
            uv.append((x, r))
    f = [(j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n, j * n + (i + 1) % n) for j in range(len(xs) - 1) for i in range(n)]
    f = [q[::-1] for q in f] + [tuple(reversed(range(n))), tuple((len(xs) - 1) * n + i for i in range(n))]
    o = _uv(add("board", v, f, mat, True), uv)
    o.data.set_sharp_from_angle(angle=math.radians(50))
    return o


def live_walnut(T, tint=WALNUT, sap=(0.40, 0.275, 0.165)):
    """Walnut from the outside of the tree: dark heart, a pale band of sapwood that follows the edge, and on the edge
    itself what was under the bark. The grain follows the edge as well."""
    m = Mat("live walnut")
    o, uv = m.at(), m.at("UV")
    along, r = uv.part(0), uv.part(1)
    into = m.sum("ABSOLUTE", r + T / 2) - T / 2  # how far in from the edge, on the top and underneath; less than 0 on the edge
    n = m.new("ShaderNodeCombineXYZ")
    m.put(n.inputs[0], along)
    m.put(n.inputs[1], into + (m.noise(o, 7, 2) - 0.5) * 0.012)
    d = m.scan("american_walnut_veneer", at=m.at(of=S(m, n.outputs[0]), scale=1 / 0.62, move=(0.13, 0.27, 0)), box=False)
    grain = m.grey(d) * (2.6 / middle(d.image)) - 1.6
    heart = tint * m.sum("MAXIMUM", grain, 0.25)
    pale = sap * m.sum("MAXIMUM", grain * 0.55 + 0.45, 0.4)
    band = 0.0125 + (m.noise(m.at(scale=(1, 0.2, 0.2)), 11, 3) - 0.5) * 0.017
    colour = m.mix(m.step(into, band + 0.0012, band - 0.0012), heart, pale)
    # the edge: long ripples, and a skin of bark left in the hollows
    ripple, fibre = m.noise(m.at(scale=(0.13, 1, 1)), 230, 5, 0.66), m.noise(m.at(scale=(0.045, 1, 1)), 1100, 4, 0.7)
    lump = m.noise(m.at(scale=(0.16, 1, 1)), 75, 4, 0.6)
    patch = m.noise(m.at(scale=(0.20, 1, 1), move=(3, 1, 0)), 62, 7, 0.72)
    skin = m.step(patch, 0.405, 0.375)
    lines = m.grey(m.scan("american_walnut_veneer", at=m.at("UV", scale=(1 / 0.40, 1 / 0.22, 1), move=(0.6, 0.41, 0)), box=False)) * (3.4 / middle(d.image)) - 2.4
    outside = m.mix(m.step(ripple * 0.6 + fibre * 0.4, 0.34, 0.66), (0.225, 0.142, 0.083), (0.42, 0.295, 0.183)) * m.sum("MAXIMUM", lines, 0.35)
    outside = m.mix(m.step(patch, 0.50, 0.40) * 0.45, outside, (0.17, 0.092, 0.046))  # stained around what is left of it
    outside = m.mix(skin * 0.92, outside, m.mix(fibre, (0.040, 0.023, 0.014), (0.125, 0.073, 0.042)))
    end = m.step(m.sum("ABSOLUTE", m.at("Normal").part(0)), 0.6, 0.8)
    edge = m.step(into, 0.0004, -0.0010) * (1.0 - end)
    colour = m.mix(edge, colour, outside)
    # the sawn ends: rings round a middle that is well behind the wall
    y, z = o.part(1), o.part(2)
    far = m.sum("SQRT", (y - 0.035) ** 2 + (z + 0.10) ** 2) + (m.noise(o, 24, 2) - 0.5) * 0.003
    year = m.new("ShaderNodeCombineXYZ")
    m.put(year.inputs[0], far)
    year = S(m, year.outputs[0])
    rings = m.step(m.noise(year, 330, 2, 0.6), 0.44, 0.66)  # (no two years were alike)
    ends = m.mix(rings * 0.42 + 0.30 * m.noise(o, 420, 3, 0.7) + 0.25 * m.noise(o, 38, 3), tuple(c * 1.05 for c in tint), tuple(c * 0.40 for c in tint))
    ends = m.mix(m.step(far, 0.1862, 0.1882), ends, tuple(c * 0.70 for c in sap))
    ends = m.mix(m.step(m.cells(o, 1100), 0.22, 0.08) * 0.6, ends, (0.02, 0.012, 0.008))
    colour = m.mix(end, colour, ends)
    colour = m.mix(1.0, colour, m.mix(m.noise(o, 12, 4), (0.86, 0.85, 0.84), (1.10, 1.10, 1.10)), "MULTIPLY")
    colour = m.mix(m.corner(0.010) * 0.5, colour, tuple(c * 0.35 for c in tint))
    pores = m.step(grain, 0.2, 1.0)
    return m.out(
        base=colour, rough=0.38 + 0.12 * m.step(m.noise(o, 16, 4), 0.4, 0.7) + 0.22 * edge * skin + 0.15 * end, spec=0.42,
        height=[(pores * (1.0 - edge) * (1.0 - end), 0.00015), (ripple * edge, 0.0007), (m.sum("MINIMUM", lines, 1.3) * edge, 0.0004), (lump * edge, 0.0014), (skin * edge, 0.0008), (m.noise(o, 18, 2), 0.0005)],
    )


def screw(mat, r=0.0038):
    """The head of a slotted screw, looking up."""
    g, h = 0.00045, 0.0011
    half = [(r * math.cos(a), r * math.sin(a)) for a in (math.asin(g / r) + (math.pi - 2 * math.asin(g / r)) * k / 14 for k in range(15))]
    parts = [slab("screw", half, 0.0, h, mat, 0.0003, 2), slab("screw", [(-x, -y) for x, y in half], 0.0, h, mat, 0.0003, 2), slab("screw", ring(r * 0.98, 28), -0.0005, 0.0004, mat, 0)]
    return together("screw", parts)


def bracket(mat, T, reach=0.112, drop=0.078, half=0.0085, thick=0.0032):
    """A strap of brass bent to a right angle: up the wall, and out under the board."""
    r, end = 0.007, [half * (1 - math.cos(math.pi / 2 * k / 6)) for k in range(7)]
    y0, z0 = -thick / 2, -T - thick / 2
    line = [(0, -reach + e, z0) for e in end] + [(0, -reach + half + (reach - half - r) * k / 4, z0) for k in range(1, 4)]
    line += [(0, y0 - r + r * math.sin(a), z0 - r + r * math.cos(a)) for a in (math.pi / 2 * k / 8 for k in range(9))]
    line += [(0, y0, z0 - r - (drop - half - r) * k / 4) for k in range(1, 4)] + [(0, y0, z0 - drop + e) for e in reversed(end)]
    p = [Vector(q) for q in line]
    v = []
    for i, q in enumerate(p):
        far = min(q.y + reach if i < len(p) / 2 else 9, q.z - (z0 - drop) if i > len(p) / 2 else 9)
        wide = max(0.0006, math.sqrt(max(0.0, half**2 - max(0.0, half - far) ** 2)))
        way = (p[min(i + 1, len(p) - 1)] - p[max(i - 1, 0)]).normalized()
        out = Vector((0, way.z, -way.y))  # away from the corner, toward the board and the wall
        for sx, so in ((-1, 1), (1, 1), (1, -1), (-1, -1)):
            v.append(tuple(q + Vector((sx * wide, 0, 0)) + out * (so * thick / 2)))
    n = len(p)
    f = [(4 * i + k, 4 * i + (k + 1) % 4, 4 * i + 4 + (k + 1) % 4, 4 * i + 4 + k) for i in range(n - 1) for k in range(4)] + [(3, 2, 1, 0), tuple(4 * n - 4 + k for k in range(4))]
    f = [q[::-1] for q in f]
    o = add("bracket", v, f, mat, True)
    b = o.modifiers.new("edge", "BEVEL")
    b.width, b.segments, b.limit_method, b.angle_limit, b.harden_normals = 0.0005, 2, "ANGLE", math.radians(60), True
    heads = []
    for at, turn_ in ((0.036, 20), (0.063, -35)):  # on the wall
        s = screw(mat)
        s.rotation_euler, s.location = (math.pi / 2, math.radians(turn_), 0), (0, -thick, z0 - at)
        heads.append(s)
    for at, turn_ in ((0.045, 70), (0.092, 15)):  # and up into the board
        s = screw(mat)
        s.rotation_euler, s.location = (math.pi, 0, math.radians(turn_)), (0, -at, -T - thick)
        heads.append(s)
    return [o, *heads]


def honesty(at, seed=3):
    """Dried honesty: a stem with a few of the silver windows that are left when its seeds have gone. They let the light through."""
    stalk, m = Mat("stalk"), Mat("honesty")
    p = stalk.at()
    stalk.out(base=stalk.mix(stalk.noise(stalk.at(scale=(1, 1, 0.2)), 300, 3), (0.20, 0.125, 0.065), (0.42, 0.31, 0.185)), rough=0.75, spec=0.3, height=(stalk.noise(p, 500, 3), 0.0002))
    uv, o = m.at("UV"), m.at()
    x, y = uv.part(0) * 2.0 - 1.0, uv.part(1) * 2.0 - 1.0
    r = m.sum("SQRT", x * x + y * y)
    net = lambda k: m.step(m.cells(m.at(of=uv, scale=(k * 0.85, k * 1.2, 1)) + (m.noise(uv, 9, 3, colour=True) - 0.5) * 0.4, 1.0, "DISTANCE_TO_EDGE"), 0.06, 0.0)
    vein = m.sum("MAXIMUM", net(7.5), net(17) * 0.45)
    age = m.step(r + (m.noise(o, 90, 4, 0.65) - 0.5) * 0.7, 0.72, 1.10)
    seeds = None
    for a, b in ((0.42, 0.30), (-0.40, 0.05), (0.38, -0.32)):  # where they lay
        d = m.sum("SQRT", ((x - a) * 1.0) ** 2 + ((y - b) * 0.85) ** 2)
        one = m.step(d + (m.noise(o, 420, 3) - 0.5) * 0.12, 0.25, 0.14)
        seeds = one if seeds is None else m.sum("MAXIMUM", seeds, one)
    pearl = m.mix(m.noise(o, 45, 3), (0.78, 0.745, 0.65), (0.89, 0.87, 0.80))
    colour = m.mix(age * 0.55, pearl, (0.42, 0.29, 0.155))
    colour = m.mix(vein * 0.34 + seeds * 0.24, colour, (0.46, 0.35, 0.21))
    m.out(base=colour, rough=0.36, spec=0.5, sheen=0.1, height=[(m.noise(o, 260, 4, 0.65), 0.0003), (vein, 0.00008)])
    m.through(m.mix(1.0, colour, (1.0, 0.94, 0.80), "MULTIPLY"), 0.42)
    mathutils.noise.seed_set(seed)
    rnd = lambda a, b: a + (b - a) * mathutils.noise.random()
    made, at = [], Vector(at)

    def window(stem, way, long, wide, look):
        """One of them: an oval with a wire round it and a point at its far end, hanging on a thread of a stalk."""
        way = way.normalized()
        side = way.cross(look).normalized()
        out = side.cross(way).normalized()
        foot = stem + way * 0.0085
        k = seed + len(made)
        rim = lambda a, q=1.0: foot + way * (long / 2 * (1 - q * math.cos(a)) + 0.0026 * q * (max(0.0, -math.cos(a)) ** 9 - max(0.0, math.cos(a)) ** 9)) + side * (wide / 2 * q * abs(math.sin(a)) ** 0.92 * (1 if math.sin(a) >= 0 else -1)) + out * (0.0016 * q * q * _nz(math.cos(a) * 1.3, math.sin(a) * 1.3, 0, k) + 0.0011 * (1 - q * q) * _nz(k * 0.7, 2, 0, 1))
        pts = 22
        v = [tuple(rim(0, 0))] + [tuple(rim(2 * math.pi * i / pts, j / 3)) for j in (1, 2, 3) for i in range(pts)]
        uvs = [(0.5, 0.5)] + [(0.5 + 0.5 * j / 3 * math.sin(2 * math.pi * i / pts), 0.5 - 0.5 * j / 3 * math.cos(2 * math.pi * i / pts)) for j in (1, 2, 3) for i in range(pts)]
        f = [(0, 1 + i, 1 + (i + 1) % pts) for i in range(pts)] + [(1 + j * pts + i, 1 + (j + 1) * pts + i, 1 + (j + 1) * pts + (i + 1) % pts, 1 + j * pts + (i + 1) % pts) for j in range(2) for i in range(pts)]
        made.append(_uv(add("window", v, f, m.mat, True), uvs))
        made.append(tube("rim", [rim(2 * math.pi * i / pts) for i in range(pts)], 0.00038, stalk.mat, 5, closed=True))
        made.append(tube("thread", curve([stem, stem + way * 0.004 + out * 0.0006, foot], fine=2), 0.00036, stalk.mat, 5))
        tip = rim(math.pi)
        made.append(tube("point", [tip, tip + way * 0.0026 + out * 0.0003, tip + way * 0.0052 + out * 0.0012], [0.00034, 0.00020, 0.00026], stalk.mat, 5))

    def stem(points, r0, r1, pods):
        line = curve([at + Vector(q) for q in points], fine=7)
        n = len(line) - 1
        line = [q + Vector((_nz(k * 0.33, 1, 0, seed), _nz(k * 0.33, 7, 0, seed), 0)) * 0.0009 for k, q in enumerate(line)]
        made.append(tube("stem", line, [r0 + (r1 - r0) * k / n for k in range(n + 1)], stalk.mat, 7))
        for t, lean, spin, long, wide in pods:
            i = min(n - 1, int(t * n))
            along = (line[i + 1] - line[i]).normalized()
            across = along.cross(Vector((0.3, -1, 0.2))).normalized() * lean
            way = along * 0.75 + across + Vector((rnd(-0.2, 0.2), rnd(-0.35, 0.15), rnd(-0.1, 0.2)))
            look = Vector((math.sin(math.radians(spin)), -math.cos(math.radians(spin)), 0.15))
            window(line[i], way, long, wide, look)

    stem([(0, 0, 0.012), (0.002, 0.001, 0.060), (0.0045, 0.002, 0.100), (0.012, 0.000, 0.145), (0.012, -0.004, 0.185), (0.020, -0.006, 0.215)], 0.00135, 0.0006,
         [(0.62, -0.9, 25, 0.030, 0.0215), (0.74, 1.0, -20, 0.0275, 0.0205), (0.84, -0.8, 55, 0.029, 0.0215), (0.92, 0.9, 10, 0.025, 0.019), (0.99, 0.05, -30, 0.027, 0.0195)])
    stem([(0.0065, 0.0015, 0.118), (0.022, 0.004, 0.138), (0.043, 0.002, 0.152), (0.060, -0.004, 0.160)], 0.0009, 0.0005,
         [(0.50, 0.8, 35, 0.028, 0.0205), (0.76, -0.9, -15, 0.0295, 0.0215), (0.99, 0.1, 20, 0.026, 0.0195)])
    stem([(-0.0010, -0.001, 0.030), (-0.003, 0.002, 0.075), (-0.007, 0.003, 0.100), (-0.026, 0.000, 0.131), (-0.044, -0.006, 0.146)], 0.0011, 0.0005,
         [(0.72, 0.9, -40, 0.0285, 0.021), (0.86, -0.8, 15, 0.0265, 0.020), (0.99, -0.1, -10, 0.030, 0.0215)])
    return made


def pebble():
    """A dark stone from a beach, worn quite smooth, with a white line all the way round."""
    m = Mat("pebble")
    p = m.at()
    n, fine = m.noise(p, 70, 5, 0.6), m.noise(p, 520, 4, 0.7)
    colour = m.mix(n, (0.060, 0.064, 0.066), (0.125, 0.127, 0.122))
    colour = m.mix(m.step(fine, 0.58, 0.72) * 0.5, colour, (0.23, 0.225, 0.21))
    off = m.sum("ABSOLUTE", p.part(0) * 0.86 + p.part(1) * 0.22 + p.part(2) * 0.46 - 0.004 + (m.noise(p, 55, 4, 0.6) - 0.5) * 0.007)
    vein = m.step(off, 0.0017, 0.0008)
    thin = m.step(m.sum("ABSOLUTE", p.part(0) * 0.6 - p.part(2) * 0.8 + 0.006 + (m.noise(m.at(move=(2, 1, 0)), 60, 3) - 0.5) * 0.008), 0.0005, 0.0001) * m.step(m.noise(p, 90, 2), 0.42, 0.56)
    colour = m.mix(m.sum("MAXIMUM", vein, thin * 0.7), colour, m.mix(n, (0.52, 0.49, 0.43), (0.74, 0.71, 0.64)))
    m.out(base=colour, rough=0.52 + 0.2 * fine, spec=0.42, height=[(fine, 0.00012), (n, 0.0006), (vein, 0.0002)])
    round_ = sheet("pebble", lambda u, v: (0.0235 * math.sin(math.pi * v) ** 0.92 * math.cos(2 * math.pi * u), 0.0170 * math.sin(math.pi * v) ** 0.92 * math.sin(2 * math.pi * u), -0.0098 * math.cos(math.pi * v)), 40, 20, m.mat, True)
    return uneven(settled(round_), 0.0030, 0.026, 6, 2)


def moon_snail(size=0.0235):
    """The shell of a moon snail: a tube that grows as it winds. The apex is on the z axis and looks up."""
    m = Mat("shell")
    uv, o = m.at("UV"), m.at()
    round_, along = uv.part(0), uv.part(1)
    lines = m.noise(m.at(of=uv, scale=(1.2, 190, 1)), 1.0, 3, 0.7)
    colour = m.mix(m.step(along, 0.45, 1.0), (0.30, 0.225, 0.20), (0.60, 0.455, 0.315))
    colour = m.mix(m.step(lines, 0.38, 0.66) * 0.6, colour, (0.36, 0.225, 0.135))
    pale = m.step(m.sum("ABSOLUTE", round_ - 0.21 + (m.noise(o, 120, 3) - 0.5) * 0.03), 0.060, 0.025)
    colour = m.mix(m.sum("MAXIMUM", pale, m.step(m.sum("ABSOLUTE", round_ - 0.93), 0.13, 0.03)) * 0.7, colour, (0.68, 0.60, 0.48))
    m.out(base=colour, rough=0.30 + 0.30 * m.step(m.noise(o, 95, 5, 0.7), 0.40, 0.65), spec=0.5, height=[(lines, 0.00022), (m.noise(o, 60, 3), 0.0003)])
    turns, grow = 3.6, math.log(2.75) / (2 * math.pi)

    def at(u, v):
        th = 2 * math.pi * turns * (v - 1)
        k = size * math.exp(grow * th)
        th += math.radians(205)  # (which way it opens)
        a = -2 * math.pi * u
        # round outside, flatter against the whorl before it, and a little higher than wide
        away = 0.47 + 0.53 * math.cos(a) * (1.0 if math.cos(a) > 0 else 0.86)
        up = 0.53 * math.sin(a) - 0.60
        return (k * away * math.cos(th), k * away * math.sin(th), k * up)

    o = sheet("shell", at, 18, 64, m.mat, True)
    s = o.modifiers.new("thick", "SOLIDIFY")
    s.thickness, s.offset = 0.0009, -1
    return o


def rest(o, x, y, turn, sunk=0.0):
    """Lay something down at x, y, turned (degrees, about x, y and z), so that its lowest point touches z = 0,
    or is `sunk` metres below, for what bears on more than one point."""
    e = mathutils.Euler([math.radians(a) for a in turn])
    m = e.to_matrix()
    o.rotation_euler, o.location = e, (x, y, -sunk - min((m @ v.co).z for v in o.data.vertices))
    return o


VASE = [(0.0, 0.0022), (0.0150, 0.0022), (0.0166, 0.0), (0.0192, 0.0), (0.0204, 0.0022), (0.0262, 0.0100), (0.0318, 0.0230), (0.0334, 0.0350), (0.0312, 0.0480), (0.0245, 0.0605), (0.0155, 0.0705), (0.0104, 0.0790), (0.0092, 0.0880), (0.0104, 0.0950), (0.0128, 0.0992)]


def shelf(turn=0, who=None):
    """A walnut board on two brass straps, and a few things that have come to live on it."""
    L, D, T = 0.56, 0.138, 0.023
    made = [_plank(L, D, T, live_walnut(T))]
    metal = brass("strap", 0.22, 0.26)
    for x, a in ((-0.185, 0.4), (0.183, -0.6)):
        for o in bracket(metal, T):
            o.location = (x + o.location[0], o.location[1], o.location[2])
            made.append(o)

    # three books: one stands, and the others lean on it
    page = leaves("shelf leaves", (0.75, 0.655, 0.49), 0.5)

    def upright(name, size, cover, seed, tilt, x, y, yaw=0.0, soft=False):
        """`x` is where the lower left corner of its back stands."""
        L_, W_, T_ = size
        o = book(name, L_, W_, T_, cover, page, seed, soft, 0.04, knock=0.8)
        a = math.radians(tilt)
        o.rotation_euler = (0, math.pi / 2 - a, math.radians(yaw))
        o.location = (x + T_ / 2 * math.cos(a) - L_ / 2 * math.sin(a), y, T_ / 2 * math.sin(a) + L_ / 2 * math.cos(a))
        made.append(o)
        # where its right side is, at a height
        return lambda z: x + T_ * math.cos(a) - (z - T_ * math.sin(a)) * math.tan(a)

    s1, s2, s3 = (0.166, 0.112, 0.0215), (0.150, 0.102, 0.0145), (0.138, 0.094, 0.0105)
    c1 = bookcloth("shelf cover 1", (0.030, 0.034, 0.036), s1, spine_art("ISLANDS", s1[0], s1[2], 6.0, x=-22, ornament=62), fade=0.3, move=0.2, coarse=0.11)
    c2 = bookcloth("shelf cover 2", (0.50, 0.43, 0.32), s2, spine_art("DUSK", s2[0], s2[2], 4.4, x=-30), 0.0, fade=0.2, move=0.6)
    c3 = bookcloth("shelf cover 3", (0.30, 0.088, 0.038), s3, None, fade=0.5, move=0.9, coarse=0.13)
    side = upright("standing", s1, c1, 31, 0.0, -0.236, -0.066)
    top = lambda size, a: (size[0] * math.sin(math.radians(a)), size[0] * math.cos(math.radians(a)))
    out, up = top(s2, 5.5)
    side = upright("leaning", s2, c2, 37, 5.5, side(up) + out + 0.0004, -0.062, 1.5)
    out, up = top(s3, 9.5)
    upright("leaning more", s3, c3, 41, 9.5, side(up) + out + 0.0004, -0.066, -1.0)

    fingers = lambda q: (q[0] + 0.00017 * math.sin(q[1] * 1150 + 2.2 * math.sin(q[1] * 95)) * min(1, max(0, q[1] - 0.004) * 150), q[1])
    vase = turned("vase", [tuple(q) for q in VASE[:4]] + [fingers(q) for q in curve(VASE[4:], fine=5)] + curve([(0.0128, 0.0992), (0.0120, 0.0998), (0.0104, 0.0982), (0.0078, 0.0940), (0.0066, 0.0870), (0.0078, 0.0780), (0.0060, 0.0600), (0.0, 0.0560)], fine=2)[1:], stoneware("bud vase", SLATE, foot=0.005, speck=1.5, shine=0.27), 52, 0.0010, 4, 0.02)
    vase.location = (0.092, -0.064, 0)
    made.append(vase)
    made += honesty((0.092, -0.064, 0))
    # (the shell lies as it would come to lie: on its lip and its last whorl)
    made += [rest(pebble(), -0.030, -0.086, (0, 0, -22), 0.0005), rest(moon_snail(), 0.212, -0.086, (54.6, 22.2, -40), 0.0002)]
    # the middle of its back is the origin: as much above it as below
    for o in made:
        o.location = (o.location[0], o.location[1], o.location[2] - 0.058)
    return made
