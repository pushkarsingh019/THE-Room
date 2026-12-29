# The oak table, its far edge half a metre from the wall. The furniture stands on it, and the name is carved into it.
#
# Seven solid boards run from left to right, glued up and oiled, with a board across each end that keeps them flat. Every
# board is a real one: one whole board each out of the scans, so nothing on the table comes twice. The third joint has
# opened by a hair, and somebody has let a walnut key into it so that it goes no further.
from forms import *  # noqa: F403 (and craft)
from lights import *  # noqa: F403
from nodes import Mat, S
from shell import elsewhere, papered

FAR, NEAR, HALF = -0.5, -2.42, 1.10
THICK, END = 0.040, 0.095  # how thick the boards are, and how wide the ones across the ends
KEY = (0.085, -1.33)  # where the walnut key is
RINGS = [(-0.655, -1.035, 0.0385), (0.655, -0.985, 0.041), (-0.60, -0.985, 0.0385)]  # where cups have stood: x, y, how wide

# The boards from the wall toward us: how wide; which board of which scan, from where along it to where, turned over or
# not; how light or dark it came out of the oil; how much it has cupped (metres).
#   "wood_floor" has nine boards 1.7 m long, its grain upright
BOARDS = [
    (0.270, "wood_floor", 4, 0.697, 1.687, 0, (1.00, 1.00, 1.00), 0.0005),
    (0.330, "wood_floor", 8, 1.908, 0.918, 0, (1.07, 1.075, 1.08), -0.0006),
    (0.230, "wood_floor", 1, 0.970, 1.960, 1, (0.92, 0.905, 0.88), 0.0005),
    (0.280, "wood_floor", 5, 1.911, 0.921, 0, (1.03, 1.02, 1.00), 0.0005),
    (0.235, "wood_floor", 2, 0.140, 1.130, 0, (0.95, 0.95, 0.96), -0.0005),
    (0.300, "wood_floor", 7, 1.700, 0.711, 1, (1.05, 1.03, 0.99), 0.0006),
    (0.275, "wood_floor", 6, 0.375, 1.365, 0, (0.97, 0.98, 1.00), 0.0005),
]


def cut_from(scan, which, a0, a1, over):
    """Where on a scan a board is cut from: a rule from (along, across), both 0..1, to a place on the picture."""
    c0, c1 = ((which + 0.025) / 9, (which + 0.975) / 9) if scan == "wood_floor" else which
    if over:
        c0, c1 = c1, c0

    def at(s, t):
        a, c = a0 + (a1 - a0) * s, c0 + (c1 - c0) * t
        return (1 - c, 1 - a) if scan == "wood_floor" else (a, 1 - c)

    return at


_small = {}


def own_colour(scan, at):
    """The colour a board has in the scan on the average, in linear light, so that it can be taken out."""
    if scan not in _small:
        img = bpy.data.images.load(os.path.join(ASSETS, scan, "Diffuse.jpg"), check_existing=True)
        px = np.empty(len(img.pixels), dtype=np.float32)
        img.pixels.foreach_get(px)
        _small[scan] = px.reshape(img.size[1], img.size[0], 4)[::8, ::8, :3] ** 2.2
    s = _small[scan]
    n = len(s)
    spots = [at((i + 0.5) / 80, (j + 0.5) / 24) for i in range(80) for j in range(24)]
    return tuple(float(x) for x in np.mean([s[int(v % 1 * n), int(u % 1 * n)] for u, v in spots], 0))


def oiled(name, scan, at, tint, keep=1.0):
    """Oiled oak, cut from a scan. The oil is thin where arms rest and cups are pushed about, and dark in the joints."""
    m = Mat(name, WOOD)
    on = m.at("UV")
    p = m.at()
    picture = m.scan(scan, at=on, box=False)
    mean = own_colour(scan, at)
    # Oil makes dark wood redder as well as darker: the light and dark of the scan, warmed, and a little of its own colours.
    even = m.grey(picture) / (0.2126 * mean[0] + 0.7152 * mean[1] + 0.0722 * mean[2])
    warm = m.new("ShaderNodeCombineXYZ")
    for i, much in enumerate((0.92, 1.10, 1.34)):
        m.put(warm.inputs[i], even ** (much * keep))
    colour = m.mix(0.75, picture * tuple(1 / c for c in mean), S(m, warm.outputs[0])) * tuple(c * k for c, k in zip(tint, (1.14, 1.11, 1.06)))
    pores = m.step(m.grey(m.scan(scan, "Displacement", on, box=False)), 0.45, 0.70)
    # across the board, in metres from its nearer edge, and how far down its side
    side = m.new("ShaderNodeUVMap")
    side.uv_map = "edge"
    edge = S(m, side.outputs[0]).part(0)
    down = TABLE_Z - p.part(2)
    long = m.at(scale=(0.25, 1, 1))
    cloud = m.noise(p, 3.1, 4, 0.55)
    hands = m.noise(p, 11, 5, 0.62)
    # no two spans of a board take the oil quite alike
    colour = m.mix(1.0, colour, m.mix(m.noise(long, 6, 3), (0.86, 0.845, 0.83), (1.13, 1.14, 1.15)), "MULTIPLY")
    rough = 0.29 + 0.23 * m.step(cloud * 0.5 + hands * 0.5, 0.36, 0.64) + 0.13 * (1.0 - pores)
    # where the two of them have their arms: along the far edge, paler and drier
    worn_ = m.sum("MAXIMUM", spot(m, p, -0.52, FAR + 0.02, 0.34, 0.17), spot(m, p, 0.50, FAR + 0.02, 0.36, 0.17)) * m.step(hands, 0.25, 0.65)
    colour = m.mix(worn_ * 0.75, colour, m.mix(1.0, colour, (1.22, 1.27, 1.34), "MULTIPLY"))
    rough = rough + 0.09 * worn_
    for i, (x, y, r) in enumerate(RINGS):
        far = m.sum("LENGTH", p * (1, 1, 0) - (x, y, 0.0))
        broken = m.step(m.noise(m.at(move=(i * 3.7, 0, 0)), 26, 3, 0.6), 0.40, 0.62)
        ring_ = m.step(far, r - 0.0038, r - 0.0014) * m.step(far, r + 0.0020, r + 0.0002) * broken
        colour = m.mix(ring_ * 0.62, colour, m.mix(1.0, colour, (0.52, 0.45, 0.39), "MULTIPLY"))
        rough = rough + 0.12 * ring_ - 0.05 * m.step(far, r, r - 0.004) * broken
    rub = scratches(m)
    colour = m.mix(rub * 0.34, colour, m.mix(1.0, colour, (1.35, 1.36, 1.38), "MULTIPLY"))
    rough = rough + 0.10 * rub
    dent = m.step(m.cells(m.at(move=(0.7, 0.3, 0)), 9.0), 0.030, 0.012) * m.step(m.noise(p, 5, 1), 0.52, 0.60)
    colour = m.mix(dent * 0.4, colour, m.mix(1.0, colour, (0.6, 0.55, 0.5), "MULTIPLY"))
    # what has gathered in the joints
    grime = m.step(edge, 0.0065, 0.0) * m.step(m.noise(p, 70, 4, 0.65), 0.35, 0.70)
    line = m.sum("MAXIMUM", m.step(edge, 0.0013, 0.0004), m.step(down, 0.0012, 0.0030))
    colour = m.mix(grime * 0.45, colour, m.mix(1.0, colour, (0.52, 0.46, 0.40), "MULTIPLY"))
    colour = m.mix(line * 0.80, colour, tuple(c * 0.16 for c in AS_MADE["wood"]))
    # a hand plane leaves shallow troughs along the board, wider than one's thumb
    plane = m.wave(m.at(scale=(0.05, 1, 0)), 7.5, 1.2, 1, way="Y")
    height = [(pores, 0.00004), (plane, 0.00011), (cloud, 0.0009), (1.0 - dent, 0.0003), (1.0 - rub, 0.00002)]
    m.out(base=colour, rough=rough + 0.2 * line, spec=0.44, height=height)
    return elsewhere(m, tint)


def spot(m, p, x, y, wide, deep):
    """1 in the middle of a patch on the table, 0 outside it."""
    d = m.sum("LENGTH", (p * (1, 1, 0) - (x, y, 0.0)) * (1 / wide, 1 / deep, 0))
    return m.step(d, 1.0, 0.25)


def scratches(m):
    """Thin, long and hardly there, the way crockery is pushed about."""
    out = 0.0
    for turn, move in ((0.22, 1.0), (-0.31, 4.0), (0.9, 9.0)):
        q = m.at(of=m.at(turn=(0, 0, turn)), scale=(2.2, 260, 1), move=(move, move * 1.7, 0))
        out = m.sum("MAXIMUM", out, m.step(m.noise(q, 1.0, 1, 0.3), 0.700, 0.745))
    return out * m.step(m.noise(m.at(move=(2, 5, 0)), 4.0, 2), 0.48, 0.66)


def plank(name, mat, at, long, wide, place_, cup=0.0, open_=lambda s: 0.0, ease=0.0016, seed=0, outer=(False, False)):
    """One board. `at` is where on the scan it is cut from; `place_` turns (along, across, up) into a place in the room;
    `open_` is how far its joint toward us stands open; an `outer` side is an edge of the table, and rounder."""
    arc = 5
    top = 14
    stations = max(2, round(long / 0.016))
    v, uv, ed = [], [], []
    for i in range(stations + 1):
        s = long * i / stations
        n = lambda k, scale: mathutils.noise.noise(Vector((s / scale, k * 7.7 + seed * 3.1, 0)))
        w0, w1 = 0.00012 + 0.00010 * n(1, 0.11), wide - 0.00012 - 0.00010 * n(2, 0.13) - open_(s)
        e0, e1 = ((0.0042 if o else ease) * (1 + 0.45 * n(k, 0.05)) for k, o in zip((3, 4), outer))
        lift = 0.00012 * n(5, 0.5)
        line = [(w0, -THICK), (w0, -THICK / 2), (w0, -0.007)]
        line += [(w0 + e0 * (1 - math.cos(q)), -e0 * (1 - math.sin(q))) for q in (Q * k / arc for k in range(arc))]
        line += [(w0 + e0 + (w1 - e1 - w0 - e0) * k / top, 0.0) for k in range(top + 1)]
        line += [(w1 - e1 * (1 - math.sin(q)), -e1 * (1 - math.cos(q))) for q in (Q * k / arc for k in range(1, arc + 1))]
        line += [(w1, -0.007), (w1, -THICK / 2), (w1, -THICK)]
        for t, z in line:
            c = 2 * t / wide - 1
            z += (cup * (c * c - 1) + lift + 0.00018 * mathutils.noise.noise(Vector((s / 0.35, t / 0.11, seed * 5.7)))) * (z > -0.01)
            v.append(place_(s, t, z))
            uv.append(at(s / long, min(1, max(0, t / wide + (-z / wide if t < wide / 2 else z / wide) * 0.5 * (z < -0.002)))))
            ed.append((max(0.0, min(t - w0, w1 - t)), 0))
    n = len(v) // (stations + 1)
    f = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(stations) for j in range(n - 1)]
    f += [(i * n + n - 1, i * n, (i + 1) * n, (i + 1) * n + n - 1) for i in range(stations)]
    f += [tuple(reversed(range(n))), tuple(stations * n + j for j in range(n))]
    a, b, c = (Vector(v[f[len(f) // 3][k]]) for k in (0, 1, 2))
    if (b - a).cross(c - a).z < 0:
        f = [tuple(reversed(q)) for q in f]
    o = papered(papered(add(name, v, f, mat, True), uv, "UVMap"), ed, "edge")
    o.data.set_sharp_from_angle(angle=math.radians(50))
    return o


def table():
    oak = AS_MADE["wood"]
    y = FAR
    inside = HALF - END
    # the third joint: tight at both ends, open by a hair about the key
    opened = lambda s: 0.0013 * max(0.0, 1 - ((s - inside - KEY[0]) / 0.42) ** 2) ** 1.5
    for i, (wide, scan, which, a0, a1, over, shade, cup) in enumerate(BOARDS):
        at = cut_from(scan, which, a0, a1, over)
        mat = oiled(f"oak{i}", scan, at, tuple(c * s for c, s in zip(oak, shade)))
        go = lambda s, t, z, y=y: (-inside + s, y - t, TABLE_Z + z)
        plank(f"board{i}", mat, at, 2 * inside, wide, go, cup, opened if i == 2 else lambda s: 0.0, seed=i, outer=(i == 0, i == len(BOARDS) - 1))
        y -= wide
    # across the ends, each held by three oak pegs
    for k, (side, rows) in enumerate(((-1, (0.6325, 0.6985)), (1, (0.9360, 0.9985)))):
        at = cut_from("oak_wood_planks", rows, 0.01, 0.99, k)
        mat = oiled(f"oak end{k}", "oak_wood_planks", at, tuple(c * 0.96 for c in oak), 0.9)
        go = lambda s, t, z: (side * (inside + t), FAR - s, TABLE_Z + z + 0.0002)
        plank(f"board-end{k}", mat, at, FAR - NEAR, END, go, 0.0003, seed=20 + k, outer=(False, True))
        for y in (-0.63, -1.46, -2.29):
            slab("board-peg", ring(0.0052, 28, side * (inside + 0.044), y), TABLE_Z - 0.01, TABLE_Z + 0.0005, peg_(), 0.0004, 2)
    key()
    under()


def peg_():
    m = Mat("peg", WOOD)
    return m.out(base=m.mix(m.noise(m.at(), 900, 3, 0.7), (0.17, 0.092, 0.045), (0.27, 0.155, 0.08)), rough=0.5, height=(m.noise(m.at(), 1500, 2), 0.0001))


def key():
    """A butterfly of walnut across the open joint, planed flush by hand: near enough."""
    x, y = KEY
    long, end, waist = 0.026, 0.0125, 0.0055
    shape = [(-end, -long), (end * 0.96, -long * 0.98), (waist, 0.0004), (end * 1.03, long), (-end * 0.97, long * 1.01), (-waist * 0.92, 0)]
    m = Mat("walnut key", WOOD)
    p = m.at(scale=2.2)
    d = m.scan("european_walnut_veneer_04", at=p)
    grain = m.scan("european_walnut_veneer_04", "Displacement", p)
    walnut = m.out(base=m.toned(d, (0.135, 0.066, 0.034), 1.9), rough=0.40, spec=0.44, height=(m.grey(grain), 0.00015))
    glue = material("glue", (0.022, 0.012, 0.007), 0.7, m=WOOD)[0]
    grown = [(a + math.copysign(0.00035, a), b + (math.copysign(0.0003, b) if b else 0)) for a, b in shape]
    slab("board-glue", [(x + a, y + b) for a, b in grown], TABLE_Z - 0.02, TABLE_Z + 0.00018, glue, 0)
    slab("board-key", [(x + a, y + b) for a, b in shape], TABLE_Z - 0.02, TABLE_Z + 0.00028, walnut, 0.0003, 2)


def under():
    """Legs and the rails between them. They are only seen in what they keep the light from."""
    m = Mat("oak under", WOOD)
    d = m.scan("oak_veneer_05", at=m.at(scale=1.2, turn=(0, Q, 0)))
    oak = m.out(base=m.toned(d, AS_MADE["wood"], 1.2), rough=0.45)
    z = TABLE_Z - THICK
    for sx in (-1, 1):
        for y in (FAR - 0.15, NEAR + 0.15):
            x = sx * (HALF - 0.16)
            box("leg", x - 0.036, x + 0.036, y - 0.036, y + 0.036, 0, z, oak, 0.004)
        box("rail", sx * (HALF - 0.16) - 0.012, sx * (HALF - 0.16) + 0.012, NEAR + 0.186, FAR - 0.186, z - 0.085, z, oak, 0.002)
    for y in (FAR - 0.15, NEAR + 0.15):
        box("rail", -HALF + 0.196, HALF - 0.196, y - 0.012, y + 0.012, z - 0.085, z, oak, 0.002)
