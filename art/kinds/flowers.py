# Flowers in a vase, and candles.
import random

from forms import _uv
from kinds.stuff import *  # noqa: F403 (and forms, craft, Mat)
from nodes import S

# ---- tulips ---------------------------------------------------------------------------------------------------
# A petal is one curved sheet, not a shell: that is how light comes through it, and what bakes it (art/bake.py) knows a
# sheet when it sees one and lights both its sides. Its thickness shows in how it is coloured along its edge.
#
# How a petal stands, from where it is fixed to its tip, as (how far from the middle, how high) in a flower 6 cm high:
SHUT = [(0.0022, 0.0), (0.0112, 0.0002), (0.0192, 0.0085), (0.0218, 0.0220), (0.0194, 0.0365), (0.0132, 0.0500), (0.0050, 0.0600)]
CUP = [(0.0022, 0.0), (0.0118, 0.0000), (0.0216, 0.0082), (0.0262, 0.0220), (0.0258, 0.0365), (0.0222, 0.0490), (0.0192, 0.0590)]
WIDE = [(0.0022, 0.0), (0.0130, 0.0002), (0.0262, 0.0062), (0.0372, 0.0190), (0.0440, 0.0325), (0.0505, 0.0430), (0.0590, 0.0490)]

ACROSS, ALONG = 10, 18  # how finely a petal is made: its outline runs mostly along it


def broad(t, point):
    """How wide a petal is, from its foot to its tip: `point` near 1 ends it like an arch, near 0.6 round."""
    if t < 0.5:
        return between([0.17, 0.50, 0.80, 0.95, 1.0], t * 2)
    return (1 - ((t - 0.5) * 2) ** 2.3) ** point


def between(row, t):
    """What a row of numbers (or points) says at t, from 0 to 1, along a smooth line."""
    t = min(max(t, 0.0), 1.0) * (len(row) - 1)
    i = min(int(t), len(row) - 2)
    a, b, c, d = (Vector(p) if isinstance(p, tuple) else p for p in (row[max(i - 1, 0)], row[i], row[i + 1], row[min(i + 2, len(row) - 1)]))
    t -= i
    return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3)


def petal(rnd, turn, open_, inner, age, nu=ACROSS, nv=ALONG):
    """The points of one petal round an upright axis, (nu + 1) by (nv + 1). `open_` 0 is a bud, 0.5 a cup, 1 flat open;
    `age` makes its edge wavy and its tip curl."""
    a, b, k = (SHUT, CUP, open_ * 2) if open_ < 0.5 else (CUP, WIDE, open_ * 2 - 1)
    line = [tuple(Vector(p).lerp(Vector(q), k)) for p, q in zip(a, b)]
    wide = (0.0225 if inner else 0.0238) * rnd.uniform(0.94, 1.05)
    long_ = rnd.uniform(0.95, 1.04)
    point = rnd.uniform(0.68, 0.92) if inner else rnd.uniform(0.80, 1.05)
    seed = Vector((rnd.uniform(0, 90), rnd.uniform(0, 90), rnd.uniform(0, 90)))
    lean, waves, phase = rnd.uniform(-0.10, 0.10), rnd.uniform(1.6, 2.6), rnd.uniform(0, 6.28)
    out = []
    for j in range(nv + 1):
        t = 1 - (1 - j / nv) ** 1.35  # closer together toward the tip, where the outline turns
        p, q = between(line, t), between(line, min(1, t + 0.01)) - between(line, max(0, t - 0.01))
        r, z = p.x + (-0.0011 if inner else 0.0009) * min(1, t * 4), p.y * long_
        w = wide * max(0.012, broad(t, point))
        q.normalize()
        # across, it bends round the middle of the flower: the more it is shut, the closer it hugs
        bend = r * (1.04 if inner else 1.10) * (1 - open_) + (0.021 + 0.012 * open_) * open_
        bend = max(bend, 0.006, w * 0.62)
        to = Vector((-1, 0)).lerp(Vector((-q.y, q.x)), 0.55).normalized()  # toward the middle
        for i in range(nu + 1):
            u = 2 * i / nu - 1
            s = u * w / bend
            deep = bend * (1 - math.cos(s)) - 0.0011 * (1 - abs(u)) ** 2 * math.sin(math.pi * min(1, t * 1.1))  # a keel down its middle
            edge = abs(u) ** 2.4 * t
            deep += edge * (0.0007 + 0.0022 * age) * math.sin(waves * 6.28 * t + phase + (1.9 if u > 0 else 0))
            deep += mathutils.noise.noise(seed + Vector((u * 1.3, t * 2.6, 0))) * (0.0010 + 0.0022 * age) * min(1, t * 2)
            deep -= u * 0.0011 * min(1, t * 3) * (1 - open_)  # each one lies over the next with one side, and under with the other
            side = bend * math.sin(s) + lean * w * t * t + u * abs(u) ** 5 * 0.0011 * mathutils.noise.noise(seed + Vector((u, t * 9, 5)))
            v = Vector((r + to.x * deep, side, z + to.y * deep))
            c, d = math.cos(turn), math.sin(turn)
            out.append(Vector((v.x * c - v.y * d, v.x * d + v.y * c, v.z)))
    return out


def fallen(rnd):
    """One that has dropped, and lies on its back beside the vase."""
    p = petal(rnd, 0.0, 0.62, False, 0.5)
    roll = mathutils.Euler((0.16, math.radians(68), 0.0)).to_matrix()
    p = [roll @ q for q in p]
    low = min(q.z for q in p)
    spin = mathutils.Matrix.Rotation(math.radians(205), 3, "Z")
    return [spin @ Vector((q.x, q.y, q.z - low + 0.0002)) + Vector((0.098, -0.062, 0)) for q in p]


def sheets(name, grids, mat):
    """One mesh of many sheets, each (points, nu, nv). The UV of the nth lies in the square from (n, 0): u across, v along."""
    v, f, uv = [], [], []
    for n, (p, nu, nv) in enumerate(grids):
        o, w = len(v), nu + 1
        v += p
        uv += [(n + 0.02 + 0.96 * i / nu, 0.02 + 0.96 * j / nv) for j in range(nv + 1) for i in range(w)]
        f += [(o + j * w + i, o + j * w + i + 1, o + (j + 1) * w + i + 1, o + (j + 1) * w + i) for j in range(nv) for i in range(nu)]
    return _uv(add(name, v, f, mat, True), uv)


def petals_of(name, tint, blush, foot, age=0.0, green=0.0):
    """What a petal is made of: fine streaks from its foot to its tip, a blush along its middle, a pale edge, a green or
    yellow foot. Silky, not shiny."""
    m = Mat(name)
    uv = m.at("UV")
    n, x = m.sum("FLOOR", uv.part(0)), m.sum("FRACT", uv.part(0))
    y = uv.part(1)
    own, flower = chance_of(m, n), chance_of(m, m.sum("FLOOR", n / 6.0) + 0.37)
    off = m.sum("ABSOLUTE", x * 2.0 - 1.0)
    lines = m.noise(m.at("UV", scale=(1, 0.030, 1)), 105, 4, 0.6)
    broadly = m.noise(m.at("UV", scale=(1, 0.10, 1)), 13, 3, 0.55)
    soft = m.noise(m.at("UV", scale=(1, 0.22, 1)), 7, 3, 0.55)
    cloud = m.noise(m.at(), 60, 4, 0.6)
    # the blush runs up the middle in feathers, and gives out toward the edge
    flame = m.step(off + (lines - 0.5) * 0.45 + (broadly - 0.5) * 1.0 + m.step(y, 0.50, 1.0) * 0.45 + (flower - 0.5) * 0.4, 1.0, 0.05)
    colour = m.mix(flame * 0.80, tint, blush)
    colour = m.mix(1.0, colour, m.mix(own, (0.93, 0.90, 0.88), (1.06, 1.08, 1.10)), "MULTIPLY")
    colour = m.mix(1.0, colour, m.mix(flower, (1.03, 0.93, 0.97), (0.99, 1.09, 1.00)), "MULTIPLY")  # some pinker, some yellower
    pale = tuple(min(1, c * 1.12 + 0.10) for c in tint)
    colour = m.mix(m.step(off + (lines - 0.5) * 0.25, 0.70, 0.99) * 0.65, colour, pale)
    colour = m.mix(m.step(lines, 0.46, 0.72) * 0.30, colour, m.mix(1.0, colour, (0.92, 0.76, 0.70), "MULTIPLY"))
    colour = m.mix(m.step(lines, 0.46, 0.24) * 0.20, colour, pale)
    colour = m.mix(m.step(y + (lines - 0.5) * 0.30 + off * 0.08, 0.36, 0.06) * 0.9, colour, foot)
    if green:  # a bud is still green up its middle
        colour = m.mix(m.step(off + (lines - 0.5) * 0.5 + (broadly - 0.5) * 0.3 + y * 0.30, 0.46, 0.08) * green, colour, foot)
    if age:  # going thin and brown at the edge
        dry = m.step(off * 0.5 + y * 0.5 + (cloud - 0.5) * 0.5, 0.90, 1.08)
        colour = m.mix(dry * age * 0.8, colour, (0.42, 0.22, 0.09))
    rib = m.step(off, 0.10, 0.0) * m.step(y, 1.0, 0.7)
    m.out(base=colour, rough=0.40 + 0.12 * lines, spec=0.36, sheen=0.12, sheen_rough=0.4, height=[(lines, 0.00007), (broadly, 0.0005), (1.0 - rib, 0.0005), (soft, 0.0010)])
    return m.through(m.mix(1.0, colour, (1.05, 1.0, 0.92), "MULTIPLY"), 0.40)


def chance_of(m, value):
    """A number of its own for every whole number."""
    n = m.new("ShaderNodeTexWhiteNoise")
    n.noise_dimensions = "1D"
    m.put(n.inputs["W"], value)
    return S(m, n.outputs["Value"])


def leafy(name="tulip leaf", tint=(0.135, 0.205, 0.100)):
    """A tulip's leaf: grey-green with a bloom on it that rubs off, veins all running one way, its foot pale."""
    m = Mat(name)
    uv = m.at("UV")
    x, y = m.sum("FRACT", uv.part(0)), uv.part(1)
    off = m.sum("ABSOLUTE", x * 2.0 - 1.0)
    veins = m.noise(m.at("UV", scale=(1, 0.012, 1)), 70, 3, 0.6)
    bloom = m.noise(m.at(), 30, 6, 0.68)
    big = m.noise(m.at(), 24, 3)
    bloom = m.step(bloom + (veins - 0.5) * 0.25, 0.38, 0.62)
    colour = m.mix(1.0, tint, m.mix(big, (0.76, 0.82, 0.74), (1.24, 1.18, 1.20)), "MULTIPLY")
    colour = m.mix(m.step(veins, 0.50, 0.70) * 0.40, colour, (0.245, 0.33, 0.150))
    colour = m.mix(m.step(veins, 0.46, 0.28) * 0.35, colour, tuple(c * 0.55 for c in tint))
    colour = m.mix(bloom * 0.62, colour, (0.285, 0.345, 0.285))
    colour = m.mix(m.step(off, 0.94, 0.99) * 0.6, colour, (0.40, 0.45, 0.28))
    colour = m.mix(m.step(y, 0.30, 0.02) * 0.75, colour, (0.38, 0.45, 0.24))
    colour = m.mix(m.step(y + (big - 0.5) * 0.10, 0.955, 0.985) * 0.85, colour, (0.36, 0.25, 0.10))
    m.out(base=colour, rough=0.36 + 0.24 * bloom, spec=0.42, height=[(veins, 0.00030), (m.step(off, 0.07, 0.0), 0.0004), (big, 0.0012)])
    return m.through((0.21, 0.34, 0.06), 0.24)


def stemmy(name="tulip stem"):
    m = Mat(name)
    p = m.at()
    n, long_ = m.noise(p, 26, 4, 0.6), m.noise(m.at("UV", scale=(1, 5, 1)), 14, 4, 0.6)
    bloom = m.step(m.noise(p, 75, 5, 0.65), 0.40, 0.66)
    colour = m.mix(m.step(n, 0.3, 0.7), (0.150, 0.225, 0.090), (0.265, 0.345, 0.155))
    colour = m.mix(m.step(long_, 0.45, 0.70) * 0.35, colour, (0.33, 0.40, 0.20))
    colour = m.mix(bloom * 0.40, colour, (0.32, 0.39, 0.30))
    return m.out(base=colour, rough=0.36 + 0.20 * bloom, spec=0.42, flesh=0.12, flesh_deep=0.002, height=[(long_, 0.0002), (n, 0.0006)])


def leaf(path, wide, face, fold=1.1, wave=0.5, twist=0.0, seed=0, nu=10, nv=28):
    """The points of a leaf along a path. `face` is the way its upper side looks at its foot; `fold` how far it is folded
    along its middle there; `wave` how much its edges go up and down."""
    p = curve(path, fine=16)
    out = []
    side = None
    for j in range(nv + 1):
        t = j / nv
        k = t * (len(p) - 1)
        i = min(int(k), len(p) - 2)
        at = p[i].lerp(p[i + 1], k - i)
        way = (p[min(i + 2, len(p) - 1)] - p[max(i - 1, 0)]).normalized()
        side = way.cross(Vector(face)).normalized() if side is None else (side - way * side.dot(way)).normalized()
        up = side.cross(way)
        a = twist * t * t
        s, n = side * math.cos(a) + up * math.sin(a), up * math.cos(a) - side * math.sin(a)
        w = wide * between([0.42, 0.62, 0.86, 1.0, 0.99, 0.88, 0.68, 0.40, 0.015], t)
        f = fold * (1 - t) ** 1.3 + 0.24
        for i in range(nu + 1):
            u = 2 * i / nu - 1
            turn = abs(u) * f * 0.75  # round at the middle, not a crease
            x = w * u * math.cos(turn)
            h = w * abs(u) * math.sin(turn)
            h += wave * w * 0.34 * abs(u) ** 2 * t ** 0.5 * math.sin(t * 13 + seed * 2.1 + (2.2 if u > 0 else 0)) * (1 - t * 0.4)
            h += w * 0.10 * math.sin(u * 9 + seed) * (1 - t) ** 0.5 * (1 - u * u)  # ribs
            h += w * 0.34 * mathutils.noise.noise(Vector((u * 0.9, t * 5, seed * 7.7)))
            out.append(over_the_rim(at + s * x + n * h))
    return out, nu, nv


def over_the_rim(p):
    """Keeps a point of a leaf inside the neck of the vase until it is over the rim, and off the rim after that."""
    r, z = math.hypot(p.x, p.y), p.z
    if z < TOP + 0.0015 and r > 0.0405:  # hanging down outside
        return p
    room = NECK - 0.0012 if z < TOP - 0.004 else NECK - 0.0012 + 0.006 * min(1, max(0, (z - TOP + 0.004) / 0.006))
    if z < TOP + 0.002 and r > room:
        return Vector((p.x * room / r, p.y * room / r, z))
    return p


def frame(axis, spin):
    """Turns what was built upright so that it points along `axis`."""
    return Vector((0, 0, 1)).rotation_difference(Vector(axis)).to_matrix() @ mathutils.Matrix.Rotation(spin, 3, "Z")


TOP, NECK = 0.1650, 0.0300  # of the vase: how high its rim is, and how wide it is inside its neck
# The bunch, as it was put in by hand: at which side of the neck each stem leaves the vase (degrees), what it passes
# through, where its flower sits, which way that looks, how open it is, how old, how large, and how far it is turned.
BUNCH = [
    dict(rim=95, by=((0.010, 0.030, 0.262),), to=(0.016, 0.036, 0.372), look=(0.10, 0.02, 1), open=0.16, age=0.1, size=1.04, spin=0.3),
    dict(rim=200, by=((-0.040, -0.004, 0.245),), to=(-0.052, -0.006, 0.344), look=(-0.06, -0.14, 1), open=0.34, age=0.3, size=1.06, spin=1.2),
    dict(rim=330, by=((0.044, -0.018, 0.232),), to=(0.068, -0.026, 0.310), look=(0.24, -0.20, 1), open=0.24, age=0.2, size=1.0, spin=2.2),
    dict(rim=262, by=((-0.004, -0.042, 0.222),), to=(-0.008, -0.060, 0.276), look=(0.04, -0.50, 1), open=0.66, age=0.45, size=1.06, spin=0.1),
    dict(rim=30, by=((0.054, 0.026, 0.236),), to=(0.100, 0.038, 0.322), look=(0.36, 0.05, 1), open=0.0, age=0.0, size=0.80, spin=0.9),
    dict(rim=165, by=((-0.052, 0.016, 0.226), (-0.080, 0.020, 0.264)), to=(-0.124, 0.008, 0.244), look=(-0.52, -0.28, -0.80), open=0.30, age=0.5, size=1.0, spin=0.6),
    dict(rim=125, by=((-0.018, 0.044, 0.250),), to=(-0.030, 0.062, 0.328), look=(-0.14, 0.26, 1), open=0.20, age=0.15, size=0.98, spin=2.9),
    dict(rim=60, by=((0.040, 0.044, 0.242),), to=(0.058, 0.066, 0.316), look=(0.20, 0.30, 1), open=0.12, age=0.05, size=0.94, spin=1.7),
    dict(rim=300, by=((0.026, -0.044, 0.212),), to=(0.068, -0.092, 0.262), look=(0.50, -0.55, 0.62), open=0.10, age=0.1, size=0.92, spin=2.5),
]
LEAVES = [
    dict(path=[(-0.008, -0.012, 0.10), (-0.015, -0.020, 0.150), (-0.026, -0.030, 0.198), (-0.052, -0.044, 0.238), (-0.084, -0.056, 0.242), (-0.108, -0.066, 0.216)], wide=0.0195, face=(0.6, 0.8, 0.5), wave=0.6, twist=0.4, seed=1),
    dict(path=[(0.012, -0.010, 0.10), (0.021, -0.013, 0.150), (0.034, -0.022, 0.220), (0.042, -0.034, 0.276), (0.040, -0.052, 0.310)], wide=0.0180, face=(-0.8, 0.5, 0.3), wave=0.6, twist=-0.7, seed=2),
    dict(path=[(-0.014, 0.006, 0.10), (-0.023, 0.008, 0.150), (-0.038, 0.012, 0.235), (-0.040, 0.008, 0.312), (-0.026, -0.004, 0.362)], wide=0.0180, face=(0.9, -0.3, 0.2), wave=0.5, twist=0.8, seed=3),
    dict(path=[(0.012, 0.008, 0.10), (0.021, 0.012, 0.150), (0.040, 0.020, 0.206), (0.074, 0.022, 0.244), (0.108, 0.010, 0.240), (0.128, -0.004, 0.208)], wide=0.0190, face=(-0.8, -0.2, 0.6), wave=0.8, twist=0.6, seed=4),
    dict(path=[(0.002, 0.012, 0.10), (0.004, 0.022, 0.150), (0.010, 0.046, 0.232), (0.022, 0.074, 0.286), (0.036, 0.100, 0.296)], wide=0.0190, face=(0, -1, 0.3), wave=0.5, twist=-0.3, seed=5),
    dict(path=[(0.004, -0.014, 0.10), (0.008, -0.022, 0.150), (0.014, -0.034, 0.192), (0.022, -0.056, 0.208), (0.026, -0.080, 0.190), (0.026, -0.092, 0.160)], wide=0.0160, face=(0, 0.9, 0.5), wave=0.6, twist=-0.5, seed=6),
]


def heart(rnd, open_):
    """What is seen in the middle of an open one: a pale green pistil in three, and six dark stamens round it."""
    green, dust = Mat("pistil"), Mat("anther")
    green.out(base=(0.42, 0.46, 0.17), rough=0.5, spec=0.4)
    n = dust.noise(dust.at(), 900, 3)
    dust.out(base=dust.mix(n, (0.030, 0.016, 0.022), (0.085, 0.055, 0.045)), rough=0.95, spec=0.1, height=(n, 0.0003))
    made = [tube("pistil", [(0, 0, 0.001), (0, 0, 0.010), (0, 0, 0.0195)], [0.0030, 0.0027, 0.0022], green.mat, 9)]
    for k in range(3):
        a = 2.094 * k
        made.append(tube("stigma", [(0, 0, 0.0195), (0.0022 * math.cos(a), 0.0022 * math.sin(a), 0.0212), (0.0040 * math.cos(a), 0.0040 * math.sin(a), 0.0204)], [0.0016, 0.0017, 0.0009], green.mat, 7))
    for k in range(6):
        a, out = 1.047 * k + 0.4 + rnd.uniform(-0.15, 0.15), 0.0075 + 0.004 * open_
        c, s = math.cos(a), math.sin(a)
        h = rnd.uniform(0.0105, 0.0125)
        made.append(tube("filament", [(0.0042 * c, 0.0042 * s, 0.001), (out * c, out * s, h)], [0.0011, 0.0006], green.mat, 6))
        top = (out + 0.0025) * c + rnd.uniform(-0.0015, 0.0015), (out + 0.0025) * s + rnd.uniform(-0.0015, 0.0015), h + 0.0095
        made.append(tube("anther", curve([(out * c, out * s, h - 0.0012), ((out + 0.0012) * c, (out + 0.0012) * s, h + 0.004), top], fine=3), [0.0009, 0.0017, 0.0019, 0.0019, 0.0018, 0.0015, 0.0007], dust.mat, 7))
    return together("heart", made)


def thrown(mat, deep=0.0011):
    """The rings that fingers leave in clay on a wheel, under the glaze."""
    nt = mat.node_tree
    skin = nt.nodes["Principled BSDF"].inputs["Normal"]
    m = Mat.__new__(Mat)
    m.mat, m.nt = mat, nt
    b = nt.nodes.new("ShaderNodeBump")
    b.inputs["Distance"].default_value = deep
    m.put(b.inputs["Height"], m.noise(m.at(scale=(4, 4, 95)), 1.0, 2, 0.6))
    nt.links.new(skin.links[0].from_socket, b.inputs["Normal"])
    nt.links.new(b.outputs[0], skin)
    return mat


def flowers(turn=0, who=None, glaze="slate", bare=0.030):
    """A handful of apricot tulips, none of them the same age, as somebody put them into a vase."""
    rnd = random.Random(7)
    pot = thrown(stoneware("vase", {"oat": OAT, "slate": SLATE, "moss": MOSS, "rust": RUST}[glaze], foot=bare, speck=1.4, shine=0.26))
    side = curve([(0.0345, 0.0), (0.0372, 0.0022), (0.0425, 0.018), (0.0520, 0.048), (0.0590, 0.080), (0.0580, 0.104), (0.0470, 0.1255), (0.0355, 0.1375), (0.0338, 0.149), (0.0372, 0.1615)], fine=6)
    lip = curve([(0.0372, 0.1615), (0.0380, 0.1637), (0.0367, 0.1652), (0.0345, 0.1642)], fine=3)
    in_ = curve([(0.0345, 0.1642), (0.0302, 0.149), (0.0315, 0.1375), (0.0430, 0.1240), (0.0535, 0.104), (0.0545, 0.090)], fine=3)
    vase = turned("vase", [(0, 0.0022), (0.0300, 0.0022), (0.0315, 0.0), *[tuple(p) for p in side], *[tuple(p) for p in lip[1:]], *[tuple(p) for p in in_[1:]]], pot, steps=68, wander=0.0014, seed=3, fine=0.0070)
    water = Mat("water")
    water.out(base=(0.020, 0.026, 0.016), rough=0.03, spec=0.5)
    pool = turned("water", [(0, 0.104), (0.0530, 0.104)], water.mat, steps=40, fine=0.02)

    young = petals_of("petal, young", (0.82, 0.52, 0.34), (0.79, 0.34, 0.235), (0.45, 0.51, 0.23), green=0.75)
    fresh = petals_of("petal", (0.87, 0.55, 0.36), (0.82, 0.30, 0.205), (0.74, 0.67, 0.38))
    old = petals_of("petal, old", (0.88, 0.61, 0.43), (0.82, 0.39, 0.27), (0.80, 0.70, 0.42), age=1.0)
    stem, green = stemmy(), leafy()
    made = [vase, pool]
    grids = {"young": [], "fresh": [], "old": []}
    for t in BUNCH:
        a = math.radians(t["rim"])
        foot = Vector((-0.022 * math.cos(a), -0.022 * math.sin(a), 0.085))
        rim = Vector((0.0240 * math.cos(a), 0.0240 * math.sin(a), 0.158))
        look, to = Vector(t["look"]).normalized(), Vector(t["to"])
        path = curve([foot, rim, *map(Vector, t["by"]), to - look * 0.026, to], fine=6)
        n = len(path)
        made.append(tube("stem", path, [(0.0036 - 0.0007 * i / n + 0.0004 * mathutils.noise.noise(path[i] * 45)) * t["size"] + (0.0006 if i > n - 3 else 0) for i in range(n)], stem, 8))
        turned_ = frame(look, t["spin"])
        which = "young" if t["open"] < 0.2 else "old" if t["age"] > 0.4 else "fresh"
        for k in range(6):
            inner = k % 2 == 1
            o = max(0.0, t["open"] + rnd.uniform(-0.07, 0.07) - (0.10 if inner else 0))
            p = petal(rnd, k * math.pi / 3 + rnd.uniform(-0.09, 0.09), o, inner, t["age"])
            grids[which].append(([to + turned_ @ (q * t["size"]) for q in p], ACROSS, ALONG))
        if t["open"] > 0.42:
            h = heart(rnd, t["open"])
            h.matrix_world = mathutils.Matrix.Translation(to) @ turned_.to_4x4() @ mathutils.Matrix.Scale(t["size"], 4)
            made.append(h)
    grids["old"].append((fallen(rnd), ACROSS, ALONG))
    made += [sheets("petals", g, {"young": young, "fresh": fresh, "old": old}[k]) for k, g in grids.items() if g]
    made.append(sheets("leaves", [leaf(**l) for l in LEAVES], green))
    return made


# ---- candles ---------------------------------------------------------------------------------------------------
def grain_up(o):
    """Turns a thing over in its own space while it stays where it is, so that the grain of its wood runs up it."""
    r = mathutils.Matrix.Rotation(math.radians(90), 4, "Y")  # its own x is up
    o.data.transform(r)
    o.matrix_world = r.inverted()
    return o


def skin(z, *profiles):
    """How far out the outermost of these profiles (radius, height) is, at a height."""
    far = 0.0
    for line in profiles:
        for (r0, z0), (r1, z1) in zip(line, line[1:]):
            if min(z0, z1) <= z <= max(z0, z1):
                far = max(far, r0 + (r1 - r0) * ((z - z0) / (z1 - z0) if z1 != z0 else 0.5), min(r0, r1))
    return far


def beeswax(name="beeswax"):
    """Ivory wax, a little clearer where it has run, with the bloom that comes on it when it stands."""
    m = Mat(name)
    p = m.at()
    big, fine = m.noise(p, 55, 4, 0.6), m.noise(p, 420, 3, 0.6)
    bloom = m.step(m.noise(p, 90, 5, 0.65), 0.42, 0.68)
    colour = m.mix(big, (0.80, 0.66, 0.45), (0.87, 0.76, 0.58))
    colour = m.mix(bloom * 0.35, colour, (0.90, 0.83, 0.70))
    colour = m.mix(m.corner(0.003) * 0.25, colour, (0.78, 0.56, 0.31))
    m.out(base=colour, rough=0.34 + 0.20 * bloom, spec=0.45, flesh=0.35, flesh_deep=0.004, flesh_tint=(1.0, 0.55, 0.25), height=[(big, 0.0006), (fine, 0.00007)])
    return m.through((0.98, 0.70, 0.38), 0.15)


def rim_of(runs, r1, seed):
    """How much higher or lower than it was poured the rim of a candle is, at an angle: it has given way where wax ran."""

    def rim(a):
        d = 0.0016 * mathutils.noise.noise(Vector((math.cos(a) * 1.4, math.sin(a) * 1.4, seed * 3.7)))
        for deg, thick, _ in runs:
            off = (a - math.radians(deg) + math.pi) % (2 * math.pi) - math.pi
            d -= (thick * 1.15) * math.exp(-((off * r1 / (thick * 1.5)) ** 2))
            d += thick * 0.35 * math.exp(-(((abs(off) * r1 - thick * 2.4) / (thick * 0.9)) ** 2))  # and stands up beside it
        return d

    return rim


def run_of(deg, thick, high, down, r1, side, holder, wax, seed):
    """Wax that ran from a rim at the height `high` to `down`, over whatever sticks out on its way, with a drop at its end."""
    a = math.radians(deg)
    steps = max(6, round((high - down) / 0.0016))
    path, fat = [(math.cos(a) * (r1 - 0.0022), math.sin(a) * (r1 - 0.0022), high)], [thick * 0.62]
    r = r1
    for k in range(steps + 1):
        t = k / steps
        z = high - 0.0012 - (high - 0.0012 - down) * t
        want = max(skin(z + d, side, holder) for d in (-0.0015, 0, 0.0015))
        r = want if want > r else max(want, r - 0.0007)  # over an edge it hangs a little before it finds the side again
        b = a + 0.16 * mathutils.noise.noise(Vector((z * 55, deg, seed))) + 0.05 * math.sin(z * 90 + deg)
        f = thick * (0.70 + 0.42 * mathutils.noise.noise(Vector((z * 95, deg * 1.7, seed + 9))) - 0.18 * t)
        left = (1 - t) * (high - down)
        f = max(f, thick * 1.12 * math.exp(-(((left - thick * 0.5) / (thick * 1.5)) ** 2)))
        path.append((math.cos(b) * (r + f * 0.22), math.sin(b) * (r + f * 0.22), z))
        fat.append(f)
    return [tube("run", path, fat, wax, 12), ball("drop", path[-1], (fat[-1] * 0.98, fat[-1] * 0.98, fat[-1] * 1.05), wax)]


def melted(name, lumps, faces):
    """One soft body out of several that run into each other, of so many triangles."""
    o = together(name, lumps)
    k = o.modifiers.new("melt", "REMESH")
    k.mode, k.voxel_size, k.use_smooth_shade = "VOXEL", 0.00055, True
    k = o.modifiers.new("soft", "SMOOTH")
    k.factor, k.iterations = 0.5, 5
    settled(o)
    k = o.modifiers.new("fewer", "DECIMATE")
    k.ratio = min(1, faces / (2 * len(o.data.polygons)))
    settled(o)
    o.data.shade_smooth()
    return o


def wick_of(top, way, rnd):
    """A bent wick, burnt black down to where the wax has kept it."""
    c, s = math.cos(way), math.sin(way)
    path = curve([(0, 0, top - 0.0075), (0.0002 * c, 0.0002 * s, top - 0.002), (0.0011 * c, 0.0011 * s, top + 0.0026), (0.0030 * c, 0.0030 * s, top + 0.0050)], fine=4)
    m = Mat("wick")
    grit = m.noise(m.at(), 1500, 3, 0.7)
    soot = m.step(m.at().part(2), top - 0.0045, top - 0.0015)
    m.out(base=m.mix(soot, (0.30, 0.19, 0.085), m.mix(grit, (0.010, 0.009, 0.008), (0.050, 0.044, 0.040))), rough=0.92, spec=0.2, height=(grit, 0.0003))
    return tube("wick", path, [0.00085 + 0.00022 * rnd.random() for _ in path], m.mat, 8)


def candle(at, foot, top, r0, r1, holder, runs, puddles, bend, wax, seed, faces):
    """A candle that has burnt, from the height `foot` in its `holder` (a profile) to `top`: a cup at its top, the wax that
    `runs` (degrees, how thick, down to what height) and its `puddles` (degrees, how far out, height, how wide, how
    thick), its pool, its wick and its flame. `bend` is how far its top has come out of true, and which way."""
    rnd = random.Random(seed)
    side = [(r0, foot), (r0 * 0.4 + r1 * 0.6, foot + (top - foot) * 0.5), (r1, top)]
    wall = [(r0 + (r1 - r0) * (k / 14) ** 0.8, foot + (top - foot) * k / 14) for k in range(15)]
    cup = [(r1 - 0.0010, top + 0.0007), (r1 - 0.0021, top), (r1 - 0.0034, top - 0.0045), (r1 - 0.0060, top - 0.0075), (0, top - 0.0085)]
    body = turned("wax", [(0, foot), *wall, *cup], wax, steps=72, wander=0.0005, seed=seed, fine=0.0025)
    rim = rim_of(runs, r1, seed)
    for v in body.data.vertices:
        k = min(1, max(0, (v.co.z - top + 0.016) / 0.013))
        if k and math.hypot(v.co.x, v.co.y) > r1 - 0.0045:
            v.co.z += rim(math.atan2(v.co.y, v.co.x)) * k * k * (3 - 2 * k)
    lumps = [uneven(body, 0.0006, 0.028, seed)]  # dipped by hand
    for deg, thick, down in runs:
        lumps += run_of(deg, thick, top + rim(math.radians(deg)) - 0.0002, down, r1, side, holder, wax, seed)
    for deg, r, z, size, tall in puddles:
        a = math.radians(deg)
        lumps.append(ball("puddle", (math.cos(a) * r, math.sin(a) * r, z), (size, size * rnd.uniform(0.7, 0.95), tall), wax, a))
    whole = melted("wax", lumps, faces)

    melt = Mat("molten wax")
    melt.out(base=(0.66, 0.45, 0.20), rough=0.07, spec=0.5, coat=0.5, coat_rough=0.03)
    pool = turned("pool", [(0, top - 0.0052), (r1 - 0.0044, top - 0.0052), (r1 - 0.0024, top - 0.0044)], melt.through((0.98, 0.62, 0.25), 0.25), steps=40)
    way = rnd.uniform(0, 6.28)
    wick = wick_of(top, way, rnd)
    lean, held_ = Vector((math.cos(bend[1]), math.sin(bend[1]), 0)) * bend[0], max(z for _, z in holder)
    for o in (whole, pool, wick):
        for v in o.data.vertices:
            v.co += lean * (max(0, v.co.z - held_) / (top - foot)) ** 2
        o.location = at
    light = flame(rnd, rnd.uniform(0.0205, 0.0240))
    light.location = Vector(at) + lean * ((top - held_) / (top - foot)) ** 2 + Vector((0.0009 * math.cos(way), 0.0009 * math.sin(way), top - 0.0006))
    return [whole, pool, wick, light]


def ball(name, at, size, mat, turn=0.0, n=14):
    """A ball, or a flat drop of something."""
    at, c, s = Vector(at), math.cos(turn), math.sin(turn)

    def on(u, v):
        a, b = 2 * math.pi * u, math.pi * (v - 0.5)
        x, y = size[0] * math.cos(a) * math.cos(b), size[1] * math.sin(a) * math.cos(b)
        return at + Vector((x * c - y * s, x * s + y * c, size[2] * math.sin(b)))

    return sheet(name, on, n, n // 2, mat, True)


def flame(rnd, tall):
    """A slim drop of light, its foot blue and hardly there, standing a little to one side."""
    m = Mat("flame", SHINES)
    y = m.at("Generated").part(2)
    m.out(
        base=(0, 0, 0), rough=1.0, spec=0.0,
        glow_tint=m.ramp(y, (0.0, (0.06, 0.16, 1.0)), (0.13, (0.24, 0.28, 0.70)), (0.27, (1.0, 0.47, 0.12)), (0.45, (1.0, 0.68, 0.30)), (0.78, (1.0, 0.60, 0.20)), (1.0, (1.0, 0.27, 0.03))),
        glow=m.ramp(y, (0.0, 0.022), (0.14, 0.028), (0.30, 0.55), (0.50, 1.0), (0.80, 0.75), (1.0, 0.20)) * 4.0,
        alpha=m.ramp(y, (0.0, 0.16), (0.16, 0.18), (0.36, 0.95), (0.86, 1.0), (1.0, 0.5)),
    )
    slim, belly, lean = rnd.uniform(0.92, 1.08), rnd.uniform(0.27, 0.36), rnd.uniform(0.0008, 0.0018)
    way = 0.5 + rnd.uniform(-0.5, 0.5)  # the air goes the same way for all of them, nearly
    line = [(0.0005, 0.0), (0.0021, belly * 0.18), (0.0031, belly * 0.55), (0.0035, belly), (0.0031, belly + 0.17), (0.0022, belly + 0.36), (0.0012, 0.84), (0.0005, 0.95), (0.0001, 1.0)]
    o = turned("flame", [(p.x * slim, p.y * tall) for p in curve(line, fine=2)], m.mat, steps=18, fine=1)
    for v in o.data.vertices:
        t = v.co.z / tall
        k = lean * (0.9 * t * t - 0.45 * math.sin(t * math.pi))
        v.co.x += math.cos(way) * k
        v.co.y += math.sin(way) * k
    return o


WALNUT_STICK = [
    (0.0, 0.0010), (0.0345, 0.0), (0.0366, 0.0012), (0.0374, 0.0042), (0.0366, 0.0074), (0.0325, 0.0096), (0.0200, 0.0120), (0.0118, 0.0165), (0.0080, 0.0260), (0.0068, 0.0430), (0.0068, 0.0640),
    (0.0078, 0.0800), (0.0100, 0.0930), (0.0126, 0.1010), (0.0131, 0.1055), (0.0118, 0.1100), (0.0088, 0.1130), (0.0086, 0.1160), (0.0108, 0.1205), (0.0142, 0.1280), (0.0157, 0.1380), (0.0159, 0.1490)]
BRASS_STICK = [
    (0.0, 0.0010), (0.0330, 0.0), (0.0346, 0.0008), (0.0347, 0.0026), (0.0320, 0.0042), (0.0215, 0.0066), (0.0112, 0.0112), (0.0066, 0.0185), (0.0049, 0.0320), (0.0049, 0.0440)]
CHAMBERSTICK = [
    (0.0, 0.0030), (0.0270, 0.0030), (0.0285, 0.0), (0.0330, 0.0), (0.0362, 0.0024), (0.0420, 0.0080), (0.0468, 0.0145), (0.0483, 0.0172)]


def candles(turn=0, who=None, lit=1):
    """Three that belong together: a walnut stick, a brass one and a stub in a dish by the potter. `lit=0` is for looking
    at them when they are out."""
    wax, metal = beeswax(), brass("brass", age=0.55, rough=0.17)
    made = []

    # the tall one: walnut turned in one piece, with a brass cup let into its top
    at = Vector((-0.066, 0.030, 0))
    line = [tuple(p) for p in curve(WALNUT_STICK[1:], fine=3)]
    stick = turned("walnut stick", [(0, 0.001), *line, (0.0150, 0.1502), (0.0112, 0.1502), (0.0112, 0.136), (0, 0.136)], walnut("walnut, turned", tint=(0.118, 0.062, 0.034), keep=2.4, size=0.42, move=(0.2, 0.13, 0.31)), steps=48, fine=0.008)
    grain_up(stick).location = at
    cup = turned("cup", [(0.0113, 0.140), (0.0113, 0.1500), (0.0154, 0.1499), (0.0163, 0.1504), (0.0164, 0.1513), (0.0154, 0.1519), (0.0122, 0.1520), (0.0109, 0.1513), (0.0107, 0.140)], metal, steps=48, fine=0.01)
    cup.location = at
    made += [stick, cup]
    made += candle(at, 0.138, 0.268, 0.0106, 0.0094, [*line, (0.0164, 0.1500), (0.0164, 0.1518), (0.0120, 0.1520)],
                   [(238, 0.0021, 0.1290), (262, 0.0017, 0.2020), (205, 0.0014, 0.2300), (20, 0.0016, 0.1560)],
                   [(238, 0.0128, 0.1521, 0.0062, 0.0010), (226, 0.0122, 0.1521, 0.0050, 0.0009), (20, 0.0122, 0.1521, 0.0048, 0.0010)], (0.0030, 0.7), wax, 3, 5600)

    # the middle one: brass, a pan to catch what runs
    at = Vector((0.068, 0.020, 0))
    foot = [tuple(p) for p in curve(BRASS_STICK[1:], fine=3)]
    knop = [tuple(p) for p in curve([(0.0049, 0.0440), (0.0062, 0.0462), (0.0086, 0.0490), (0.0088, 0.0515), (0.0064, 0.0545), (0.0048, 0.0570), (0.0046, 0.0680), (0.0054, 0.0780), (0.0084, 0.0828), (0.0170, 0.0846), (0.0250, 0.0868), (0.0284, 0.0896)], fine=3)]
    pan = [(0.0290, 0.0906), (0.0284, 0.0913), (0.0274, 0.0909), (0.0245, 0.0888), (0.0170, 0.0867), (0.0132, 0.0866), (0.0124, 0.0876), (0.0122, 0.1050), (0.0130, 0.1066), (0.0131, 0.1080), (0.0122, 0.1087), (0.0111, 0.1080), (0.0109, 0.096), (0, 0.096)]
    stick = turned("brass stick", [(0, 0.001), *foot, *knop[1:], *pan], metal, steps=48, fine=0.009)
    stick.location = at
    made.append(stick)
    socket = [(0.0245, 0.0888), (0.0132, 0.0866), (0.0122, 0.0876), (0.0122, 0.1050), (0.0131, 0.1080), (0.0111, 0.1080)]
    made += candle(at, 0.098, 0.201, 0.0107, 0.0098, socket,
                   [(285, 0.0021, 0.0885), (310, 0.0018, 0.1240), (170, 0.0018, 0.0890), (250, 0.0014, 0.1640)],
                   [(288, 0.0175, 0.0876, 0.0085, 0.0021), (312, 0.0170, 0.0874, 0.0060, 0.0016), (168, 0.0165, 0.0874, 0.0062, 0.0017)], (0.0022, 2.6), wax, 5, 5200)

    # the short one: what is left of a candle, in a dish with a ring for a finger
    at = Vector((0.006, -0.056, 0))
    dish = [tuple(p) for p in curve(CHAMBERSTICK[2:], fine=3)]
    inside = [tuple(p) for p in curve([(0.0483, 0.0172), (0.0478, 0.0184), (0.0462, 0.0182), (0.0420, 0.0130), (0.0350, 0.0088), (0.0230, 0.0074), (0.0176, 0.0082), (0.0163, 0.0110), (0.0158, 0.0200), (0.0160, 0.0290), (0.0166, 0.0318), (0.0160, 0.0334), (0.0144, 0.0334), (0.0136, 0.0320)], fine=2)]
    clay = thrown(stoneware("chamberstick", OAT, foot=0.0045, speck=1.3, shine=0.22), 0.0007)
    pot = turned("chamberstick", [(0, 0.003), (0.0270, 0.003), *dish, *inside[1:], (0.0134, 0.012), (0, 0.012)], clay, steps=56, wander=0.0009, seed=8, fine=0.007)
    a = math.radians(22)
    ring_ = [(0.0445, 0.0120), (0.0530, 0.0150), (0.0625, 0.0225), (0.0655, 0.0320), (0.0600, 0.0395), (0.0510, 0.0385), (0.0462, 0.0290), (0.0455, 0.0170)]
    ear = tube("ear", curve([(r * math.cos(a), r * math.sin(a), z) for r, z in ring_], fine=4), [0.0042 - 0.0012 * math.sin(math.pi * k / 28) for k in range(29)], clay, 12, flat=0.62)
    for o in (pot, ear):
        o.location = at
    made += [pot, ear]
    socket = [(0.0350, 0.0088), (0.0176, 0.0082), (0.0163, 0.0110), (0.0158, 0.0200), (0.0166, 0.0318), (0.0144, 0.0334)]
    made += candle(at, 0.014, 0.064, 0.0128, 0.0126, socket,
                   [(255, 0.0026, 0.0088), (232, 0.0020, 0.0240), (300, 0.0020, 0.0092), (60, 0.0022, 0.0095), (150, 0.0017, 0.0420)],
                   [(258, 0.0235, 0.0080, 0.0105, 0.0025), (300, 0.0215, 0.0080, 0.0072, 0.0020), (60, 0.0210, 0.0080, 0.0080, 0.0020)], (0.0012, 4.0), wax, 11, 5000)
    if not lit:
        for o in [o for o in made if o.name.startswith("flame")]:
            made.remove(o)
            bpy.data.objects.remove(o)
    return made
