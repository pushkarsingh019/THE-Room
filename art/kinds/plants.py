# The plants. The leaves are pictures of real ones, on shapes of our own: a scan has the colour and the veins right, but
# its shape is far too coarse to be looked at from close by, and all its leaves are the same age.
from kinds.stuff import *  # noqa: F403 (and forms, craft, Mat)
from forms import _uv
from nodes import S

# ---- a calathea's leaves, out of Poly Haven's calathea_orbifolia_01 (CC0) ------------------------------------------------
# Four leaves lie side by side in its picture, 4096 pixels wide. For each: the middle, how far it is from there to the
# margin in 120 directions (clockwise, from straight up; traced from the picture), and its midrib, from the stalk to the tip.
CALATHEA = "calathea_orbifolia_01/textures/calathea_orbifolia_01_%s_4k.jpg"
SPINE_A = [(955, 3705), (968, 3500), (966, 3300), (958, 3100), (938, 2930), (900, 2730), (845, 2560), (812, 2440), (805, 2320), (820, 2220), (845, 2156)]
SPINE_B = [(2840, 3670), (2810, 3530), (2780, 3400), (2745, 3230), (2710, 3110), (2678, 2990), (2640, 2870), (2605, 2770), (2555, 2640), (2520, 2540), (2480, 2430), (2465, 2340), (2465, 2250), (2480, 2172)]
SPINE_C = [(2840, 1640), (2810, 1500), (2780, 1350), (2745, 1200), (2710, 1070), (2678, 960), (2640, 840), (2605, 740), (2555, 610), (2520, 510), (2480, 400), (2458, 340), (2444, 292)]
LEAVES = {
    "a": ((960, 3000), SPINE_A, [809, 805, 805, 806, 802, 793, 784, 776, 757, 730, 708, 695, 693, 689, 690, 693, 702, 710, 707, 700, 697, 691, 686, 685, 691, 702, 715, 723, 728, 734, 738, 746, 757, 767, 773, 778, 779, 784, 792, 803, 812, 822, 828, 831, 825, 814, 801, 789, 775, 761, 758, 748, 740, 735, 732, 731, 730, 716, 708, 706, 705, 709, 717, 721, 735, 746, 750, 750, 751, 752, 753, 750, 748, 745, 745, 745, 745, 741, 738, 734, 738, 742, 742, 742, 741, 739, 740, 744, 750, 755, 762, 769, 775, 781, 788, 795, 803, 806, 809, 814, 811, 809, 812, 813, 815, 821, 832, 847, 855, 863, 877, 888, 888, 885, 878, 872, 868, 855, 840, 821]),
    "b": ((2740, 3000), SPINE_B, [856, 840, 818, 811, 803, 802, 805, 805, 806, 805, 801, 800, 796, 792, 790, 779, 771, 761, 758, 760, 763, 760, 763, 771, 778, 789, 800, 809, 816, 821, 821, 817, 819, 829, 849, 865, 873, 882, 888, 890, 897, 908, 922, 937, 943, 944, 941, 925, 911, 898, 880, 867, 849, 828, 804, 788, 742, 718, 686, 690, 720, 755, 785, 799, 811, 829, 839, 841, 843, 841, 842, 846, 847, 840, 834, 832, 832, 830, 829, 828, 825, 822, 821, 820, 818, 818, 818, 820, 823, 827, 834, 838, 839, 846, 850, 852, 854, 849, 841, 825, 817, 813, 811, 812, 823, 837, 847, 846, 845, 845, 846, 849, 850, 849, 859, 864, 875, 879, 875, 869]),
    "c": ((2740, 950), SPINE_C, [847, 822, 799, 790, 785, 782, 788, 802, 805, 793, 784, 783, 784, 788, 799, 794, 773, 752, 746, 747, 755, 770, 777, 777, 778, 791, 807, 815, 816, 818, 829, 845, 854, 861, 871, 876, 877, 886, 896, 905, 914, 924, 936, 948, 957, 958, 957, 951, 938, 919, 902, 888, 878, 862, 841, 778, 750, 738, 705, 700, 730, 780, 820, 845, 851, 857, 863, 868, 869, 869, 869, 867, 865, 862, 855, 850, 844, 842, 841, 839, 833, 829, 829, 826, 823, 823, 823, 824, 827, 832, 837, 837, 836, 837, 842, 846, 846, 840, 824, 812, 804, 800, 798, 803, 815, 825, 829, 810, 777, 751, 734, 721, 735, 818, 842, 858, 873, 880, 883, 873]),
}
LEAVES["d"] = ((960, 952), [(x, y - 2048) for x, y in SPINE_A], LEAVES["a"][2])  # the first leaf once more, in paler light
ACROSS = (0.0, 0.055, 0.34, 0.70, 1.0)  # where the lines along a half of a leaf are, from the midrib to the margin
ROWS = 40


def _along(line, share):
    """The points at these shares of the way along a line."""
    p = np.asarray(line, dtype=float)
    run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    return np.stack([np.interp(np.asarray(share) * run[-1], run, p[:, i]) for i in range(p.shape[1])], 1)


def _flat(which, across=ACROSS):
    """A leaf as it lies in the picture: a grid of pixels, whose lines across run out from the midrib as the veins do."""
    (cx, cy), spine, radii = LEAVES[which]
    a = np.arange(120) * math.pi / 60
    r = np.array(radii) * 0.988  # a hair inside, where the picture is still leaf
    r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4
    rim = np.stack([cx + np.sin(a) * r, cy - np.cos(a) * r], 1)
    turn = lambda p: (math.atan2(p[0] - cx, cy - p[1]) / (math.pi / 60)) % 120
    foot, tip = turn(spine[0]), turn(spine[-1])
    left = [spine[0]] + [rim[i % 120] for i in range(math.ceil(foot + 1.5), math.floor((tip - 0.6 - foot) % 120 + foot) + 1)] + [spine[-1]]
    right = [spine[0]] + [rim[i % 120] for i in range(math.floor(foot - 1.5), math.ceil(foot - (foot - tip - 0.6) % 120) - 1, -1)] + [spine[-1]]
    s = np.linspace(0, 1, ROWS + 1)
    mid = _along(spine, s**2.2)
    left, right = ([tuple(q[:2]) for q in curve([(x, y, 0) for x, y in h], fine=4)] for h in (left, right))
    halves = [mid[:, None] + (_along(h, s)[:, None] - mid[:, None]) * np.array(across)[None, :, None] for h in (left, right)]
    return np.concatenate([halves[0][:, :0:-1], halves[1]], 1)  # rows by columns, from the left margin to the right one


def _dyed(o, name, values):
    """Numbers for the material to know about each point of a mesh (four of them)."""
    a = o.data.attributes.new(name, "FLOAT_COLOR", "POINT")
    a.data.foreach_set("color", np.broadcast_to(np.asarray(values, dtype=np.float32), (len(o.data.vertices), 4)).ravel())
    return o


def dye(m, name):
    """Those numbers, in the material; the fourth of them is own(…)."""
    return S(m, m.new("ShaderNodeAttribute", attribute_name=name).outputs["Color"])


def own(dyed):
    return S(dyed.m, dyed.socket.node.outputs["Alpha"])


def _ways(face, up, lean):
    """The directions along something that grows: onward, to its right and out of its upper side. `face` is where it goes
    (0 toward us, 90 to our right), `up` how steeply, `lean` how far it is rolled over; all in degrees, one for each point."""
    face, up, lean = (np.radians(a)[:, None] for a in (face, up, lean))
    on = np.concatenate([np.sin(face) * np.cos(up), -np.cos(face) * np.cos(up), np.sin(up)], 1)
    right = np.concatenate([-np.cos(face), -np.sin(face), 0 * face], 1)
    out = np.cross(right, on)
    return on, right * np.cos(lean) + out * np.sin(lean), out * np.cos(lean) - right * np.sin(lean)


def _both_sides(P, quads, thick):
    """A sheet of points and quads with a second one under it, `thick` metres away, and a hem where it ends. Gives the
    points, the faces and, for each point, which one of the sheet it is and whether it is underneath."""
    f, m = np.array(quads), len(P)
    way = np.cross(P[f[:, 2]] - P[f[:, 0]], P[f[:, 3]] - P[f[:, 1]])
    normal = np.zeros_like(P)
    for c in range(4):
        np.add.at(normal, f[:, c], way)
    low = P - normal / (np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12) * thick[:, None]
    edges = {(a, b) for q in quads for a, b in zip(q, q[1:] + q[:1])}
    rim = [(a, b) for a, b in edges if (b, a) not in edges]
    hem = sorted({a for a, _ in rim})  # it has points of its own, so that the edge is shaded as an edge
    h, new = len(hem), {a: 2 * m + i for i, a in enumerate(hem)}
    # both sides are cut into the same triangles: were they not, one would come through the other where it is bent
    tris = [t for a, b, c, d in quads for t in ((a, b, c), (a, c, d))]
    faces = tris + [(c + m, b + m, a + m) for a, b, c in tris] + [(new[b], new[a], new[a] + h, new[b] + h) for a, b in rim]
    return np.concatenate([P, low, P[hem], low[hem]]), faces, np.r_[0:m, 0:m, hem, hem], np.repeat([0.0, 1.0, 0.0, 1.0], [m, m, h, h])


def leaf(which, mat, at, long, face=0, tilt=0, droop=30, sway=0, roll=0, fold=8, arch=-25, wave=0.002, seed=0, flip=False, yellow=0.0, brown=0.2, young=0.0, tear=None, scroll=None):
    """A leaf, growing from the point `at`. `face` is the way it grows (0 toward us, 90 to our right), `tilt` how steeply up,
    `droop` how far it has bent down by its tip, `sway` how far sideways. Its halves stand up from the midrib by `fold` and
    bend by `arch` on their way to the margin (all in degrees). `tear` is (row, which half, how far in). `scroll` is for a
    leaf that is still rolled up: how wide the roll is inside, how far apart its turns are."""
    across = np.linspace(0, 1, 13) if scroll else ACROSS
    px = _flat(which, across)
    spine = np.array(LEAVES[which][1], dtype=float)
    foot, way = spine[0], spine[-1] - spine[0]
    k = long / np.linalg.norm(way)
    way = way / np.linalg.norm(way)
    d = (px - foot) * k
    y = d @ way
    x = d @ np.array([-way[1], way[0]])
    t = np.concatenate([-np.array(across)[:0:-1], across])[None, :].repeat(ROWS + 1, 0)
    s = np.linspace(0, 1, ROWS + 1)[:, None].repeat(t.shape[1], 1)
    if flip:
        px, x, y, t = px[:, ::-1], -x[:, ::-1], y[:, ::-1], -t[:, ::-1]
    n = len(across) - 1
    mid = x[:, n]
    out = x - mid[:, None]
    if scroll:  # it is rolled a little askew, so that its margin winds up round it to a point
        y = (y - y.min()) * long / (y.max() - y.min()) + out * 0.16

    # the midrib in the air: it is followed in small steps, bending as it goes
    run = np.linspace(min(0, y.min()), max(long, y.max()), 240)
    q = np.clip(run / long, -0.3, 1.2)
    T, B, N = _ways(face + sway * q, tilt - droop * np.sign(q) * np.abs(q) ** 1.25, 0 * q + roll)
    C = np.cumsum(T, 0) * (run[1] - run[0])
    C -= [np.interp(0, run, C[:, i]) for i in range(3)]
    on = lambda F: np.stack([np.interp(y, run, F[:, i]) for i in range(3)], -1)

    # each half across: how far it goes out, and up, when it is bent evenly from `fold` on
    half = np.abs(out).max()
    u = np.linspace(0, half, 200)
    bent = np.radians(fold + arch * (u / half))
    X = np.interp(np.abs(out), u, np.cumsum(np.cos(bent)) * u[1]) * np.sign(out)
    Zs = np.interp(np.abs(out), u, np.cumsum(np.sin(bent)) * u[1])
    rng = np.random.default_rng(seed + 11)
    ph = rng.uniform(0, 6.28, 6)
    side = t > 0
    ripple = np.sin(s * 19 + np.where(side, ph[0], ph[1])) + 0.5 * np.sin(s * 43 + np.where(side, ph[2], ph[3])) + 0.5 * np.sin(t * 3 + s * 4 + ph[4])
    Zs = Zs + wave * ripple * np.abs(t) ** 1.8 * np.sin(np.clip(s * 1.04, 0, 1) * math.pi) ** 0.4
    if scroll:
        c = scroll[1] / (4 * math.pi)
        a = (np.sqrt(scroll[0] ** 2 + 4 * c * (out + half)) - scroll[0]) / (2 * c)
        ends = np.clip((y - y.min()) / (0.3 * long), 0, 1) ** 0.8 * 0.8 + 0.2 - 0.62 * np.clip((y - 0.55 * long) / (y.max() - 0.55 * long), 0, 1) ** 1.6
        r = (scroll[0] + 2 * c * a) * ends
        X, Zs, mid = r * np.sin(a + seed), -r * np.cos(a + seed), mid * 0
    P = np.asarray(at) + on(C) + on(B) * (X + mid[:, None])[..., None] + on(N) * Zs[..., None]

    w = t.shape[1]
    lips = px[:0, 0]
    quads = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(ROWS) for i in range(w - 1)]
    if tear:  # one row is gone from the margin inward, and its lips are pulled nearly together
        row, half_, deep = tear
        cols = [i for i in range(w) if abs(t[0, i]) >= deep - 1e-6 and (t[0, i] > 0) == (half_ > 0)]
        for i in cols:
            open_ = 0.5 - 0.30 * (abs(t[0, i]) - deep) / (1 - deep)
            a, b = P[row, i].copy(), P[row + 1, i].copy()
            c, e = px[row, i].copy(), px[row + 1, i].copy()
            P[row, i], P[row + 1, i] = a + (b - a) * open_, b + (a - b) * open_
            px[row, i], px[row + 1, i] = c + (e - c) * open_, e + (c - e) * open_
        lips = np.concatenate([px[row, cols], px[row + 1, cols]])
        gone = {(row * w + i) for i in range(w - 1) if i in cols and i + 1 in cols}
        quads = [f for f in quads if f[0] not in gone]
    # it is about half a millimetre thick, and its midrib stands out underneath
    rib = (0.0003 if scroll else 0.0021) * (long / 0.12) * (1 - s) ** 0.7 * np.exp(-((out / 0.0022) ** 2))
    v, faces, of, below = _both_sides(P.reshape(-1, 3), quads, 0.0005 + rib.ravel())
    o = _uv(add("leaf", v.tolist(), faces, mat, True), px.reshape(-1, 2)[of] * (1 / 4096, -1 / 4096) + (0, 1))
    # what the material wants to know: how old it is, which side this is, how far from the margin (in centimetres)
    margin = np.concatenate([px[:, 0], px[:, -1], lips])
    edge = np.min(np.linalg.norm(px.reshape(-1, 1, 2) - margin[None], axis=2), 1) * k * 100
    same = 0 * below + 1
    _dyed(o, "age", np.stack([yellow * same, brown * same, below, young * same], 1))
    _dyed(o, "where", np.stack([np.abs(t).ravel()[of], s.ravel()[of], edge[of], same], 1))
    return o


def calathea_leaf(name="calathea"):
    m = Mat(name)
    uv = m.at("UV")
    p = m.at()
    d, r = m.scan(CALATHEA % "diff", at=uv, box=False), m.scan(CALATHEA % "arm", "Rough", uv, box=False)
    nor = m.scan(CALATHEA % "nor_gl", "Normal", uv, box=False)
    age, where = dye(m, "age"), dye(m, "where")
    yellow, brown, below = age.part(0), age.part(1), age.part(2)
    young = own(age)
    out, along, rim = where.part(0), where.part(1), where.part(2)
    # the scan is much too dark, most of all along the middle
    top = d * m.mix(m.step(out, 0.0, 0.9), (2.75, 3.25, 3.15), (2.05, 2.3, 2.5)) + (0.004, 0.012, 0.012)
    pale = m.grey(top)
    top = top * m.mix(m.step(pale, 0.10, 0.20), (0.88, 0.92, 0.90), (1.22, 1.24, 1.26))
    under = m.mix(m.step(pale, 0.05, 0.25), (0.20, 0.27, 0.165), (0.30, 0.36, 0.25))
    colour = m.mix(below, top, under)
    colour = m.mix(young * 0.6, colour, m.mix(m.step(pale, 0.04, 0.22), (0.135, 0.26, 0.045), (0.36, 0.47, 0.17)))
    # an old leaf turns yellow from the margin, the green stays longest along the veins
    big = m.noise(p, 28, 4, 0.6)
    turned_ = m.step(yellow * 1.5 + (big - 0.5) * 0.9 + (out - 0.6) * 0.5 * yellow - pale * 0.5, 0.45, 0.95)
    colour = m.mix(turned_ * 0.9, colour, m.mix(m.step(pale, 0.04, 0.2), (0.44, 0.36, 0.04), (0.62, 0.55, 0.16)))
    # and dry air burns the margin: a brown line on every leaf, wider here and there, with a pale seam behind it
    burn = m.step(m.noise(p, 55, 3, 0.6), 0.46, 0.74)
    here = m.step(m.noise(p, 38, 4, 0.6), 0.42, 0.62)
    wide = 0.012 + 0.030 * here + brown * (0.03 + 1.0 * burn * burn + 0.7 * m.step(along, 0.9, 1.0))
    ragged = rim + (m.noise(p, 420, 3) - 0.5) * 0.08 + m.step(along, 0.16, 0.03)  # but not where the stalk comes in
    colour = m.mix(m.step(ragged, wide * 1.9 + 0.05, wide) * 0.6, colour, (0.40, 0.36, 0.10))
    dry = m.step(ragged, wide + 0.02, wide * 0.6) * (0.35 + 0.65 * m.step(here + brown, 0.3, 0.9))
    colour = m.mix(dry, colour, m.mix(m.noise(p, 160, 4), (0.090, 0.042, 0.018), (0.30, 0.18, 0.085)))
    flip = m.mix(below, nor, m.sum("ADD", nor * (-1, -1, 1), (1, 1, 0)))
    m.out(
        base=colour,
        rough=m.mix(below, r.part(1) * 0.78, 0.62) + 0.25 * dry + 0.08 * m.step(big, 0.45, 0.7),
        spec=0.5,
        normal=m.bump(m.noise(p, 1500, 2), 0.00004, m.normal_map(flip, 1.0)),
    )
    # against the light it is yellow-green; two thin sides are gone through, so the lower one keeps hardly any of it
    return m.through(m.mix(below, colour * (1.5, 1.7, 0.42) + (0.05, 0.07, 0.0), (0.92, 0.96, 0.70)), 0.5 - 0.3 * dry)


def stalk(at, joint, along, up, mat, thick=0.0021, seed=0):
    """What carries a leaf: out of the earth nearly upright, then over to where the leaf begins, and on under its midrib
    (which goes `along`; `up` is out of the leaf). The last bit before it is a joint of its own, thicker and pale, with
    which the leaf turns to the light."""
    a, along, up = Vector(at), Vector(along), Vector(up)
    b = Vector(joint) - up * thick * 1.05
    far = b - a
    rng = np.random.default_rng(seed)
    side = Vector((-far.y, far.x, 0)).normalized() * rng.uniform(-1, 1) * 0.05 * far.length
    p1 = a + Vector((far.x * 0.12, far.y * 0.12, far.z * 0.36)) + side * 0.7
    p2 = a + Vector((far.x * 0.42, far.y * 0.42, far.z * 0.74)) + side
    before = (b - p2).normalized().lerp(along, 0.35).normalized()
    path = curve([a - Vector((0, 0, 0.008)), a, p1, p2, b - before * 0.013, b, b + along * 0.013 + up * thick * 0.5], fine=4)
    n = len(path)
    run = np.r_[0, np.cumsum([(path[i] - path[i - 1]).length for i in range(1, n)])]
    left = run[-1] - run
    joint_ = np.clip((0.034 - left) / 0.006, 0, 1) * np.clip((left - 0.003) / 0.008, 0, 1)
    sheath = np.clip(1 - run / 0.05, 0, 1)
    r = thick * (1.0 + 0.9 * sheath**1.5 - 0.22 * (run / run[-1]) + 0.36 * joint_) * (0.35 + 0.65 * np.clip(left / 0.011, 0, 1))
    o = settled(tube("stalk", path, [float(x) for x in r], mat, 8))
    # which ring each point belongs to is in the UV map: its height is how far along it is
    along = np.zeros(len(o.data.vertices))
    for l in o.data.loops:
        along[l.vertex_index] = o.data.uv_layers[0].data[l.index].uv.y
    _dyed(o, "age", np.stack([np.interp(along, run, joint_), np.interp(along, run, sheath), 0 * along, 0 * along + rng.uniform()], 1))
    return o


def calathea_stalk(name="stalk"):
    m = Mat(name)
    p = m.at()
    age = dye(m, "age")
    joint, sheath = age.part(0), age.part(1)
    streak = m.noise(m.at("UV", scale=(9, 14, 1)), 6, 4, 0.6)
    fresh = m.mix(streak, (0.105, 0.155, 0.040), (0.225, 0.275, 0.095))
    fresh = m.mix(m.step(m.noise(p, 30, 3), 0.5, 0.75) * 0.5, fresh, (0.17, 0.085, 0.04))
    colour = m.mix(joint * 0.8, fresh, m.mix(streak, (0.30, 0.29, 0.13), (0.46, 0.42, 0.24)))
    old = m.step(sheath + (m.noise(p, 120, 4, 0.6) - 0.5) * 0.7, 0.45, 0.8)
    colour = m.mix(old, colour, m.mix(streak, (0.060, 0.030, 0.015), (0.24, 0.145, 0.075)))
    return m.out(base=colour, rough=0.42 + 0.35 * old + 0.1 * streak, spec=0.45, height=[(streak, 0.00025), (m.noise(p, 1200, 2), 0.00005)])


# ---- the earth in a pot --------------------------------------------------------------------------------------------------
def lumps(name, spots, mat, fine=1, seed=0, rough=0.28, broken=0):
    """Crumbs, stones, chips: one mesh of many small lumps. `spots` has for each its place and its half size in x, y, z.
    Stones were `broken`: so many flat sides."""
    import bmesh

    b = bmesh.new()
    bmesh.ops.create_icosphere(b, subdivisions=fine, radius=1)
    ball = np.array([v.co[:] for v in b.verts])
    tri = np.array([[v.index for v in f.verts] for f in b.faces])
    b.free()
    rng = np.random.default_rng(seed)
    v, f = [], []
    for k, (at, size) in enumerate(spots):
        q = mathutils.Euler(rng.uniform(0, 6.28, 3) * (0.12, 0.12, 1) if len(size) == 4 else rng.uniform(0, 6.28, 3)).to_matrix()
        lump = ball * (1 + rng.uniform(-rough, rough, (len(ball), 1)))
        for _ in range(broken):
            way = rng.normal(size=3)
            way /= np.linalg.norm(way)
            lump = lump - np.clip(lump @ way - rng.uniform(0.42, 0.85), 0, None)[:, None] * way
        lump = lump * np.array(size[:3])
        v.append(lump @ np.array(q).T + at)
        f.append(tri + k * len(ball))
    return add(name, np.concatenate(v).tolist(), np.concatenate(f).tolist(), mat, True)


def earth(name="earth", tint=(0.082, 0.054, 0.035), dry=0.6):
    m = Mat(name)
    p = m.at()
    n, f = m.noise(p, 130, 5, 0.7), m.noise(p, 900, 4, 0.75)
    colour = m.mix(n, tuple(c * 0.45 for c in tint), tuple(c * 1.5 for c in tint))
    colour = m.mix(m.chance() * m.step(f, 0.35, 0.65) * dry, colour, tuple(c * 3.0 + 0.012 for c in tint))
    colour = m.mix(m.corner(0.006) * 0.6, colour, tuple(c * 0.25 for c in tint))
    return m.out(base=colour, rough=0.93, spec=0.2, height=[(f, 0.0006), (n, 0.0010)])


def potting(r, z, seed=0, crumbs=270, spilled=()):
    """Earth up to z in a pot that is r wide there (from its middle): loose, higher in the middle, with bark and perlite
    in it. `spilled` says where else a little of it lies: (how far from the middle, how high, how many)."""
    rng = np.random.default_rng(seed)
    soil = earth()

    def height(x, y):
        q = math.hypot(x, y) / r
        n = mathutils.noise.fractal(Vector((x * 120 + seed, y * 120, 3)), 1.0, 2.0, 4)
        return z + 0.007 * (1 - q * q) + 0.0022 * n - 0.0018 * max(0, q - 0.86) / 0.14

    def bed(u, v):
        a, q = 2 * math.pi * u, v**0.8 * r
        return (q * math.cos(a), q * math.sin(a), height(q * math.cos(a), q * math.sin(a)))

    spots = lambda n, lo, hi, up=0.35, far=0.97: [
        ((x, y, height(x, y) + s * up), (s, s * rng.uniform(0.6, 1), s * rng.uniform(0.5, 0.9)))
        for a, q, s in ((rng.uniform(0, 6.283), math.sqrt(rng.uniform(0, 1)) * r * far, lo + (hi - lo) * rng.uniform() ** 2.5) for _ in range(n))
        for x, y in [(q * math.cos(a), q * math.sin(a))]
    ]
    bark = Mat("bark")
    p = bark.at()
    g = bark.noise(bark.at(scale=(1, 1, 5)), 260, 4, 0.7)
    bark.out(base=bark.mix(g, (0.050, 0.026, 0.014), bark.mix(bark.chance(), (0.15, 0.080, 0.040), (0.27, 0.165, 0.090))), rough=0.85, spec=0.25, height=(g, 0.0005))
    white = Mat("perlite")
    white.out(base=white.mix(white.noise(None, 500, 3), (0.50, 0.46, 0.40), (0.74, 0.72, 0.68)), rough=0.9, height=(white.noise(None, 900, 3), 0.0004))
    here = spots(crumbs, 0.0007, 0.0024, 0.2)
    for far, up, n in spilled:
        for a, s in zip(rng.uniform(0, 6.283, n), 0.0005 + 0.0011 * rng.uniform(0, 1, n) ** 2):
            q = far + rng.uniform(-0.0015, 0.0015)
            here.append(((q * math.cos(a), q * math.sin(a), up + s * 0.4), (s, s * 0.8, s * 0.7)))
    chips = [(at, (s[0] * 1.9, s[0] * 0.7, s[0] * 0.22, 0)) for at, s in spots(22, 0.0018, 0.0044, 0.35, 0.93)]
    return [
        sheet("bed", bed, 56, 16, soil, True),
        lumps("crumbs", here, soil, 1, seed),
        lumps("clods", spots(12, 0.0022, 0.0042, 0.1, 0.9), soil, 2, seed + 1),
        lumps("chips", chips, bark.mat, 1, seed + 2, 0.22),
        lumps("perlite", spots(20, 0.0009, 0.0022, 0.6), white.mat, 1, seed + 3),
    ]


# ---- the leafy plant ------------------------------------------------------------------------------------------------------
# leaf by leaf: (picture, way, how far out the leaf begins, how high, its length, and what else leaf() takes)
GROWN = [
    # the oldest, low and outside
    ("a", -42, 0.066, 0.074, 0.112, dict(tilt=-18, droop=48, fold=6, arch=-36, roll=8, brown=0.9, yellow=0.15)),
    ("b", 22, 0.060, 0.094, 0.114, dict(tilt=-14, droop=50, fold=9, arch=-40, sway=12, wave=0.003)),
    ("c", 88, 0.078, 0.078, 0.102, dict(tilt=-12, droop=42, fold=8, arch=-34, roll=-22, brown=0.7, yellow=0.52, wave=0.003, tear=(24, 1, 0.6))),
    ("d", -116, 0.072, 0.100, 0.104, dict(tilt=-4, droop=44, fold=10, arch=-34, roll=20, flip=True)),
    ("a", 162, 0.068, 0.108, 0.108, dict(tilt=0, droop=46, fold=8, arch=-30, roll=6, brown=0.6)),
    # those in their prime
    ("d", -72, 0.068, 0.144, 0.120, dict(tilt=10, droop=56, fold=10, arch=-36, roll=26, flip=True, wave=0.003)),
    ("b", -10, 0.042, 0.156, 0.110, dict(tilt=2, droop=56, fold=10, arch=-40, sway=-16)),
    ("c", 58, 0.066, 0.150, 0.114, dict(tilt=4, droop=50, fold=13, arch=-36, roll=-18, wave=0.003)),
    ("a", 122, 0.062, 0.168, 0.118, dict(tilt=20, droop=56, fold=10, arch=-32, roll=-16)),
    ("b", -150, 0.056, 0.182, 0.112, dict(tilt=22, droop=54, fold=12, arch=-30, roll=12, flip=True)),
    # the younger ones, on top
    ("a", -58, 0.048, 0.204, 0.106, dict(tilt=26, droop=60, fold=15, arch=-34, roll=20, flip=True, brown=0.1, wave=0.003)),
    ("d", 34, 0.044, 0.196, 0.100, dict(tilt=16, droop=60, fold=14, arch=-34, sway=16, roll=-10, brown=0.1)),
    ("c", 168, 0.032, 0.220, 0.106, dict(tilt=52, droop=52, fold=15, arch=-30, brown=0.05, young=0.25)),
    # one that is opening, and one still rolled up
    ("a", 100, 0.030, 0.224, 0.088, dict(tilt=66, droop=16, fold=62, arch=34, roll=-30, wave=0.001, brown=0.0, young=0.7)),
    ("b", -30, 0.010, 0.196, 0.098, dict(tilt=84, droop=-4, brown=0.0, young=1.0, scroll=(0.0014, 0.0010))),
]


def plant(turn=0, who=None, seed=1):
    """A calathea in an old flower pot."""
    deep, r = 0.113, 0.060  # where the earth is, and how wide the pot is there
    green, wooden = calathea_leaf(), calathea_stalk()
    made = []
    rng = np.random.default_rng(seed)
    for i, (pic, way, reach, rise, long, how) in enumerate(GROWN):
        a = math.radians(way)
        foot = Vector((math.sin(a) * 0.012, -math.cos(a) * 0.012, deep + 0.005)) + Vector((*rng.uniform(-0.004, 0.004, 2), 0))
        joint = Vector((math.sin(a) * reach, -math.cos(a) * reach, deep + rise))
        up, lean = math.radians(how.get("tilt", 0)), math.radians(how.get("roll", 0))
        along = Vector((math.sin(a) * math.cos(up), -math.cos(a) * math.cos(up), math.sin(up)))
        side = Vector((-math.cos(a), -math.sin(a), 0))
        made.append(stalk(foot, joint, along, side.cross(along) * math.cos(lean) - side * math.sin(lean), wooden, 0.0019 + 0.004 * (long - 0.09), i))
        made.append(leaf(pic, green, joint, long, way, seed=i, **how))
    return [together("plant", made), *potting(r, deep, 3, spilled=((0.0683, 0.1383, 9), (0.0545, 0.0105, 16))), *pot()]


def flowerpot(name, tint=(0.41, 0.186, 0.098), water=0.027, dish=None):
    """An old flower pot. Water climbs a little way up in the clay out of the saucer, and leaves its lime where it stops
    (at about `water` metres; in a saucer at `dish` metres from the middle); more comes through higher up."""
    m = Mat(name)
    p = m.at()
    r, z = m.sum("LENGTH", p * (1, 1, 0)), p.part(2)
    big, mid, fine = m.noise(p, 11, 4, 0.6), m.noise(p, 52, 5, 0.62), m.noise(p, 480, 5, 0.75)
    flecks = m.noise(p, 1300, 2, 0.6)
    colour = m.mix(1.0, tint, m.mix(mid * 0.7 + fine * 0.3, (0.74, 0.70, 0.67), (1.22, 1.25, 1.28)), "MULTIPLY")
    colour = m.mix(m.step(big, 0.52, 0.75) * 0.35, colour, (0.33, 0.115, 0.050))  # hotter there in the kiln
    # lime: where the damp ended, and in clouds that ran down from under the rim
    level = (dish - r if dish else z) + (m.noise(p, 17, 3) - 0.5) * 0.016 + (mid - 0.5) * 0.005 - (0 if dish else water)
    damp = m.step(level, 0.002, -0.003)
    line = m.step(level, -0.006, 0.0) * m.step(level, 0.0035, 0.0008)
    older = m.step(level, 0.004, 0.0105) * m.step(level, 0.0135, 0.0118) * m.step(mid, 0.40, 0.60)
    run = m.noise(m.at(scale=(1, 1, 0.16)), 34, 6, 0.70)
    cloud = m.step(run * 0.65 + big * 0.45, 0.57, 0.74) * m.step(fine, 0.25, 0.65)
    lime = m.sum("MINIMUM", line * (0.35 + 0.6 * fine) + older * 0.35 + cloud * 0.60, 0.9)
    colour = m.mix(damp * 0.40, colour, tuple(c * 0.42 for c in tint))
    colour = m.mix(lime, colour, (0.62, 0.545, 0.46))
    colour = m.mix(m.edge(0.0028) * 0.45 * m.step(mid, 0.35, 0.62), colour, (0.60, 0.36, 0.23))
    colour = m.mix(m.corner(0.016) * 0.55, colour, (0.10, 0.050, 0.028))
    colour = m.mix(m.step(flecks, 0.66, 0.74) * 0.5, colour, (0.60, 0.42, 0.30))  # sand in the clay
    pits = m.step(m.cells(p, 300), 0.20, 0.07) * m.step(m.noise(p, 60, 2), 0.50, 0.62)
    # the lines that fingers leave while it turns
    rings = m.noise(m.at(scale=(0.04, 0.04, 1)), 105, 3, 0.55)
    return m.out(
        base=colour,
        rough=0.78 + 0.15 * lime - 0.10 * damp,
        spec=0.28,
        height=[(rings, 0.0011), (mid, 0.0007), (fine, 0.00030), (1.0 - pits, 0.0006), (lime, 0.00012)],
    )


def pot(seed=0):
    side = curve([(0.0445, 0.0045), (0.0475, 0.030), (0.0545, 0.066), (0.0605, 0.098), (0.0622, 0.1035)], fine=3)
    lip = curve([(0.0665, 0.1045), (0.0690, 0.1075), (0.0708, 0.118), (0.0722, 0.1290), (0.0712, 0.1322), (0.0682, 0.1335), (0.0655, 0.1318), (0.0645, 0.126), (0.0632, 0.112)], fine=3)
    line = [(0.0, 0.0016), (0.034, 0.0016), (0.0400, 0.0), (0.0432, 0.0012)] + [tuple(q) for q in side] + [tuple(q) for q in lip] + [(0.058, 0.100)]
    body = turned("pot", [(q[0], q[1] + 0.0052) for q in line], flowerpot("pot"), 72, 0.0016, seed, 0.05)
    dish = [(0.0, 0.0008), (0.040, 0.0008), (0.0545, 0.0), (0.0590, 0.0016)] + [tuple(q) for q in curve([(0.0612, 0.006), (0.0668, 0.0185), (0.0690, 0.0225), (0.0672, 0.0240), (0.0645, 0.0215), (0.0590, 0.0085), (0.0540, 0.0056)], fine=3)] + [(0.0, 0.0052)]
    return [body, turned("saucer", dish, flowerpot("saucer", dish=0.0605), 72, 0.0012, seed + 5, 0.05)]


# ---- the small one: a haworthia, with white bands across the backs of its leaves --------------------------------------------
RINGS, ROUND = 15, 12


def spike(at, way, rise, long, wide, curl, mat, seed=0, old=0.0, young=0.0, twist=0.0):
    """One of its leaves: a thick narrow point, hollow on top and round below, keeled toward its end. It grows out from
    `at` toward `way` (degrees), `rise` degrees up, and curls up by `curl` on the way."""
    rng = np.random.default_rng(seed)
    v = np.linspace(0, 1, RINGS) ** 0.92
    up = rise + curl * v**1.2 + rng.uniform(-40, 14) * np.clip(v - 0.72, 0, 1) / 0.28 * rng.uniform()  # its point goes its own way
    T, B, N = _ways(way + rng.uniform(-17, 17) * v**1.5, up, twist * v)
    C = np.asarray(at) + np.concatenate([[(0, 0, 0)], np.cumsum((T[1:] + T[:-1]) / 2 * np.diff(v)[:, None] * long, 0)])
    w = wide * (0.88 + 0.12 * np.clip(v / 0.12, 0, 1)) * np.clip(1 - v, 0, 1) ** 0.72 * (1 + 0.28 * v) + 0.00035
    deep = w * (0.46 + 0.10 * v) * (1 - 0.55 * old)
    pts, uv, side = [], [], []
    for j in range(RINGS):
        for i in range(ROUND + 1):
            a = 2 * math.pi * i / ROUND  # from the one margin round the back to the other, then over the top
            c, s_ = math.cos(a), math.sin(a)
            x = w[j] / 2 * math.copysign(abs(c) ** 0.9, c)
            if s_ > 0:
                z = -deep[j] * (s_ ** (0.95 + 0.5 * v[j]))
            else:
                z = deep[j] * (0.30 * abs(s_) - 0.42 * (1 - v[j]) * abs(s_) ** 2)
            pts.append(C[j] + B[j] * x + N[j] * z)
            uv.append((c * w[j] / 2 if s_ >= -1e-6 else c * w[j] / 2 + 0.05, v[j] * long))
            side.append(1.0 if s_ > 0.01 else (0.55 if s_ > -0.01 else 0.0))
    k = ROUND + 1
    f = [(j * k + i, j * k + i + 1, (j + 1) * k + i + 1, (j + 1) * k + i) for j in range(RINGS - 1) for i in range(ROUND)]
    f.append(tuple((RINGS - 1) * k + i for i in range(ROUND)))
    o = _uv(add("spike", [tuple(q) for q in pts], [tuple(reversed(q)) for q in f], mat, True), uv)
    e = o.modifiers.new("seam", "WELD")
    e.merge_threshold = 1e-6
    along = v.repeat(k)
    _dyed(o, "age", np.stack([0 * along + old, 0 * along + young, np.array(side), 0 * along + rng.uniform()], 1))
    _dyed(o, "where", np.stack([along, along, along, along], 1))
    return o


def zebra(name="haworthia"):
    m = Mat(name)
    p, uv = m.at(), m.at("UV")
    age, where = dye(m, "age"), dye(m, "where")
    old, young, back = age.part(0), age.part(1), age.part(2)
    lot = own(age)  # a number of its own for each leaf
    along = where.part(0)
    x, y = uv.part(0), uv.part(1)
    big = m.noise(p, 70, 3, 0.6)
    # the bands: rows of small white warts that have run together, bent like a bow, never quite level, and coming apart
    # toward the margins. How far a place is from the middle of its row, and how far from the nearest wart in that row:
    fine_ = m.noise(m.at("UV"), 1100, 3, 0.6)
    wob = m.noise(m.at("UV", scale=(1.5, 1, 1)), 200, 2, 0.5)
    row = (y - m.sum("ABSOLUTE", x) * 0.42 + (wob - 0.5) * 0.0040) / 0.00265 + lot * 7.0
    off = m.sum("ABSOLUTE", m.sum("FRACT", row) - 0.5) * 2.0
    seat = m.new("ShaderNodeCombineXYZ")
    m.put(seat.inputs[0], x / 0.00125)
    m.put(seat.inputs[1], m.sum("FLOOR", row) + 0.5)
    near = m.cells(S(m, seat.outputs[0]), 1.0, random=0.75)
    near.socket.node.voronoi_dimensions = "2D"
    field = off * 0.95 + near * 0.85 + (fine_ - 0.5) * 0.18 + (big - 0.5) * 0.45 + m.sum("ABSOLUTE", x) * 26.0
    wart = m.step(field, 0.95, 0.15) * m.step(back, 0.35, 0.75)
    band = m.step(wart, 0.26, 0.56)
    dots = m.step(m.cells(m.at("UV"), 520), 0.20, 0.10) * m.step(m.noise(m.at("UV"), 160, 2), 0.50, 0.60) * m.step(back, 0.75, 0.45)
    grown = m.step(along, 0.02, 0.16)
    warts = m.sum("MAXIMUM", band, dots * 0.8) * grown
    green = m.mix(big, (0.042, 0.102, 0.024), (0.092, 0.178, 0.042))
    green = m.mix(m.step(along, 0.45, 0.0) * 0.55 + young * 0.35, green, (0.150, 0.235, 0.070))
    green = m.mix(m.step(along + (big - 0.5) * 0.5 + lot * 0.25, 0.84, 1.24) * (0.15 + 0.6 * lot), green, (0.130, 0.066, 0.030))  # sun has browned the ends
    colour = m.mix(warts * 0.93, green, m.mix(fine_, (0.44, 0.46, 0.33), (0.68, 0.68, 0.55)))
    # the points dry up, on some leaves more than on others
    end = m.step(along + (lot - 0.72) * 0.20 + (fine_ - 0.5) * 0.05, 0.955, 0.99)
    colour = m.mix(end, colour, m.mix(m.noise(p, 800, 3), (0.105, 0.058, 0.030), (0.33, 0.235, 0.145)))
    colour = m.mix(m.step(old + (big - 0.5) * 0.3, 0.30, 0.52) * 0.8, colour, m.mix(warts, (0.20, 0.080, 0.032), (0.58, 0.45, 0.30)))
    papery = m.mix(m.noise(m.at("UV", scale=(1, 0.12, 1)), 900, 4), (0.17, 0.095, 0.045), (0.46, 0.33, 0.19))
    colour = m.mix(m.step(old + (big - 0.5) * 0.4, 0.70, 0.86), colour, m.mix(warts * 0.5, papery, (0.55, 0.45, 0.31)))
    dust = m.step(m.facing().part(2), 0.2, 1.0) * m.step(m.noise(p, 260, 4, 0.7), 0.35, 0.8) * 0.10
    colour = m.mix(dust, colour, (0.42, 0.38, 0.31))
    return m.out(
        base=colour,
        rough=0.40 + 0.22 * warts + 0.30 * m.sum("MAXIMUM", old, end) + 1.2 * dust,
        spec=0.45,
        height=[(m.sum("MAXIMUM", wart, dots) * grown, 0.00036), (m.noise(p, 1500, 2), 0.00004), (m.noise(m.at("UV", scale=(1, 0.15, 1)), 700, 3), 0.00012)],
    )


def rosette(at, n, long, wide, mat, seed=0, lean=(0, 0), old=3):
    """A haworthia: one leaf after another, each about 137 degrees further round, the oldest at the bottom."""
    rng = np.random.default_rng(seed)
    made = []
    for i in range(n):
        a = i / (n - 1)  # 0 the oldest, 1 the one that is just coming
        way = i * 137.5 + rng.uniform(-13, 13) + 20
        far, high = 0.17 * long * (1 - a) ** 0.8, 0.30 * long * a
        r = math.radians(way)
        foot = Vector((math.sin(r) * far, -math.cos(r) * far, high))
        size = (0.78 + 0.9 * a - 1.05 * a * a) * (1 - 0.55 * max(0, a - 0.72) / 0.28) * rng.uniform(0.84, 1.10)
        dry = 1.0 if i < old else (0.5 if i in (old + 1, old + 6) else 0.0)
        rise = 17 + 60 * a**0.9 + rng.uniform(-8, 8) + 4 * dry
        o = spike(foot, way, rise, long * size * (1 - 0.52 * dry), wide * (1.05 - 0.42 * a) * (1 - 0.3 * dry), 38 - 24 * a - 34 * dry + rng.uniform(-14, 14), mat, seed * 100 + i, dry, a**3, rng.uniform(-16, 16))
        made.append(o)
    turn_ = mathutils.Matrix.Translation(at) @ mathutils.Euler((math.radians(lean[0]), math.radians(lean[1]), 0)).to_matrix().to_4x4()
    for o in made:
        o.data.transform(turn_)
    return made


def gravel(r, z, seed=0):
    """Small stones on top of the earth, close together, up to z in the middle."""
    rng = np.random.default_rng(seed)
    m = Mat("gravel")
    p = m.at()
    n, f = m.noise(p, 420, 4, 0.65), m.noise(p, 1500, 3, 0.7)
    kinds_ = m.ramp(m.chance(), (0.0, (0.46, 0.41, 0.34)), (0.22, (0.60, 0.57, 0.51)), (0.40, (0.30, 0.22, 0.155)), (0.55, (0.22, 0.205, 0.185)), (0.70, (0.50, 0.37, 0.25)), (0.86, (0.115, 0.108, 0.100)), (1.0, (0.55, 0.45, 0.38)))
    colour = m.mix(1.0, kinds_, m.mix(n, (0.62, 0.61, 0.59), (1.25, 1.26, 1.27)), "MULTIPLY")
    colour = m.mix(m.corner(0.004) * 0.7, colour, (0.030, 0.021, 0.014))
    m.out(base=colour, rough=0.62 + 0.25 * f, spec=0.4, height=[(n, 0.00035), (f, 0.00012)])
    grit = Mat("grit")  # what is between them: the same, but finer
    c, e = grit.cells(None, 700, colour=True), grit.cells(None, 700)
    grit.out(base=grit.mix(c.part(0), (0.11, 0.082, 0.057), (0.42, 0.35, 0.27)) * (1.15 - e * 1.1), rough=0.9, height=(1.0 - e, 0.0009))
    taken, layers = [], []
    for size, tries, fine in ((0.0038, 70, 2), (0.0028, 420, 1), (0.0019, 1300, 1)):
        spots = []
        for _ in range(tries):
            a, q = rng.uniform(0, 6.283), math.sqrt(rng.uniform()) * (r - size * 0.9)
            s = size * rng.uniform(0.75, 1.15)
            x, y = q * math.cos(a), q * math.sin(a)
            if all((x - u) ** 2 + (y - w) ** 2 > (0.74 * (s + t)) ** 2 for u, w, t in taken):
                taken.append((x, y, s))
                spots.append(((x, y, z + 0.0012 - 0.0030 * (q / r) ** 2 + rng.uniform(-0.0006, 0.0008)), (s * 1.1, s * rng.uniform(0.75, 1.0), s * rng.uniform(0.6, 0.9))))
        layers.append(lumps("gravel", spots, m.mat, fine, seed + fine, 0.05, 7 if fine == 2 else 4))
    under = sheet("bed", lambda u, v: (v * r * math.cos(6.28319 * u), v * r * math.sin(6.28319 * u), z - 0.0002 - 0.0026 * v * v), 40, 5, grit.mat, True)
    return [under, *layers]


def small_pot(seed=0):
    """By our potter: dipped upside down into the oat glaze, and not quite to the foot."""
    out = curve([(0.0290, 0.0), (0.0308, 0.0016), (0.0352, 0.011), (0.0425, 0.027), (0.0462, 0.042), (0.0466, 0.052), (0.0462, 0.0575)], fine=4)
    lip = curve([(0.0462, 0.0575), (0.0456, 0.0597), (0.0443, 0.0602), (0.0432, 0.0586), (0.0434, 0.053), (0.0437, 0.042)], fine=4)[1:]
    line = [(0.0, 0.0022), (0.022, 0.0022), (0.0245, 0.0)] + [tuple(q[:2]) for q in [*out, *lip]]
    return turned("small pot", line, stoneware("small pot", OAT, 0.019, speck=1.2), 80, 0.0014, seed, 0.05)


def succulent(turn=0, who=None, n=44, seed=2):
    """A haworthia with a young one beside it, in a small stoneware pot with gravel."""
    skin = zebra()
    top = 0.0555
    big = rosette((-0.006, 0.003, top - 0.002), n, 0.074, 0.0136, skin, seed, (4, -5))
    young = rosette((0.0215, -0.0160, top + 0.0002), 14, 0.029, 0.0076, skin, seed + 1, (3, 3), 0)
    return [together("haworthia", big + young), *gravel(0.0436, top, seed), small_pot()]
