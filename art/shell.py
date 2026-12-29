# The empty room: walls that somebody trowelled by hand, the floor, two casement windows that have been painted many times,
# and the skirting. Nothing in it is quite straight, by a millimetre or two.
from forms import *  # noqa: F403 (and craft)
from lights import *  # noqa: F403
from nodes import Mat, S

BACK = -4.6  # how far it goes on behind the eye
ROUND = 0.009  # walls meet one another and the ceiling in a corner as round as a finger
WHITE = (0.72, 0.69, 0.63)
quad = [(0, 1, 2, 3)]


def shell():
    plaster = trowelled()
    walls(plaster)
    floor = surfaced("floor", "herringbone_parquet", 0.55, (0.34, 0.215, 0.125), 0.9, 0.001, None)
    add("behind", [(W + 0.02, BACK, 0), (-W - 0.02, BACK, 0), (-W - 0.02, BACK, CEIL), (W + 0.02, BACK, CEIL)], quad, plaster)
    add("floor", [(-W, BACK, 0), (W, BACK, 0), (W, 0, 0), (-W, 0, 0)], quad, floor)
    paint = {way: painted_wood(f"painted wood {way}", way) for way in "xyz"}
    paint["sill"] = painted_wood("painted sill", "y", sill=True)
    for side in (-1, 1):
        window(side, paint)
    board = soft([(0, 0), (0.016, 0), (0.016, 0.082), (0.011, 0.092), (0.011, 0.100), (0.006, 0.112), (0, 0.112)], 0.0022)
    run("skirting", board, 2 * W, lambda s, a, b: (-W + s, -a, b), paint["x"])
    for side in (-1, 1):
        run("skirting", board, -BACK - 0.02, lambda s, a, b: (side * (W - a), BACK + s, b), paint["y"])


def elsewhere(m, colour):
    """Work a material out in full only where the eye rests on it. Light that comes round by way of it needs no more than
    its colour, and is worked out sooner so."""
    d = m.new("ShaderNodeBsdfDiffuse")
    m.put(d.inputs[0], colour)
    x = m.new("ShaderNodeMixShader")
    m.nt.links.new(m.new("ShaderNodeLightPath").outputs["Is Camera Ray"], x.inputs[0])
    m.nt.links.new(d.outputs[0], x.inputs[1])
    m.nt.links.new(m.b.outputs[0], x.inputs[2])
    m.nt.links.new(x.outputs[0], m.nt.nodes["Material Output"].inputs[0])
    return m.mat


# ---- the plaster ----------------------------------------------------------------------------------------------
# The walls are trowelled here the way they are on a building site: some hundreds of passes of a steel trowel, each pressing
# what is under it to a flat of its own, dragging grit along, and leaving a ridge where it lifts off. What comes out is a
# picture of the wall unrolled (left wall, back, right wall, and the ceiling folded up): how far it stands out in
# millimetres, how often the steel went over it, and where it is cracked or pitted.
GRID = 0.0015  # metres to a point of it
LEFT, LOW = -2.64, 0.40  # its lower left corner: metres along the walls from the middle of the back one, and up
ACROSS, UP = 3520, 1900


def unrolled(x, y, z):
    """Where a place on the walls or the ceiling is on that picture."""
    u = -W + y if x < -W + ROUND / 2 else W - y if x > W - ROUND / 2 else x
    v = z if z < CEIL - 0.002 or y > -ROUND else CEIL - y
    return (u - LEFT) / (ACROSS * GRID), (v - LOW) / (UP * GRID)


def hills(dice, size):
    """Smooth unevenness, its hills about `size` metres apart, from -1 to 1."""
    a = dice.standard_normal((round(UP * GRID / size * 2) + 4, round(ACROSS * GRID / size * 2) + 4))
    for ax, n in ((0, UP), (1, ACROSS)):
        x = np.linspace(1, a.shape[ax] - 3 - 1e-6, n)
        i = np.floor(x).astype(int)
        t = (x - i).reshape((-1, 1) if ax == 0 else (1, -1))
        w = ((1 - t) ** 3, 3 * t**3 - 6 * t**2 + 4, -3 * t**3 + 3 * t**2 + 3 * t + 1, t**3)
        a = sum(np.take(a, i + k - 1, ax) * w[k] / 6 for k in range(4))
    return (a / a.std() * 0.5).astype(np.float32)


def eased(d, over):
    q = np.clip(d / over, 0, 1)
    return q * q * (3 - 2 * q)


def trowel(h, tone, dice):
    """One pass: an arc as long as an arm makes, as wide as the steel."""
    cx, cy = dice.uniform(0, ACROSS), dice.uniform(0, UP)
    a = dice.normal(0.35, 0.55) + (math.pi / 2 if dice.random() < 0.45 else 0)
    long, wide, bend = dice.uniform(0.28, 0.85), dice.uniform(0.10, 0.24), dice.uniform(0.45, 1.6) * dice.choice((-1, 1))
    half = int((long / 2 + wide / 2 + long**2 / 8 / abs(bend)) / GRID)
    x0, x1, y0, y1 = max(0, int(cx) - half), min(ACROSS, int(cx) + half), max(0, int(cy) - half), min(UP, int(cy) + half)
    if x1 - x0 < 20 or y1 - y0 < 20:
        return
    here = np.s_[y0:y1, x0:x1]
    x, y = np.meshgrid((np.arange(x0, x1, dtype=np.float32) - cx) * GRID, (np.arange(y0, y1, dtype=np.float32) - cy) * GRID)
    s = x * math.cos(a) + y * math.sin(a)
    t = y * math.cos(a) - x * math.sin(a) - s * s / 2 / bend
    ends = eased(long / 2 - np.abs(s), 0.07)
    under = ends * eased(wide / 2 - t, dice.choice((0.007, 0.014, 0.03, 0.04))) * eased(wide / 2 + t, dice.choice((0.014, 0.03, 0.04)))
    if under.sum() < 1:
        return
    # what sticks to the steel draws lines along the way it goes
    n = int(wide * 1.4 / GRID)
    drawn = sum(np.interp(np.arange(n) / k, np.arange(n // k + 2), dice.standard_normal(n // k + 2)) * f for k, f in ((3, 0.045), (12, 0.12)))
    drawn[dice.integers(0, n, 2)] -= dice.uniform(0.03, 0.12, 2)
    drawn = np.interp((t + wide * 0.7) / GRID, np.arange(n), drawn).astype(np.float32)
    was = h[here]
    flat = (was * under).sum() / under.sum() + dice.normal(0, 1.4) * (t / wide) + dice.normal(0, 1.2) * (s / long)
    flat = flat + dice.uniform(-0.45, 0.45) * ((2 * t / wide) ** 2 - 1) + drawn
    press = dice.uniform(0.45, 0.85) * under
    lifts = np.clip(np.interp(s, np.linspace(-long / 2, long / 2, 9), dice.normal(-0.5, 0.9, 9)), 0, 1.3)
    ridge = 0.09 * dice.uniform(0.2, 1) * lifts * ends * np.exp(-(((t - wide / 2) / dice.uniform(0.0016, 0.004)) ** 2))
    h[here] = was * (1 - press) + flat * press + ridge
    tone[here] = tone[here] * (1 - press) + press * (dice.normal(0, 1) + drawn * 3)


def hairline(dark, dice, points, thick):
    """A crack: from point to point, never straight, thinner toward its end."""
    p = [np.array(q, float) for q in points]
    for k in range(7):
        p = [q for a, b in zip(p, p[1:]) for q in (a, (a + b) / 2 + dice.normal(0, 0.13, 2) * np.linalg.norm(b - a))] + [p[-1]]
    way = np.concatenate([np.linspace(a, b, 12, endpoint=False) for a, b in zip(p, p[1:])])
    x, y = (way[:, 0] - LEFT) / GRID, (way[:, 1] - LOW) / GRID
    much = thick * np.linspace(1, 0.25, len(x)) * np.clip(1.1 + np.interp(np.arange(len(x)), np.linspace(0, len(x), 40), dice.normal(0, 0.45, 40)), 0.15, 1.6)
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    line = np.zeros_like(dark)
    for dx in (0, 1):
        for dy in (0, 1):
            share = np.abs(1 - dx - (x - i)) * np.abs(1 - dy - (y - j)) * much
            ok = (i + dx >= 0) & (i + dx < ACROSS) & (j + dy >= 0) & (j + dy < UP)
            np.maximum.at(line, (j[ok] + dy, i[ok] + dx), share[ok])
    np.maximum(dark, line, out=dark)


def dab(x, z, r):
    """A window onto the picture round a place on the back wall, and how far each point of it is from there."""
    i, j, k = round((x - LEFT) / GRID), round((z - LOW) / GRID), math.ceil(r / GRID) + 1
    here = np.s_[max(0, j - k) : j + k, max(0, i - k) : i + k]
    b, a = np.mgrid[here]
    return here, np.hypot(a * GRID + LEFT - x, b * GRID + LOW - z)


def relief(seed=5, passes_=700):
    dice = np.random.default_rng(seed)
    h = hills(dice, 0.55) * 1.5 + hills(dice, 0.22) * 1.1 + hills(dice, 0.09) * 0.40 + hills(dice, 0.03) * 0.09
    tone, dark = np.zeros_like(h), np.zeros_like(h)
    for _ in range(passes_):
        trowel(h, tone, dice)
    # holes where pictures hung before, filled and rubbed down with a thumb
    for x, z, r in ((-0.345, 1.835, 0.016), (0.262, 1.415, 0.011)):
        here, d = dab(x, z, r * 2.2)
        on = eased(r * 2.2 - d, r * 2)
        h[here] += (h[here].mean() + 0.10 - h[here]) * on * 0.9
        tone[here] = tone[here] * (1 - on) + 2.4 * on
    # bubbles that opened under the steel
    for _ in range(90):
        r = dice.uniform(0.0009, 0.0022)
        here, d = dab(dice.uniform(-2.6, 2.6), dice.uniform(0.45, 3.2), 0.006)
        dark[here] = np.maximum(dark[here], dice.uniform(0.25, 0.7) * eased(r * 1.7 - d, r))
    # hairlines, where houses get them: down from the ceiling, and up from the corners of the windows
    hairline(dark, dice, [(0.93, 2.70), (0.85, 2.30), (0.90, 2.02), (0.82, 1.84)], 0.75)
    hairline(dark, dice, [(0.86, 2.27), (0.76, 2.17), (0.73, 2.06)], 0.5)
    hairline(dark, dice, [(-W - 0.10, 2.30), (-W - 0.20, 2.48), (-W - 0.24, 2.68)], 0.95)
    hairline(dark, dice, [(W + 0.10, 2.30), (W + 0.16, 2.45)], 0.8)
    h -= dark * 0.35
    # and then it was painted, more than once
    for a in (h, tone):
        for ax in (0, 1):
            a += (np.roll(a, 1, ax) + np.roll(a, -1, ax) - 2 * a) * 0.25
    return np.stack([h - h.mean(), tone, dark, np.ones_like(h)], -1).astype(np.float32)


def wall_picture():
    """The picture of the walls, worked out once and kept (see kept() in forms.py) until the way it is made changes."""
    import inspect

    made = "".join(inspect.getsource(f) for f in (relief, trowel, hairline, dab, hills, eased)) + repr((GRID, LEFT, LOW, ACROSS, UP))
    path = os.path.join(KEEP, f"plaster-{hashlib.sha1(made.encode()).hexdigest()[:12]}.npy")
    if not os.path.exists(path):
        os.makedirs(KEEP, exist_ok=True)
        np.save(path + ".part.npy", relief().astype(np.float16))
        os.replace(path + ".part.npy", path)
    img = bpy.data.images.new("plaster", ACROSS, UP, float_buffer=True, is_data=True)
    img.pixels.foreach_set(np.load(path).astype(np.float32).ravel())
    img.update()
    return img


def trowelled():
    """Lime plaster under a few coats of warm white: flat to the hand, and never to the light."""
    m = Mat("plaster", PAINT)
    p = m.at()
    n = m.new("ShaderNodeTexImage", image=wall_picture(), interpolation="Cubic")
    m.put(n.inputs[0], m.at("UV"))
    wall = S(m, n.outputs[0])
    out, tone, dark = (wall.part(i) for i in range(3))
    broad, fine = m.noise(p, 1.5, 4, 0.55), m.noise(p, 230, 3, 0.65)
    x, y, z = (p.part(i) for i in range(3))
    # dust in the corners, and where the ceiling meets the wall
    # (how far off the second nearest of the three planes is: the nearest is the one this place is on)
    a, b, c = W - m.sum("ABSOLUTE", x), 0.0 - y, CEIL - z
    near = m.sum("MAXIMUM", m.sum("MINIMUM", a, b), m.sum("MINIMUM", m.sum("MAXIMUM", a, b), c))
    dust = m.step(near, 0.055, 0.0) + m.step(near, 0.011, 0.001) * m.step(m.noise(p, 14, 3), 0.25, 0.65) * 1.3
    paint = AS_MADE["paint"]
    light = 1.0 + 0.07 * (broad - 0.5) + 0.009 * tone + 0.035 * (fine - 0.5)
    colour = m.mix(broad, (0.994, 1.0, 1.012), (1.006, 1.0, 0.984)) * paint * light
    colour = m.mix(dust * 0.16, colour, tuple(c * 0.62 for c in paint))
    colour = m.mix(dark * 0.72, colour, tuple(c * 0.34 for c in paint))
    m.out(base=colour, rough=0.80 - 0.035 * tone, spec=0.28, height=[(out, 0.001), (fine, 0.00010)])
    return elsewhere(m, paint)


def bulge(x, y, z):
    """How far the wall stands in or out here."""
    p = Vector((x, y, z))
    return 0.0024 * mathutils.noise.noise(p / 0.62 + Vector((3.3, 1.7, 9.2))) + 0.0011 * mathutils.noise.noise(p / 0.21)


def spread(a, b, step, *also):
    """Numbers from a to b, about `step` apart, and through all of `also`."""
    stops = sorted({a, b, *also})
    out = [a]
    for p, q in zip(stops, stops[1:]):
        n = max(1, round((q - p) / step))
        out += [p + (q - p) * k / n for k in range(1, n + 1)]
    return out


def papered(o, uvs, name="UVMap"):
    """Give a mesh a UV map: a place (u, v) for every corner."""
    layer = o.data.uv_layers.new(name=name)
    idx = np.empty(len(o.data.loops), dtype=np.int32)
    o.data.loops.foreach_get("vertex_index", idx)
    layer.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32)[idx].ravel())
    return o


def walls(plaster):
    """The three walls in one piece, round the corners and over into the ceiling."""
    y0, y1, z0, z1 = (w + way * 0.014 for w, way in zip(WIN, (-1, 1, -1, 1)))  # its edges are behind the casing
    r = ROUND
    path = [(-W, y, 1, 0) for y in spread(BACK, -r, 0.035, y0, y1)]
    path += [(-W + r - r * math.cos(a), -r + r * math.sin(a), math.cos(a), -math.sin(a)) for a in (Q * k / 6 for k in range(1, 6))]
    path += [(x, 0, 0, -1) for x in spread(-W + r, W - r, 0.022)]
    path += [(W - r + r * math.sin(a), -r + r * math.cos(a), -math.sin(a), -math.cos(a)) for a in (Q * k / 6 for k in range(1, 6))]
    path += [(W, y, -1, 0) for y in reversed(spread(BACK, -r, 0.035, y0, y1))]
    rise = [(z, 0.0, 1.0) for z in spread(0, CEIL - r, 0.026, z0, z1)]
    rise += [(CEIL - r + r * math.sin(a), r - r * math.cos(a), math.cos(a)) for a in (Q * k / 6 for k in range(1, 7))]
    v, f = [], []
    for z, off, out in rise:
        for x, y, nx, ny in path:
            q = (x + nx * off, y + ny * off, z)
            b = bulge(*q)
            v.append((q[0] + nx * out * b, q[1] + ny * out * b, q[2] - math.sqrt(max(0, 1 - out * out)) * b))
    w = len(path)
    uv = [unrolled(x + nx * off, y + ny * off, z) for z, off, out in rise for x, y, nx, ny in path]
    for j in range(len(rise) - 1):
        for i in range(w - 1):
            ya, yb = sorted((path[i][1], path[i + 1][1]))
            if path[i][2] == path[i + 1][2] != 0 and ya > y0 - 1e-6 and yb < y1 + 1e-6 and rise[j][0] > z0 - 1e-6 and rise[j + 1][0] < z1 + 1e-6:
                continue  # the window
            f.append((j * w + i, (j + 1) * w + i, (j + 1) * w + i + 1, j * w + i + 1))
    papered(add("walls", v, f, plaster, True), uv)
    xs, ys = spread(-W + r, W - r, 0.05), spread(BACK, -r, 0.05)
    v = [(x, y, CEIL - bulge(x, y, CEIL)) for y in ys for x in xs]
    w = len(xs)
    f = [(j * w + i, (j + 1) * w + i, (j + 1) * w + i + 1, j * w + i + 1) for j in range(len(ys) - 1) for i in range(w - 1)]
    papered(add("ceiling", v, f, plaster, True), [unrolled(x, y, CEIL) for y in ys for x in xs])
    add("above", [(-W - 0.1, BACK - 0.1, CEIL + 0.012), (W + 0.1, BACK - 0.1, CEIL + 0.012), (W + 0.1, 0.1, CEIL + 0.012), (-W - 0.1, 0.1, CEIL + 0.012)], quad, plaster)


# ---- painted wood -----------------------------------------------------------------------------------------------
def painted_wood(name, way, sill=False):
    """Wood under more coats of paint than anybody counted, brushed along its length (`way`), knocked off here and there."""
    m = Mat(name)
    p = m.at()
    lie = {"x": (0.035, 1, 1), "y": (1, 0.035, 1), "z": (1, 1, 0.035)}[way]
    hairs = m.noise(m.at(scale=lie), 330, 3, 0.6)
    ropes = m.noise(m.at(scale=tuple(c * 1.6 if c < 1 else 1 for c in lie)), 85, 3, 0.55)
    cloud, small = m.noise(p, 5, 4, 0.6), m.noise(p, 55, 5, 0.68)
    colour = m.mix(cloud, tuple(c * k for c, k in zip(WHITE, (0.965, 0.955, 0.935))), tuple(c * 1.035 for c in WHITE))
    colour = colour * (0.985 + 0.03 * ropes)
    shut = m.corner(0.012)
    colour = m.mix(shut * 0.42, colour, (0.36, 0.31, 0.25))
    # Knocked off where hands, buckles and flower pots come by: along the nose of the sill, and on a corner now and then.
    # First the paint goes, then the primer, then there is wood.
    if sill:
        where = m.step(W - m.sum("ABSOLUTE", p.part(0)), 0.056, 0.072) * 0.23 + m.step(m.noise(p, 3.3, 1), 0.40, 0.66) * 0.10
    else:
        where = m.edge(0.003) * 0.17 + m.step(m.noise(p, 2.6, 1), 0.50, 0.72) * 0.09
    knocked = m.noise(p, 34, 4, 0.55) + where
    off = m.step(knocked, 0.895, 0.905)
    bare = m.step(knocked, 0.925, 0.94)
    grain = m.noise(m.at(scale=lie), 420, 4, 0.7)
    colour = m.mix(off, colour, (0.60, 0.575, 0.53))
    colour = m.mix(bare, colour, m.mix(grain, (0.20, 0.125, 0.070), (0.42, 0.285, 0.170)))
    rough = 0.36 + 0.12 * m.step(cloud * 0.5 + small * 0.5, 0.4, 0.65) + 0.10 * shut + 0.30 * off
    m.out(base=colour, rough=rough, spec=0.45, height=[(small, 0.00025), (ropes, 0.00030), (hairs, 0.00010), (1.0 - off, 0.00035), (1.0 - bare, 0.0002)])
    return elsewhere(m, WHITE)


def soft(points, r, steps=3):
    """An outline with its corners rounded, as coats of paint round them."""
    out = []
    n = len(points)
    for i in range(n):
        a, b, c = (Vector((*points[(i + k) % n], 0)) for k in (-1, 0, 1))
        u, w = (a - b), (c - b)
        k = min(r, u.length * 0.45, w.length * 0.45)
        p, q = b + u.normalized() * k, b + w.normalized() * k
        out += [tuple((p.lerp(b, t).lerp(b.lerp(q, t), t))[:2]) for t in (j / steps for j in range(steps + 1))]
    return out


def run(name, section, long, place_, mat, ends=None, step=0.03, sway=0.00035):
    """A length of wood with this section [(a, b), …]. `place_` turns (along, a, b) into a place in the room; `ends` gives
    where each point of the section begins and stops along it, for a mitre."""
    n = len(section)
    k = max(1, round(long / step))
    ends = ends or [(0.0, long)] * n
    v = []
    for i in range(k + 1):
        for (a, b), (e0, e1) in zip(section, ends):
            p = Vector(place_(e0 + (e1 - e0) * i / k, a, b))
            v.append(p + mathutils.noise.noise_vector(p / 0.055) * sway + mathutils.noise.noise_vector(p / 0.4) * sway * 1.6)
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(k) for j in range(n)]
    f += [tuple(reversed(range(n))), tuple(k * n + j for j in range(n))]
    return outward(add(name, v, f, mat, True))


def outward(o):
    import bmesh

    b = bmesh.new()
    b.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    b.to_mesh(o.data)
    b.free()
    o.data.set_sharp_from_angle(angle=math.radians(42))
    return o


# ---- the windows ------------------------------------------------------------------------------------------------
def sash(wide):
    """The section of a sash, from the glass outward: a putty bevel outside, a round moulding toward the room."""
    ovolo = [(0.0025 + 0.009 * (1 - math.cos(a)), 0.003 + 0.009 * math.sin(a)) for a in (Q * k / 5 for k in range(6))]
    return [(0, -0.007), (0, 0.001), (0.0025, 0.001)] + ovolo + [(0.0125, 0.012), (0.0125, 0.0165), (0.0150, 0.0175), (wide - 0.0022, 0.0175), (wide, 0.0155), (wide, -0.0175), (0.011, -0.0175)]


def architrave(wide):
    """The moulding round the opening, from its inner edge outward: a bead, a flat, and a raised back."""
    bead = [(0.0045 - 0.0045 * math.cos(a), 0.008 + 0.0045 * math.sin(a)) for a in (2 * Q * k / 6 for k in range(7))]
    back = [(wide - 0.018 + 0.010 * math.sin(a), 0.0195 - 0.007 * math.cos(a)) for a in (Q * k / 5 for k in range(6))]
    return [(0, 0)] + bead + [(0.0105, 0.0085), (0.013, 0.0105), (wide - 0.021, 0.0122)] + back + [(wide - 0.0025, 0.0205), (wide, 0.018), (wide, 0)]


def stop(wide):
    return [(0, 0), (0.002, 0.007), (0.007, 0.0105), (wide, 0.0105), (wide, 0)]


def framed(name, ya, yb, za, zb, section, wide, at_x, paint, bottom=True):
    """A frame of one moulding with mitred corners. It lies outside the opening ya..yb, za..zb by what `wide` says for
    (left, right, bottom, top); `at_x` turns the section's height into a place across the wall."""
    l, r, b, t = (section(k) for k in wide)
    for sec, y, way in ((l, ya, -1), (r, yb, 1)):
        ends = [(za - lo[0] if bottom else za, zb + hi[0]) for lo, hi in zip(b, t)]
        run(name, sec, zb - za, lambda s, a, h: (at_x(h), y + way * a, s), paint["z"], ends)
    for sec, z, way in ((b, za, -1), (t, zb, 1)) if bottom else ((t, zb, 1),):
        ends = [(ya - lo[0], yb + hi[0]) for lo, hi in zip(l, r)]
        run(name, sec, yb - ya, lambda s, a, h: (at_x(h), s, z + way * a), paint["y"], ends)


def window(side, paint):
    """A tall window of two casements in a side wall, and nothing outside it: the browser paints that person's sky there."""
    x = side * W
    y0, y1, z0, z1 = WIN
    ym, zm = (y0 + y1) / 2, z0 + (z1 - z0) * 0.62  # the bars, where the browser has them keep the sun out
    t = 0.035
    into = lambda deep: x - side * deep  # toward the room from the face of the wall
    a, b = sorted((into(0.0004), into(-0.13)))
    box("jamb", a, b, y0 - t, y0 + 0.002, z0, z1, paint["z"], 0.0015)
    box("jamb", a, b, y1 - 0.002, y1 + t, z0, z1, paint["z"], 0.0015)
    box("head", a, b, y0 - t, y1 + t, z1 - 0.002, z1 + t, paint["y"], 0.0015)
    box("under", a, b, y0 - t, y1 + t, z0 - t, z0 - 0.003, paint["y"], 0.0015)
    c = 0.062
    framed("casing", y0 - 0.004, y1 + 0.004, z0, z1 + 0.004, architrave, (c, c, c, c * 1.15), lambda h: into(h - 0.001), paint, bottom=False)
    # the sill, as wide as an elbow, its nose rounded and knocked
    nose = [(0.071 + 0.007 * math.sin(q), -0.0165 + 0.0145 * math.cos(q)) for q in (2 * Q * k / 8 for k in range(9))]
    end = c * 1.35
    run("sill", [(-0.13, 0.0), (0.0, -0.0003), (0.050, -0.0010)] + nose + [(0.060, -0.034), (-0.13, -0.034)], y1 - y0 + 2 * end, lambda s, d, h: (into(d), y0 - end + s, z0 + h), paint["sill"], step=0.02)
    run("apron", soft([(0, 0), (0.013, 0), (0.013, -0.052), (0.007, -0.060), (0.007, -0.070), (0, -0.070)], 0.002), y1 - y0 + 2 * c, lambda s, d, h: (into(d), y0 - c + s, z0 - 0.0335 + h), paint["y"])
    # two casements that open into the room, meeting in the middle, each with one bar
    deep = lambda h: into(-0.100 + h)
    for ya, yb, wide in ((y0 + 0.002, ym - 0.0008, (0.040, 0.0205, 0.056, 0.040)), (ym + 0.0008, y1 - 0.002, (0.0205, 0.040, 0.056, 0.040))):
        ga, gb, gz0, gz1 = ya + wide[0], yb - wide[1], z0 + 0.003 + wide[2], z1 - 0.002 - wide[3]
        framed("sash", ga, gb, gz0, gz1, sash, wide, deep, paint)
        half = [(0.0145 - d, h) for d, h in sash(0.02)[1:12]]
        run("bar", half + [(-d, h) for d, h in reversed(half)] + [(-0.0145, -0.007), (-0.006, -0.0175), (0.006, -0.0175), (0.0145, -0.007)], gb - ga + 0.004, lambda s, d, h: (deep(h), ga - 0.002 + s, zm + d), paint["y"])
    box("lap", *sorted((deep(-0.016), deep(-0.010))), ym - 0.012, ym + 0.012, z0, z1, paint["z"])
    framed("stop", y0 + 0.013, y1 - 0.013, z0 + 0.010, z1 - 0.013, stop, (0.013, 0.013, 0.010, 0.013), lambda h: deep(0.0185 + h), paint)
    fittings(side, deep, into, ym, paint)
    sky = bpy.data.materials.new("sky")
    sky.use_nodes = True
    sky.node_tree.nodes.clear()
    o = sky.node_tree.nodes.new("ShaderNodeOutputMaterial")
    e = sky.node_tree.nodes.new("ShaderNodeEmission")
    e.inputs[1].default_value = 0
    sky.node_tree.links.new(e.outputs[0], o.inputs[0])
    mask(sky.node_tree, (1, 0, 0) if side < 0 else (0, 1, 0), "sky")
    xs = x + side * 0.3
    s = add("outside", [(xs, -6, -2), (xs, 2, -2), (xs, 2, 5), (xs, -6, 5)], quad, sky)
    s.visible_diffuse = s.visible_glossy = s.visible_shadow = False


def dull_brass():
    """Brass nobody polishes: brown in its corners and wherever no hand comes, brighter down the arm that is turned.
    The browser multiplies what a thing is made of by the light on it, and bare metal has no colour of that kind: so this
    is only half a metal, and darker than it would be."""
    m = Mat("window brass")
    p = m.at()
    cloud, spots = m.noise(p, 55, 5, 0.65), m.noise(p, 210, 4, 0.6)
    held = m.step(p.part(2), 1.425, 1.385)
    old = m.step(cloud * 0.6 + spots * 0.4 + m.corner(0.005) * 0.55 - held * 0.10, 0.36, 0.74)
    colour = m.mix(old, (0.47, 0.315, 0.135), (0.115, 0.066, 0.030))
    return m.out(base=colour, metal=0.55 - 0.25 * old, rough=0.24 + 0.26 * old + 0.10 * spots, height=[(cloud, 0.00010), (spots, 0.00003)])


def fittings(side, deep, into, ym, paint):
    """A brass catch where the casements meet, hinges that were painted over, and a run in the paint."""
    y0, y1, z0, z1 = WIN
    old = dull_brass()
    face, z = 0.0172, 1.43
    y = ym + 0.0115
    plate = [(y + a, z + b) for a, b in rounded(0.017, 0.074, 0.0084)]
    n = len(plate)
    v = [(deep(face + h), a, b) for h in (0.0, 0.0024) for a, b in plate]
    o = outward(add("catch", v, [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)], old, True))
    k = o.modifiers.new("edge", "BEVEL")
    k.width, k.segments, k.limit_method = 0.0008, 3, "ANGLE"
    tube("catch-post", [(deep(face), y, z + 0.012), (deep(face + 0.013), y, z + 0.012), (deep(face + 0.0145), y, z + 0.012)], [0.0056, 0.0050, 0.0036], old)
    arm = curve([(0.011, 0.012, 0.0), (0.0135, 0.002, 0.0), (0.017, -0.022, 0.001), (0.018, -0.046, 0.002), (0.0165, -0.066, 0.002), (0.0150, -0.076, 0.002)], fine=6)
    thick = [float(np.interp(i, (0, 6, 12, 18, 25, 30), (0.0044, 0.0040, 0.0034, 0.0036, 0.0054, 0.0049))) for i in range(len(arm))]
    tip, way = arm[-1], (arm[-1] - arm[-2]).normalized()
    arm += [tip + way * 0.0049 * math.sin(Q * k / 5) for k in range(1, 6)]
    thick += [max(0.0004, 0.0049 * math.cos(Q * k / 5)) for k in range(1, 6)]
    tube("catch-arm", [(deep(face + a), y + c, z + b) for a, b, c in arm], thick, old, sides=18)
    for a, b in ((0.029, 0), (-0.030, 0)):
        o = tube("catch-screw", [(deep(face + 0.001), y, z + a), (deep(face + 0.0034), y, z + a)], 0.0027, old, sides=14)
    for y in (y0 + 0.011, y1 - 0.011):
        for z in (z0 + 0.20, z1 - 0.20):
            for a, b in ((-0.036, -0.0125), (-0.0118, 0.0118), (0.0125, 0.036)):
                tube("hinge", [(deep(0.0300), y, z + a), (deep(0.0300), y, z + b)], 0.0052, paint["z"], sides=16)
    # where the brush was too full: it ran, and dried
    y, z = (y1 + 0.030, 1.62) if side > 0 else (y1 + 0.036, 1.18)
    way = [(into(0.0101), y + 0.0006 * math.sin(i * 0.9), z - 0.0045 * i) for i in range(9)]
    tube("run", way, [0.0008, 0.0018, 0.0022, 0.0023, 0.0023, 0.0025, 0.0031, 0.0036, 0.0020], paint["z"], sides=12)
