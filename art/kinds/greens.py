# Plants grown leaf by leaf: one that trails, and one that stands tall and thin.
#
# A leaf is painted by where on the leaf one is (how far out from the midrib, how far along), not by where it is in the
# room. That is kept in UV maps of their own, "on" and "own", beside the plain first one, which whoever unwraps the plant
# for the browser is free to write over.
import random

from forms import _uv
from kinds.stuff import *  # noqa: F403 (and forms, craft, Mat)
from mathutils.bvhtree import BVHTree
from nodes import S


# ---- growing ---------------------------------------------------------------------------------------------------
class Grown:
    """Many leaves, or many stems, as one mesh."""

    def __init__(self):
        self.v, self.f, self.on, self.own = [], [], [], []

    def more(self, v, f, on, own):
        n = len(self.v)
        self.v += [tuple(p) for p in v]
        self.f += [tuple(i + n for i in q) for q in f]
        self.on += [tuple(p) for p in on]
        self.own += [tuple(own)] * len(v) if np.ndim(own) == 1 else [tuple(p) for p in own]

    def mesh(self, name, mat):
        o = add(name, self.v, self.f, mat, True)
        for layer, what in (("UVMap", self.on), ("on", self.on), ("own", self.own)):
            _uv(o, what, layer)
        return o


def told(m, layer):
    """What a plant's own map says here, as two numbers."""
    p = S(m, m.new("ShaderNodeUVMap", uv_map=layer).outputs[0])
    return p.part(0), p.part(1)


def spot(m, x, y, z=0.0):
    """A place put together from three numbers."""
    n = m.new("ShaderNodeCombineXYZ")
    for i, k in zip(n.inputs, (x, y, z)):
        m.put(i, k)
    return S(m, n.outputs[0])


def grid(nu, nv, closed=False):
    w = nu if closed else nu + 1
    return [(j * w + i, j * w + (i + 1) % w, (j + 1) * w + (i + 1) % w, (j + 1) * w + i) for j in range(nv) for i in range(nu)]


def unit(v):
    v = np.asarray(v, dtype=float)
    return v / max(np.linalg.norm(v), 1e-12)


def evenly(path, step):
    """The same line with its points `step` apart."""
    p = np.array([tuple(q) for q in path], dtype=float)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(3, round(run[-1] / step))
    at = np.linspace(0, run[-1], n + 1)
    return np.stack([np.interp(at, run, p[:, k]) for k in range(3)], 1), at


def cord(path, radius, sides=7):
    """A round stalk along a path, closed at its end: (points, faces, how far along each point is)."""
    p = np.asarray(path, dtype=float)
    way = np.gradient(p, axis=0)
    way /= np.maximum(np.linalg.norm(way, axis=1, keepdims=True), 1e-12)
    side = unit(np.cross(way[0], (0.31, 0.83, 0.47)))
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    a = 2 * np.pi * np.arange(sides) / sides
    v = []
    for q, w, r in zip(p, way, radius):
        side = unit(side - w * side.dot(w))
        v.append(q + r * (np.cos(a)[:, None] * side + np.sin(a)[:, None] * np.cross(w, side)))
    f = grid(sides, len(p) - 1, True) + [tuple(range((len(p) - 1) * sides, len(p) * sides)), tuple(reversed(range(sides)))]
    return np.concatenate(v), f, np.repeat(run, sides)


def heaped(r, z, seed=0, feet=()):
    """How high the soil in a pot stands at (x, y): heaped a little toward the middle and round whatever grows out of it
    (`feet`), in clods and crumbs, and sunk along the wall, where it is watered."""

    def high(x, y):
        v = math.hypot(x, y) / r
        p = Vector((x, y, seed * 0.37))
        n = mathutils.noise.noise
        h = 0.003 * (1 - v * v) - 0.003 * v**8 + 0.0026 * n(p * 60) + 0.0034 * abs(n(p * 150)) + 0.0016 * n(p * 330)
        return z + h + 0.003 * min(1, sum(math.exp(-((x - a) ** 2 + (y - b) ** 2) / 0.0002) for a, b in feet))

    return high


def earth(r, high, mat, round_=64, rings=22):
    def at(u, v):
        x, y = r * v * math.cos(2 * math.pi * u), r * v * math.sin(2 * math.pi * u)
        return (x, y, high(x, y))

    return sheet("soil", at, round_, rings, mat, True)


def watered(mat, tint, much=0.2):
    """A pot that has been in use: its glaze ran a little when it was fired, and water has dried on it, under the rim and
    round the foot."""
    m = Mat.__new__(Mat)
    m.mat, m.nt, m.b = mat, mat.node_tree, mat.node_tree.nodes["Principled BSDF"]
    was, dull = (S(m, m.b.inputs[k].links[0].from_socket) for k in ("Base Color", "Roughness"))
    high = m.at().part(2)
    ran = m.noise(m.at(scale=(1, 1, 0.16)), 48, 5, 0.66)
    cloud = m.noise(m.at(), 30, 5, 0.62)
    colour = m.mix(1.0, was, m.mix(0.5 * ran + 0.5 * cloud, (0.60, 0.62, 0.62), (1.38, 1.34, 1.30)), "MULTIPLY")
    drip = m.noise(m.at(scale=(1, 1, 0.05)), 75, 4, 0.7)
    wet = m.sum("MAXIMUM", m.step(high + 0.06 * (drip - 0.5), 0.034, 0.010), m.step(high + 0.13 * (drip - 0.5), 0.128, 0.170) * m.step(drip, 0.46, 0.62))
    film = wet * m.step(cloud, 0.30, 0.62)
    m.put(m.b.inputs["Base Color"], m.mix(film * much, colour, tint))
    m.put(m.b.inputs["Roughness"], dull + 0.22 * film + 0.08 * (ran - 0.5))
    return mat


def soil(name="soil"):
    m = Mat(name)
    p = m.at(scale=1 / 0.42)
    d = m.scan("farm_soil", at=p)
    wet = m.step(m.noise(m.at(), 30, 3), 0.35, 0.65)
    colour = m.mix(0.75, d, m.toned(d, (0.062, 0.043, 0.030), 1.0))
    colour = m.mix(1.0, colour, m.mix(wet, (1.25, 1.2, 1.15), (0.62, 0.60, 0.58)), "MULTIPLY")
    husk = m.step(m.noise(m.at(scale=(1, 0.25, 1), turn=(0, 0, 40)), 420, 2), 0.66, 0.70)  # threads of coir
    colour = m.mix(husk * 0.7, colour, (0.10, 0.062, 0.036))
    h = m.grey(m.scan("farm_soil", "Displacement", p))
    return m.out(base=colour, rough=0.93, spec=0.2, height=[(h, 0.004), (m.noise(m.at(), 900, 3, 0.7), 0.0005)])


def stones(name, spots, mat, fine=2, seed=0):
    """Small stones, each its own shape: `spots` are (x, y, z, size). Which stone it is, is told in the map "own"."""
    import bmesh

    g, rnd = Grown(), random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=fine, radius=1)
    ball = np.array([tuple(v.co) for v in bm.verts])
    f = [tuple(v.index for v in q.verts) for q in bm.faces]
    bm.free()
    for i, (x, y, z, size) in enumerate(spots):
        lumps = np.array([mathutils.noise.fractal(Vector(p) * 0.9 + Vector((i * 5.1, seed, 2)), 1, 2, 2) for p in ball])
        q = ball * (1 + 0.32 * lumps[:, None]) * (rnd.uniform(0.85, 1.2), rnd.uniform(0.65, 0.95), rnd.uniform(0.5, 0.75)) * size / 2
        q = q @ np.array(mathutils.Euler((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(0, 6.3))).to_matrix())
        g.more(q + (x, y, z), f, ball[:, :2], (rnd.random(), rnd.random()))
    return g.mesh(name, mat)


def litter(high, r, seed, many=75):
    """What lies loose on the soil: crumbs of it, and the white grit that keeps it airy."""
    crumbs = stones("crumbs", scattered(many, r, high, (0.0020, 0.0065), seed), None, 1, seed)
    m = Mat("crumbs")
    which, other = told(m, "own")
    grain = m.noise(m.at(), 900, 3, 0.7)
    dark_ = m.mix(other, (0.030, 0.020, 0.014), (0.105, 0.068, 0.043))
    colour = m.mix(m.step(which, 0.80, 0.81), dark_, m.mix(other, (0.50, 0.47, 0.42), (0.68, 0.66, 0.61)))
    m.out(base=m.mix(1.0, colour, m.mix(grain, (0.6, 0.6, 0.6), (1.3, 1.3, 1.3)), "MULTIPLY"), rough=0.92, spec=0.2, height=(grain, 0.0005))
    crumbs.data.materials.append(m.mat)
    return crumbs


def stone(name="stone"):
    """River stones, washed: grey, sand, white, and one that is nearly black."""
    m = Mat(name)
    which, other = told(m, "own")
    colour = m.ramp(which, (0.0, (0.30, 0.27, 0.23)), (0.3, (0.42, 0.37, 0.30)), (0.55, (0.20, 0.19, 0.18)), (0.75, (0.52, 0.48, 0.42)), (1.0, (0.08, 0.078, 0.078)))
    p = m.at() + spot(m, which, other)
    grain = m.noise(p, 520, 5, 0.7)
    vein = m.step(m.noise(m.at(scale=(1, 3, 1), of=p), 90, 3, 0.6, 1.5), 0.56, 0.62)
    colour = m.mix(1.0, colour, m.mix(grain, (0.62, 0.62, 0.62), (1.35, 1.34, 1.32)), "MULTIPLY")
    colour = m.mix(vein * 0.3, colour, (0.60, 0.56, 0.50))
    colour = m.mix(m.corner(0.006) * 0.7, colour, (0.05, 0.034, 0.023))
    return m.out(base=colour, rough=0.55 + 0.2 * grain, spec=0.4, height=[(grain, 0.00025)])


def scattered(n, most, high, size, seed, keep_off=()):
    """Places for n small things on the soil within `most` of its middle, none on another: (x, y, z, size)."""
    rnd, out = random.Random(seed), []
    for _ in range(n * 40):
        if len(out) == n:
            break
        a, r, s = rnd.uniform(0, 2 * math.pi), most * math.sqrt(rnd.random()), rnd.uniform(*size)
        x, y = r * math.cos(a), r * math.sin(a)
        if all(math.hypot(x - q[0], y - q[1]) > 0.46 * (s + q[3]) for q in [*out, *keep_off]):
            out.append((x, y, high(x, y) + s * 0.12, s))
    return out


# ---- the one that trails ---------------------------------------------------------------------------------------
# One half of a pothos leaf of length 1: from where its stalk comes in, back round the lobe, and up to the tip.
HALF = np.array([tuple(p)[:2] for p in curve([
    (0.012, 0.0, 0), (0.06, -0.052, 0), (0.145, -0.098, 0), (0.245, -0.092, 0), (0.33, -0.03, 0), (0.382, 0.085, 0), (0.395, 0.25, 0),
    (0.365, 0.40, 0), (0.302, 0.55, 0), (0.212, 0.695, 0), (0.118, 0.82, 0), (0.050, 0.905, 0), (0.019, 0.958, 0), (0.003, 1.0, 0)], fine=8)])
ACROSS = np.array([-1, -0.84, -0.58, -0.30, -0.075, 0, 0.075, 0.30, 0.58, 0.84, 1])
MID = len(ACROSS) // 2

# its rows, closest where its edge bends; a small leaf does with fewer
ALONG = np.array([0, 0.035, 0.075, 0.115, 0.16, 0.215, 0.285, 0.37, 0.465, 0.56, 0.655, 0.745, 0.825, 0.895, 0.95, 1])
FEWER = np.array([0, 0.05, 0.11, 0.175, 0.26, 0.37, 0.50, 0.63, 0.76, 0.88, 0.95, 1])


def pothos(length, wide=1.0, fold=0.22, cup=0.26, droop=0.7, twist=0.0, wave=0.02, crush=0.03, seed=0):
    """A leaf lying along y from the origin, its face up. Its rows follow the side veins: out and forward from the
    midrib, the first ones back into the lobes. Returns (points, how far out and how far along each of them is)."""
    rnd = random.Random(seed)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(HALF, axis=0), axis=1))])
    run /= run[-1]
    v = ALONG if length > 0.036 else FEWER
    ex, ey = np.interp(v, run, HALF[:, 0]), np.interp(v, run, HALF[:, 1])
    mid = v**2.9
    a = np.abs(ACROSS)[None]
    lop = np.where(ACROSS < 0, 1 + 0.07 * rnd.uniform(-1, 1), 1 + 0.07 * rnd.uniform(-1, 1))[None]
    # out along a bent line, as a vein goes: steeply at first, then toward the tip
    cx, cy = 0.60 * ex, mid + 0.27 * (ey - mid)
    x = 2 * a * (1 - a) * cx[:, None] + a * a * ex[:, None]
    y = (1 - a) ** 2 * mid[:, None] + 2 * a * (1 - a) * cy[:, None] + a * a * ey[:, None]
    x = x * np.sign(ACROSS)[None] * lop * wide
    out = np.abs(x) / 0.4
    p1, p2, p3 = (rnd.uniform(0, 6.28) for _ in range(3))
    ripple = np.sin(y * 9 + p1 + np.sign(x) * p2) + 0.6 * np.sin(y * 17 + p3 + np.sign(x) * 2)
    h = 0.4 * (fold * out - cup * out**2) + wave * ripple * out**2 * (1.1 - y)
    h += crush * np.array([mathutils.noise.noise(Vector((q, w, seed * 1.7)) * 5) for q, w in zip(x.ravel(), y.ravel())]).reshape(x.shape)
    turn = twist * np.clip(y, 0, 1)
    x, h = x * np.cos(turn) - h * np.sin(turn), x * np.sin(turn) + h * np.cos(turn)
    # along its length it bends down, most near the tip
    s = np.linspace(-0.2, 1.05, 126)
    bend = -droop * np.clip(s, 0, 2) ** 1.6 - 0.5 * np.clip(s - 0.86, 0, 1) * 5 * rnd.uniform(0.2, 1)
    cy_, cz_ = np.cumsum(np.cos(bend)) * 0.01, np.cumsum(np.sin(bend)) * 0.01
    zero = np.interp(0, s, cy_), np.interp(0, s, cz_)
    b = np.interp(y, s, bend)
    pts = np.stack([x, np.interp(y, s, cy_) - zero[0] - h * np.sin(b), np.interp(y, s, cz_) - zero[1] + h * np.cos(b)], -1)
    on = np.stack(np.broadcast_arrays(ACROSS[None], v[:, None]), -1)
    return pts.reshape(-1, 3) * length, on.reshape(-1, 2)


def variegated(name="pothos"):
    """The skin of a pothos leaf. "on" says how far out (-1..1) and how far along (0..1), "own" its chance and its age:
    0 just unfolded … 0.8 old, above that yellow and then dry."""
    m = Mat(name)
    out, along = told(m, "on")
    chance, age = told(m, "own")
    side = m.step(out, -0.001, 0.001)
    far = m.sum("ABSOLUTE", out)
    k = chance * 37.0 + side * 5.0
    # streaks run out along the side veins, as the tissue grew: broad drifts of cream, broken into flecks
    drift = m.noise(spot(m, far * 0.9, along * 6.5, k), 1.0, 2, 0.5)
    fleck = m.noise(spot(m, far * 3.4, along * 52 + m.noise(spot(m, far * 5, along * 9, k), 1.0, 2) * 3.0, k), 1.0, 5, 0.62)
    much = m.ramp(chance, (0.0, 0.0), (0.25, 0.32), (0.75, 0.55), (1.0, 1.0)) * 0.30 - 0.185
    cream = m.step(fleck * 0.72 + drift * 0.42 + much, 0.600, 0.632)
    sage = m.step(fleck * 0.50 + drift * 0.62 + much + 0.045, 0.560, 0.595)
    grain = m.noise(spot(m, far * 6, along * 80, k + 3.0), 1.0, 4, 0.65)
    young = m.step(age, 0.42, 0.05)
    deep = m.mix(young, m.mix(grain, (0.018, 0.052, 0.014), (0.040, 0.098, 0.026)), (0.105, 0.215, 0.034))
    grey = m.mix(young, m.mix(grain, (0.12, 0.205, 0.082), (0.19, 0.285, 0.125)), (0.23, 0.36, 0.085))
    pale = m.mix(young, m.mix(grain, (0.50, 0.555, 0.30), (0.66, 0.69, 0.43)), (0.56, 0.63, 0.26))
    colour = m.mix(cream, m.mix(sage, deep, grey), pale)
    # veins: the midrib, and side veins that leave it by turns
    rib = m.step(far, 0.055, 0.012) * m.step(along, 1.02, 0.55)
    way = m.sum("FRACT", along * (8.5 + 4.0 * chance) + side * 0.47 + m.noise(spot(m, far * 2, along * 5, k), 1.0, 2) * 0.9)
    vein = m.step(m.sum("ABSOLUTE", way - 0.5), 0.11, 0.0) * m.step(far, 1.0, 0.35)
    colour = m.mix(rib * 0.75, colour, m.mix(young, (0.24, 0.34, 0.12), (0.36, 0.48, 0.16)))
    colour = m.mix(vein * 0.16, colour, (0.22, 0.32, 0.11))
    rim = m.step(far, 0.965, 0.995)
    colour = m.mix(rim * 0.5, colour, (0.42, 0.46, 0.22))
    # age: yellow first, then brown and dry from the tip and the edges in
    ochre = m.step(age + 0.12 * (drift - 0.5), 0.84, 0.90)
    colour = m.mix(ochre, colour, m.mix(grain, (0.42, 0.30, 0.045), (0.62, 0.48, 0.10)))
    end = along + 0.07 * far + 0.13 * (grain - 0.5) + 0.05 * (drift - 0.5) - m.step(chance, 0.90, 0.80) - m.step(age, 0.6, 0.4)  # a few have a dry tip
    colour = m.mix(m.step(end, 0.83, 0.93) * 0.7, colour, (0.42, 0.36, 0.09))
    dry = m.sum("MAXIMUM", m.step(age, 0.94, 0.97), m.step(end, 0.915, 0.945))
    browns = (0.26, (0.09, 0.056, 0.034)), (0.44, (0.25, 0.165, 0.094)), (0.60, (0.43, 0.32, 0.195)), (0.75, (0.52, 0.42, 0.27))
    husk = m.ramp(m.noise(spot(m, far * 2.5, along * 11, k), 1.0, 5, 0.72), *browns)
    husk = m.mix(vein * 0.6, husk, (0.09, 0.052, 0.03))
    colour = m.mix(dry, colour, husk)
    p = m.at()
    sore = m.step(m.cells(p, 95), 0.16, 0.10) * m.step(m.noise(p, 23, 2), 0.60, 0.66) * m.step(age, 0.35, 0.6)
    colour = m.mix(sore * 0.8, colour, (0.15, 0.085, 0.035))
    dust = m.step(m.noise(p, 55, 5, 0.65), 0.45, 0.75)
    colour = m.mix(dust * 0.07, colour, (0.45, 0.43, 0.38))
    wax = m.noise(p, 260, 4, 0.6)
    quilt = m.step(m.sum("ABSOLUTE", way - 0.5), 0.0, 0.42)
    m.out(
        base=colour,
        rough=0.20 + 0.14 * wax + 0.17 * dust + 0.40 * dry + 0.12 * sore,
        spec=0.55,
        height=[
            (quilt * m.step(far, 1.0, 0.45) * m.step(drift, 0.30, 0.62, 0.25, 1.0), 0.00030 + 0.0003 * chance),  # here more, there less
            (1.0 - rib, 0.0007),
            (m.noise(p, 130, 3), 0.0010),
            (grain, 0.00007),
            (m.noise(p, 120, 4, 0.6) * dry, 0.0022),
        ],
    )
    lit = m.mix(1.0, colour, m.mix(dry, (1.5, 1.45, 0.55), (1.0, 0.8, 0.55)), "MULTIPLY")
    return m.through(m.mix(1.0, lit, (0.02, 0.03, 0.0), "ADD"), 0.32)


def stalk(name="stalk"):
    """Stems and leaf stalks. "on" says how young it is there and how far along, "own" its chance and how woody a joint."""
    m = Mat(name)
    young, along = told(m, "on")
    chance, joint = told(m, "own")
    p = m.at()
    streak = m.noise(spot(m, chance * 40.0, along * 1.5, 0.0) + p * 260.0, 1.0, 3, 0.6)
    colour = m.mix(young, m.mix(streak, (0.085, 0.145, 0.040), (0.21, 0.29, 0.10)), m.mix(streak, (0.20, 0.31, 0.07), (0.40, 0.48, 0.18)))
    cork = m.step(joint + 0.5 * (m.noise(p, 700, 3) - 0.5), 0.42, 0.75)
    colour = m.mix(cork * 0.85, colour, m.mix(streak, (0.10, 0.058, 0.028), (0.26, 0.165, 0.085)))
    m.out(base=colour, rough=0.38 + 0.35 * cork + 0.1 * streak, spec=0.45, height=[(streak, 0.00015), (cork, 0.0002)])
    return m.through(m.mix(1.0, colour, (1.3, 1.35, 0.7), "MULTIPLY"), 0.10)


# The potter's pot for it: a round belly on a turned foot (radius, height), outside and then in.
FOOTED = [(0.031, 0.0), (0.0385, 0.0), (0.0400, 0.0015), (0.0395, 0.007), (0.0375, 0.013), (0.0400, 0.0185), (0.0500, 0.028), (0.0600, 0.042),
          (0.0665, 0.060), (0.0690, 0.079), (0.0680, 0.097), (0.0652, 0.112), (0.0640, 0.120), (0.0652, 0.1262), (0.0648, 0.1292), (0.0628, 0.1300)]
RIM = 0.130


def girth(z):
    """How far out the footed pot reaches at a height (above it: nothing)."""
    r = np.interp(z, [h for _, h in FOOTED[3:14]], [r for r, _ in FOOTED[3:14]])
    return np.where(z > RIM + 0.001, 0.0, r)


def footed(glaze):
    foot = [(0.0, 0.0075), (0.026, 0.0070), (0.0295, 0.0045), (0.031, 0.0)]
    out = [tuple(p)[:2] for p in curve([(r, h, 0) for r, h in FOOTED], fine=3)]
    lip = [(0.0628, 0.1300, 0), (0.0606, 0.1290, 0), (0.0594, 0.1250, 0), (0.0590, 0.119, 0), (0.0605, 0.107, 0), (0.0615, 0.096, 0)]
    inside = [tuple(p)[:2] for p in curve(lip, fine=4)]
    return turned("pot", foot[:-1] + out + inside[1:], glaze, steps=72, wander=0.0009, seed=3, fine=0.009)


# Each stem: which way it leaves the pot (0 right, -90 front), how high it climbs first, how far it hangs (the height it
# ends at, or nothing for down to the table), how far it then runs and how much it turns on the way, how far from the
# middle it stands. `up` are young ones that have not come to the rim yet.
STEMS = [
    dict(way=-128, climb=0.026, run=0.180, turn=-62, off=0.034),
    dict(way=-50, climb=0.020, run=0.085, turn=48, off=0.036),
    dict(way=194, climb=0.030, end=0.030, off=0.030),
    dict(way=10, climb=0.024, run=0.125, turn=-52, off=0.031),
    dict(way=-86, climb=0.022, end=0.060, off=0.030),
    dict(way=62, climb=0.030, run=0.050, turn=35, off=0.028),
    dict(way=128, climb=0.030, end=0.052, off=0.030),
    dict(way=-160, climb=0.044, end=0.096, off=0.018),
    dict(way=38, climb=0.036, end=0.104, off=0.018),
    dict(way=-105, climb=0.058, off=0.008, up=True),
    dict(way=80, climb=0.088, off=0.012, up=True),
]
SPENT = {(2, 3): 1.0, (3, 3): 0.875}  # which leaves (stem, joint) have dried up, or are yellowing
EARTH = 0.113  # how high the soil stands in it
THICK = 0.0014  # half the thickness of a stem


def stem_path(way, climb, off, run=0.0, turn=0.0, end=0.0, up=False, seed=0):
    """A stem out of the soil, over the rim, down beside the pot and out along the table."""
    rnd = random.Random(seed)
    a = math.radians(way)

    def at(r, z, bend=0.0):
        b = a + bend
        return (r * math.cos(b), r * math.sin(b), z)

    w = lambda k=0.12: rnd.uniform(-k, k)
    p = [at(off * 0.7, EARTH - 0.006, w(0.4)), at(off, EARTH + 0.012, w(0.3))]
    if up:
        p += [at(off + 0.010, EARTH + 0.45 * climb, w()), at(off + 0.024, EARTH + climb, w())]
        return p
    p += [at(0.5 * (off + 0.055), RIM + climb * 0.80, w()), at(0.0615, RIM + climb * 0.72, w(0.06)), at(0.0755, RIM + 0.002, w(0.05))]
    if end:
        down = np.linspace(RIM - 0.03, end, max(2, round((RIM - 0.03 - end) / 0.03) + 1))
        p += [at(float(girth(z)) + 0.0085 + 0.004 * k, float(z), w(0.10)) for k, z in enumerate(down)]
        p += [at(math.hypot(*p[-1][:2]) + 0.013, end - 0.003, w(0.08))]
        return p
    p += [at(0.0775, 0.095, w(0.05)), at(0.0785, 0.055, w(0.06)), at(0.084, 0.022, w(0.05)), at(0.099, 0.0045, w(0.03))]
    x, y, _ = p[-1]
    n = max(2, round(run / 0.026))
    for k in range(1, n + 1):
        h = a + math.radians(turn) * (k / n) ** 0.8 + w(0.16)
        x, y = x + run / n * math.cos(h), y + run / n * math.sin(h)
        rise = 0.0035 * rnd.random() if k < n - 1 else 0.004 + 0.009 * (k - n + 1)
        p.append((x, y, THICK + 0.0003 + rise))
    return p


def off_the_pot(p, clear):
    """Points that are in the pot or the table come out of it, by the shortest way for something that hangs beside it."""
    r = np.hypot(p[:, 0], p[:, 1])
    want = girth(p[:, 2]) + clear
    push = np.where((r > 0.0615) & (r < want), want / np.maximum(r, 1e-6), 1.0)
    p = p.copy()
    p[:, 0] *= push
    p[:, 1] *= push
    p[:, 2] = np.maximum(p[:, 2], clear)
    return p


def rested(p):
    """A leaf that meets the table or the pot gives way, and lies against it."""
    p = p.copy()
    k = 0.0016
    z = p[:, 2] - 0.0007
    p[:, 2] = 0.0007 + 0.5 * (z + np.sqrt(z * z + k * k))
    r = np.hypot(p[:, 0], p[:, 1])
    want = girth(p[:, 2]) + 0.0012
    d = r - want
    near = np.where((r > 0.0615) & (p[:, 2] < RIM + 0.001), want + 0.5 * (d + np.sqrt(d * d + k * k)), r)
    p[:, :2] *= (near / np.maximum(r, 1e-6))[:, None]
    return p


def grown_trailing(leaves, stalks, stems, seed):
    """Sets every stem, then a leaf at each of its joints, each turned until it is in nobody's way."""
    rnd = random.Random(seed)
    paths, there = [], []
    for i, how in enumerate(stems):
        p, run = evenly(curve(stem_path(seed=seed * 31 + i, **how), fine=8), 0.0065)
        for _ in range(4):
            p[2:-1] = 0.5 * p[2:-1] + 0.25 * (p[1:-2] + p[3:])
            p = off_the_pot(p, THICK + 0.0004)
        paths.append((p, run))
    for i, (p, run) in enumerate(paths):
        n, long_ = len(p), run[-1]
        # a joint every inch or so, closer together toward the tip
        joints, s = [], 0.022 + rnd.uniform(0, 0.008)
        while s < long_ - 0.004:
            joints.append(s)
            s += (0.033 if s < long_ - 0.07 else 0.022) * rnd.uniform(0.85, 1.15)
        near = np.exp(-((run[:, None] - np.array(joints)[None]) / 0.0024) ** 2).max(1)
        young = np.clip(1 - (long_ - run) / 0.13, 0, 1)
        side = np.cross(np.gradient(p, axis=0), (0, 0, 1.0))
        side /= np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
        zig = np.interp(run, joints, [0.0009 * (-1) ** k for k in range(len(joints))])
        p = off_the_pot(p + side * zig[:, None], THICK + 0.0004)
        thick = THICK * (1.06 - 0.42 * young) * (1 + 0.33 * near)
        thick[-1] *= 0.5
        v, f, s_ = cord(p, thick, 7)
        g = lambda a: np.repeat(a, 7)
        chance = rnd.random()
        stalks.more(v, f, np.stack([g(young), s_ / 0.02], 1), np.stack([np.full(len(v), chance), g(near * (1 - 0.8 * young))], 1))
        there.append(BVHTree.FromPolygons(v.tolist(), f))
        paths[i] = (p, run, joints)
    for i, (p, run, joints) in enumerate(paths):
        turn = rnd.choice((-1, 1))
        for k, s in enumerate(joints):
            to_tip = run[-1] - s
            last = k == len(joints) - 1
            root = p[-1] if last else np.array([np.interp(s, run, p[:, c]) for c in range(3)])
            on = unit([np.interp(min(s + 0.006, run[-1]), run, p[:, c]) - np.interp(s - 0.006, run, p[:, c]) for c in range(3)])
            turn = -turn
            leaf(leaves, stalks, there, rnd, root, on, turn, 0.0 if last else to_tip, last, 1000 * i + k, SPENT.get((i, k)))


def held_up(rnd, loose, root, on, turn, size, last):
    """How a leaf might hold itself at a joint: where its face looks, where its tip points, which way its stalk sets out and
    how long that is. `loose` is how far it may stray from what it would like best."""
    j = lambda: np.array([rnd.gauss(0, loose) for _ in range(3)])
    r = math.hypot(root[0], root[1])
    away = np.array([root[0], root[1], 0]) / r
    sky = np.array([0, 0, 1.0])
    if root[2] > RIM - 0.012 and r < 0.064:  # it stands up out of the pot on a long stalk, and looks up and out
        face = unit(sky + (0, -0.22, 0) + 0.45 * away + 0.35 * j())
        side = unit(np.cross(on, sky) * turn + 0.7 * away + 1e-3)
        to = unit(0.9 * side + 0.5 * away + 0.05 * on + 0.5 * j())
        way, long_ = unit(0.75 * side + 0.95 * sky + 0.3 * j()), size * rnd.uniform(0.75, 1.15)
    elif root[2] < 0.02:  # on the table: out to the side and forward, its face to the light
        face = unit(sky + (0, -0.12, 0) + 0.12 * away + 0.30 * j())
        side = unit(np.cross(on, sky) * turn)
        to = unit(0.85 * side + 0.70 * on * (1, 1, 0.2) + 0.35 * j() * (1, 1, 0.4))
        way, long_ = unit(0.75 * side + 0.5 * on * (1, 1, 0) + 0.62 * sky + 0.25 * j()), size * rnd.uniform(0.38, 0.62)
    else:  # it hangs: its face outward and a little up, its tip down
        face = unit(away + 0.62 * sky + (0, -0.1, 0) + 0.28 * j())
        side = unit(np.cross(on, away) * turn)
        to = unit(0.62 * side + 0.80 * on - 0.35 * sky + 0.35 * j())
        way, long_ = unit(0.6 * side + 0.75 * away + 0.2 * on + 0.75 * sky + 0.25 * j()), size * rnd.uniform(0.50, 0.85)
    if last:  # the newest goes on where the stem was going, still half rolled
        to, way, long_ = unit(on + 0.25 * j() + 0.25 * sky), on, 0.004
    return face, unit(to - face * to.dot(face)), way, long_


def shaped(rnd, age, lying, last):
    """What shape a leaf of this age has, for pothos()."""
    if age > 0.93:  # dried up
        return dict(wide=0.8, fold=1.6, cup=3.0, droop=1.7, twist=1.0, wave=0.05, crush=0.15)
    fold = float(np.interp(age, [0, 0.2, 0.6], [1.5, 0.55, 0.24])) * rnd.uniform(0.8, 1.2)
    droop = rnd.uniform(0.35, 1.05) * (0.5 if lying else 1)
    wide, cup = rnd.uniform(0.84, 1.08) * (0.62 if last else 1), fold * rnd.uniform(0.75, 1.35)
    return dict(wide=wide, fold=fold, cup=cup, droop=droop, twist=rnd.gauss(0, 0.22), wave=rnd.uniform(0.008, 0.028))


def leaf_stalk(root, base, way, to, face, mid, long_, size):
    """From the joint, round, and in under the leaf along its midrib (`mid`), thinning out there."""
    q = np.linspace(0, 1, 10)[:, None]
    a, b, d = root + way * long_ * 0.55, base - to * long_ * 0.30 - face * 0.0012, mid[2] - face * 0.0007
    line = (1 - q) ** 3 * root + 3 * q * (1 - q) ** 2 * a + 3 * q * q * (1 - q) * b + q**3 * d
    line = np.concatenate([line, [mid[len(mid) // 2] - face * 0.0006, mid[len(mid) * 2 // 3] - face * 0.0004]])
    return cord(line, 0.0003 + 0.00085 * np.linspace(1, 0, len(line)) ** 0.6 * (size / 0.05) ** 0.5, 5)


def leaf(leaves, stalks, there, rnd, root, on, turn, to_tip, last, seed, spent=None):
    """One leaf on its stalk. It tries one way of holding itself after another until it goes through nothing that is
    `there` already."""
    size = np.interp(to_tip, [0, 0.03, 0.10, 0.22, 0.34], [0.022, 0.030, 0.043, 0.054, 0.060]) * rnd.uniform(0.80, 1.20)
    age = float(np.interp(to_tip, [0, 0.03, 0.10, 0.25], [0.02, 0.12, 0.42, 0.72])) * rnd.uniform(0.9, 1.05)
    if spent:
        age, size = spent, size * 0.85
    best = None
    for go in range(120):
        face, to, way, long_ = held_up(rnd, min(1.1, 0.12 + go / 48 * 0.9), root, on, turn, size, last)
        pts, uv = pothos(size, seed=seed, **shaped(rnd, age, root[2] < 0.02, last))
        base = root + way * long_
        base[2] = max(base[2], 0.004)
        pts = rested(pts @ np.stack([np.cross(to, face), to, face]) + base)
        blade = grid(len(ACROSS) - 1, len(pts) // len(ACROSS) - 1)
        sv, sf, sr = leaf_stalk(root, base, way, to, face, pts.reshape(-1, len(ACROSS), 3)[:, MID], long_, size)
        trees = [BVHTree.FromPolygons(pts.tolist(), blade)]
        if not last:  # (the stalk without its two ends, which touch what they grow from)
            trees.append(BVHTree.FromPolygons(sv[10:55].tolist(), grid(5, 8, True)))
        bad = sum(len(t.overlap(o)) for t in trees for o in there)
        r = np.hypot(pts[:, 0], pts[:, 1])
        bad += 3 * int(((r < 0.0615) & (pts[:, 2] < EARTH + 0.006)).sum())  # not in the soil
        bad += 3 * int(((np.abs(r - 0.062) < 0.005) & (pts[:, 2] < RIM + 0.002)).sum())  # nor through the rim
        bad += 2 * max(0.0, -0.1 - to.dot(way))  # a stalk does not double back
        if best is None or bad < best[0]:
            best = (bad, pts, uv, blade, sv, sf, sr, trees)
        if bad < 0.05:
            break
    _, pts, uv, blade, sv, sf, sr, trees = best
    there += trees
    chance, young = rnd.random(), 1 - min(age / 0.6, 1)
    leaves.more(pts, blade, uv, (chance, age))
    same = np.ones(len(sv))
    stalks.more(sv, sf, np.stack([same * (0.35 + 0.65 * young), sr / 0.02], 1), np.stack([same * chance, np.clip(0.55 - sr / 0.004, 0, 1)], 1))


def trailing_plant(turn=0, who=None, seed=19):
    pot = footed(watered(stoneware("oat", OAT, foot=0.0125), (0.34, 0.27, 0.19), 0.22))
    high = heaped(0.0612, EARTH, 2)
    leaves, stalks = Grown(), Grown()
    grown_trailing(leaves, stalks, STEMS, seed)
    return [pot, earth(0.0612, high, soil()), litter(high, 0.054, 3), leaves.mesh("leaves", variegated()), stalks.mesh("stems", stalk())]


# ---- the tall one ----------------------------------------------------------------------------------------------
# How wide a blade is on its way up, 1 at its widest.
SWORD = np.array([tuple(p)[:2] for p in curve([
    (0, 0.44, 0), (0.12, 0.53, 0), (0.30, 0.79, 0), (0.46, 0.97, 0), (0.57, 1.0, 0), (0.69, 0.87, 0), (0.80, 0.62, 0), (0.89, 0.36, 0),
    (0.95, 0.16, 0), (0.98, 0.06, 0), (1.0, 0.022, 0)], fine=6)])


def sword(root, way, lean, bow, length, width, face, twist=0.3, deep=1.0, dried=0.02, seed=0, rows=34):
    """One blade: stiff, thick in the middle and thin at its edges, a gutter below that opens out higher up. `way` is
    where it leans (degrees), `lean` how much at its foot and `bow` how much more at its tip, `face` where its hollow side
    looks, `dried` how much of its tip has withered (all of it: an old sheath). Front and back are one closed ring.
    Returns (points, faces, and what banded() asks for)."""
    rnd = random.Random(seed)
    if dried > 0.5:
        rows = 14
    t = np.linspace(0, 1, rows + 1) ** 0.96
    wide = np.interp(t, SWORD[:, 0], SWORD[:, 1]) * width
    a, f0 = math.radians(way), math.radians(face)
    tilt = np.radians(lean + bow * t**1.5 + 420 * dried * np.clip(t - 1 + dried, 0, 1) * (dried < 0.5))
    out = np.array([math.cos(a), math.sin(a), 0])
    along = np.sin(tilt)[:, None] * out + np.cos(tilt)[:, None] * np.array([0, 0, 1.0])
    drift = 0.02 * np.sin(t * rnd.uniform(3, 6) + rnd.uniform(0, 6))
    along += drift[:, None] * np.array([-math.sin(a), math.cos(a), 0])
    mid = np.asarray(root) + np.concatenate([[np.zeros(3)], np.cumsum(along[:-1] * np.diff(t)[:, None], 0)]) * length
    turned_ = f0 + twist * (t - 0.2) + 0.10 * np.sin(t * 5 + rnd.uniform(0, 6))
    look = np.stack([np.cos(turned_), np.sin(turned_), 0 * t], 1)
    look -= along * (look * along).sum(1, keepdims=True)
    look /= np.linalg.norm(look, axis=1, keepdims=True)
    across = np.cross(along, look)
    s = np.array([-1, -0.93, -0.72, -0.4, 0, 0.4, 0.72, 0.93, 1])
    hollow = np.interp(t, [0, 0.2, 0.5, 0.85, 1], [1.25, 1.0, 0.68, 0.50, 0.8]) * deep
    thick = np.interp(t, [0, 0.2, 0.6, 0.9, 0.985, 1], [0.0075, 0.0056, 0.0036, 0.0024, 0.0017, 0.0009]) * (width / 0.036) ** 0.5
    pts, on, edge = [], [], []
    q1, q2, q3 = (rnd.uniform(0, 6.28) for _ in range(3))
    for i in range(rows + 1):
        r = wide[i] / 2 / math.sin(hollow[i])
        wav = 0.0013 * s**2 * (np.sin(t[i] * 13 + q1 + s * q2) + 0.5 * np.sin(t[i] * 29 + q3 - s * 2)) * min(1, wide[i] / 0.02)
        x = r * np.sin(hollow[i] * s)
        y = -r * (np.cos(hollow[i] * s) - math.cos(hollow[i])) + wav
        nx, ny = -np.sin(hollow[i] * s), np.cos(hollow[i] * s)
        half = 0.5 * thick[i] * np.sqrt(np.maximum(1 - np.abs(s) ** 2.4, 0.03))
        for d, order in ((1, slice(None)), (-1, slice(None, None, -1))):
            px, py = (x + d * nx * half)[order], (y + d * ny * half)[order]
            pts += list(mid[i] + px[:, None] * across[i] + py[:, None] * look[i])
            on += [(u * wide[i] / 2 + (0 if d > 0 else 0.5), t[i] * length) for u in s[order]]
            edge += [((1 - abs(u)) * wide[i] / 2, min(1.0, t[i] + dried)) for u in s[order]]
    n = 2 * len(s)
    return np.array(pts), grid(n, rows, True) + [tuple(range(rows * n, (rows + 1) * n))], on, edge


def banded(name="snake"):
    """The skin of a snake plant. "on" is where on the blade in metres (its back half a metre over, and each blade a
    stretch further along, so that no two have the same bands), "own" how far in from the edge and how far up (0..1)."""
    m = Mat(name)
    x, y = told(m, "on")
    from_edge, up = told(m, "own")
    # bands across it, whose edges run out into fine teeth along the fibres
    tooth = (m.noise(spot(m, x * 620.0, y * 34.0, 0.0), 1.0, 3, 0.6) - 0.5) * 0.021 + (m.noise(spot(m, x * 1900.0, y * 90.0, 0.0), 1.0, 2, 0.6) - 0.5) * 0.008
    sway = (m.noise(spot(m, x * 70.0, y * 20.0, 3.0), 1.0, 2) - 0.5) * 0.024
    band = m.noise(spot(m, x * 14.0, (y + tooth + sway) * 88.0, 0.0), 1.0, 2, 0.55) + 0.30 * (m.noise(spot(m, x * 700.0, y * 110.0, 1.0), 1.0, 4, 0.68) - 0.5)
    more = m.noise(spot(m, 0.3, y * 13.0, 9.0), 1.0, 1) - 0.5
    band = band + 0.30 * more
    dark_ = 0.62 * m.step(band, 0.470, 0.515) + 0.38 * m.step(band, 0.40, 0.62)
    fibre = m.noise(spot(m, x * 2400.0, y * 30.0, 0.0), 1.0, 3, 0.6)
    mott = m.noise(spot(m, x * 230.0, y * 60.0, 0.0), 1.0, 4, 0.65)
    pale = m.mix(mott, (0.17, 0.225, 0.145), (0.40, 0.445, 0.325))
    deep = m.mix(mott, (0.013, 0.034, 0.017), (0.040, 0.078, 0.036))
    colour = m.mix(dark_ * 0.93, pale, deep)
    colour = m.mix(m.step(up, 0.22, 0.02) * 0.75, colour, m.mix(mott, (0.050, 0.095, 0.034), (0.11, 0.165, 0.062)))
    colour = m.mix(1.0, colour, m.mix(fibre, (0.80, 0.82, 0.80), (1.18, 1.16, 1.18)), "MULTIPLY")
    colour = m.mix(1.0, colour, m.mix(m.noise(spot(m, x * 45.0, y * 9.0, 7.0), 1.0, 3), (0.74, 0.76, 0.76), (1.26, 1.24, 1.2)), "MULTIPLY")
    scurf = m.step(m.noise(spot(m, x * 3100.0, y * 170.0, 0.0), 1.0, 2), 0.62, 0.72)  # fine pale dashes along the fibres
    colour = m.mix(scurf * 0.22, colour, (0.40, 0.43, 0.34))
    # the yellow margin: its inner line wavers, with a stripe or two broken loose
    line = from_edge + (m.noise(spot(m, x * 60.0, y * 22.0, 5.0), 1.0, 3) - 0.5) * 0.0085 + (m.noise(spot(m, x * 2000.0, y * 22.0, 0.0), 1.0, 2) - 0.5) * 0.0020
    gold = m.step(line, 0.0024, 0.0016)
    straw = m.mix(mott, (0.31, 0.34, 0.145), (0.60, 0.56, 0.31))
    colour = m.mix(gold * m.step(up, 0.02, 0.22, 0.45, 0.94), colour, m.mix(m.step(fibre, 0.42, 0.75, 0.0, 0.75), straw, (0.17, 0.23, 0.09)))
    # the tip has dried
    p = m.at()
    tip = m.step(up + 0.020 * (fibre - 0.5) + 0.02 * (mott - 0.5), 0.985, 1.0)
    colour = m.mix(m.step(up + 0.03 * (mott - 0.5), 0.955, 0.99) * 0.6, colour, (0.33, 0.28, 0.10))
    colour = m.mix(tip, colour, m.mix(fibre, (0.095, 0.070, 0.048), (0.33, 0.265, 0.185)))
    colour = m.mix(m.step(p.part(2) + 0.016 * (mott - 0.5), BED + 0.013, BED + 0.003) * 0.85, colour, (0.055, 0.040, 0.027))  # earth on its foot
    # dust lies in the gutter and where nobody wipes; drops of hard water have dried to spots
    dust = m.step(m.noise(p, 34, 5, 0.65), 0.42, 0.72) * m.step(m.facing().part(2), -0.1, 0.35)
    chalk = m.step(m.cells(p, 210), 0.24, 0.14) * m.step(m.noise(p, 26, 2), 0.52, 0.62)
    colour = m.mix(m.sum("MAXIMUM", dust * 0.26, chalk * 0.30), colour, (0.46, 0.44, 0.39))
    m.out(
        base=colour,
        rough=0.23 + 0.16 * mott + 0.22 * dust + 0.15 * chalk + 0.30 * tip,
        spec=0.5,
        coat=0.12,
        coat_rough=0.3,
        height=[(fibre, 0.00010), (m.noise(spot(m, x * 330.0, y * 9.0, 0.0), 1.0, 2), 0.0009), (m.noise(p, 60, 3), 0.0012), (1.0 - tip, 0.0003)],
    )
    return m.through(m.mix(1.0, colour, (1.5, 1.5, 0.7), "MULTIPLY"), 0.12)


# The blades: where each stands in the pot, which way it leans, how much at its foot and more at its tip, how long and
# wide it is, where its hollow side looks. Three crowns, each a fan with its youngest in the middle.
BLADES = [
    # the old one
    dict(root=(-0.012, 0.004), way=20, lean=2, bow=5, length=0.375, width=0.037, face=-105, twist=0.5),
    dict(root=(-0.026, 0.002), way=182, lean=5, bow=10, length=0.330, width=0.040, face=-15, twist=-0.45),
    dict(root=(0.008, -0.008), way=-20, lean=6, bow=6, length=0.300, width=0.038, face=-160, twist=0.6),
    dict(root=(-0.034, -0.012), way=205, lean=11, bow=22, length=0.235, width=0.036, face=-10, twist=0.35),
    dict(root=(-0.012, -0.020), way=-95, lean=6, bow=9, length=0.215, width=0.032, face=112, twist=-0.5),
    # behind it, to the right
    dict(root=(0.024, 0.020), way=60, lean=4, bow=7, length=0.345, width=0.034, face=-110, twist=-0.6),
    dict(root=(0.036, 0.010), way=5, lean=9, bow=14, length=0.285, width=0.036, face=175, twist=0.3, dried=0.075),
    dict(root=(0.008, 0.032), way=110, lean=7, bow=8, length=0.270, width=0.035, face=-70, twist=0.4),
    # and the young ones in front, one of which leans right out
    dict(root=(0.026, -0.026), way=-48, lean=17, bow=30, length=0.215, width=0.030, face=135, twist=0.5),
    dict(root=(0.014, -0.034), way=-80, lean=5, bow=6, length=0.130, width=0.021, face=60, twist=0.5, deep=1.3),
    dict(root=(-0.036, 0.024), way=140, lean=10, bow=10, length=0.190, width=0.030, face=-45, twist=-0.4),
    # and what is left of the first leaves, dry round their feet
    dict(root=(-0.045, -0.006), way=182, lean=11, bow=26, length=0.046, width=0.017, face=5, dried=1.0, deep=1.2),
    dict(root=(0.034, -0.032), way=-46, lean=13, bow=34, length=0.040, width=0.015, face=130, dried=1.0, deep=1.2),
]
BED = 0.152  # how high the soil stands in its pot


def cylinder(glaze):
    """The taller pot: nearly straight, a little wider above, the lines of the potter's fingers still in it."""
    foot = [(0.0, 0.0065), (0.036, 0.0060), (0.0405, 0.0040), (0.0420, 0.0004)]
    out = curve([(0.0425, 0.0, 0), (0.0490, 0.0, 0), (0.0510, 0.0016, 0), (0.0520, 0.007, 0), (0.0552, 0.020, 0), (0.0585, 0.045, 0), (0.0612, 0.085, 0),
                 (0.0632, 0.125, 0), (0.0645, 0.154, 0), (0.0655, 0.1635, 0), (0.0648, 0.1675, 0), (0.0630, 0.168, 0)], fine=8)
    clear = lambda z: min(1, max(0, (z - 0.022) / 0.02)) * min(1, max(0, (0.160 - z) / 0.01))  # not at the foot, nor at the rim
    rings = [(p.x + 0.0010 * clear(p.y) * mathutils.noise.noise(Vector((p.y * 130, 3.3, 0))), p.y) for p in out]
    inside = [tuple(p)[:2] for p in curve([(0.0630, 0.168, 0), (0.0608, 0.1665, 0), (0.0600, 0.162, 0), (0.0592, 0.150, 0), (0.0585, 0.138, 0)], fine=4)]
    return turned("pot", foot + rings + inside[1:], glaze, steps=72, wander=0.0013, seed=8, fine=0.006)


def snake_plant(turn=0, who=None, seed=2):
    pot = cylinder(watered(stoneware("moss", (0.085, 0.105, 0.058), foot=0.011, shine=0.22, speck=1.3), (0.40, 0.40, 0.35), 0.22))
    high = heaped(0.0602, BED, 5, [b["root"] for b in BLADES])
    g = Grown()
    for i, how in enumerate(BLADES):
        x, y = how["root"]
        v, f, on, own = sword(**{**how, "root": (x, y, BED - 0.006)}, seed=seed * 50 + i)
        g.more(v, f, [(u, w + 1.7 * i) for u, w in on], own)
    feet = [(b["root"][0], b["root"][1], 0, 0.026) for b in BLADES]
    pebbles = stones("pebbles", scattered(13, 0.050, high, (0.008, 0.017), 5, feet), stone(), 3, 1)
    return [pot, earth(0.0602, high, soil(), 80, 30), g.mesh("blades", banded()), pebbles, litter(high, 0.055, 6, 190)]
