# What the potters made for the table: two cups of chai, a teapot, a bowl of fruit.
from forms import _uv
from kinds.stuff import *  # noqa: F403 (and forms, craft, Mat)
from nodes import S


# ---- the potter's hands -----------------------------------------------------------------------------------
def bent(o, rule):
    """Move every point of a shape by a rule of its own: rule(Vector) -> Vector."""
    for v in o.data.vertices:
        v.co = rule(v.co)
    o.data.update()
    return o


def radius_at(profile, z):
    """How far from the middle the outside of a thrown thing is at a height. `profile` goes from the foot up."""
    line = [p for p in profile if p[1] >= 0]
    for a, b in zip(line, line[1:]):
        if a[1] <= z <= b[1] and b[1] > a[1]:
            return a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1])
    return line[-1][0] if z > line[-1][1] else line[0][0]


def by_hand(h, r, seed=0, oval=0.0006, lean=0.0007, rim=0.0005):
    """What lifting a wet pot off the wheel does to it, more toward the rim: a rule for bent()."""

    def rule(p):
        a, k = math.atan2(p.y, p.x), max(0.0, min(1.2, p.z / h))
        way = Vector((math.cos(a), math.sin(a), 0))
        near = min(1.0, math.hypot(p.x, p.y) / r)
        lump = mathutils.noise.noise(way * 1.2 + Vector((0, 0, p.z / (0.45 * h) + seed * 7.3)))
        push = (oval * math.cos(2 * a + seed) + 0.0007 * lump) * min(1, 3 * k) * near
        up = rim * (mathutils.noise.noise(way * 1.6 + Vector((0, 0, seed * 3.1 + 40))) + 0.8 * math.cos(a - seed)) * k**4 * near
        return p + way * push + Vector((lean * k, 0.5 * lean * k, up))

    return rule


def eased(p, times=14):
    """A line with its small kinks taken out: wet clay has none. Its ends stay where they are."""
    for _ in range(times):
        p = [p[0]] + [(a + 2 * b + c) / 4 for a, b, c in zip(p, p[1:], p[2:])] + [p[-1]]
    return p


def evenly(path, step):
    """The same line, with its points about `step` metres apart all the way."""
    run = [0.0]
    for a, b in zip(path, path[1:]):
        run.append(run[-1] + (b - a).length)
    n = max(2, round(run[-1] / step))
    at = np.interp(np.linspace(0, run[-1], n + 1), run, np.arange(len(path)))
    return [path[int(k)].lerp(path[min(int(k) + 1, len(path) - 1)], k % 1) for k in at]


def strap(name, path, wide, thick, mat, sides=30, ridge=0.0):
    """A pulled handle: a flattened strip of clay along a path in the plane y = 0, with a ridge down its outer side that
    wanders a little. `wide` and `thick` are smooth lines through a few numbers, spread evenly along the path."""
    p = eased(curve(path, fine=8))
    n = len(p)

    def along(row, i):
        q = curve([(k, x) for k, x in enumerate(row)], fine=16)
        return float(np.interp(i / (n - 1) * (len(q) - 1), range(len(q)), [t.y for t in q]))

    v, uv, run = [], [], 0.0
    for i, c in enumerate(p):
        way = (p[min(i + 1, n - 1)] - p[max(i - 1, 0)]).normalized()
        out = Vector((way.z, 0, -way.x)) * -1  # away from the pot
        w, t = along(wide, i) / 2, along(thick, i) / 2
        run += (c - p[i - 1]).length if i else 0
        off = 0.10 * math.sin(i * 0.11 + 0.6)
        k = min(1.0, 4 * i / n, 5 * (1 - i / n))
        for j in range(sides + 1):
            a = 2 * math.pi * j / sides
            x, y = math.cos(a), math.sin(a)
            x = math.copysign(abs(x) ** 0.82, x)
            y = math.copysign(abs(y) ** 0.80, y)
            if y > 0:  # two fingers ran down it while it was wet, and left a ridge between them
                y += k * ridge * (math.exp(-(((x - off) / 0.20) ** 2)) - 0.55 * math.exp(-(((abs(x - off) - 0.48) / 0.22) ** 2)))
            v.append(c + Vector((0, 1, 0)) * (w * x) + out * (t * y))
            uv.append((j / sides, run))
    k = sides + 1
    f = [(i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j) for i in range(n - 1) for j in range(sides)]
    f += [tuple(reversed(range(sides))), tuple((n - 1) * k + j for j in range(sides))]
    o = _uv(add(name, v, f, mat, True), uv)
    s = o.modifiers.new("seam", "WELD")
    s.merge_threshold = 1e-6
    return settled(o)


def joined_on(o, profile, spread=0.0022, reach=0.0030, wall=0.0014):
    """Thumb a handle or a spout onto a pot: where it comes near, its clay is smeared outward over the pot; what would go
    through the wall stays in it."""
    no = [x.vector.copy() for x in o.data.vertex_normals]
    for v, n in zip(o.data.vertices, no):
        r = math.hypot(v.co.x, v.co.y)
        gap = r - radius_at(profile, v.co.z)
        n = Vector((n.x, n.y, n.z)) if n.length else Vector((0, 0, 0))
        smear = 0.6 + 0.8 * mathutils.noise.noise(v.co * 170)
        v.co += n * (spread * smear * math.exp(-max(gap, 0) / reach))
        r, least = math.hypot(v.co.x, v.co.y), radius_at(profile, v.co.z) - wall
        if r < least:
            v.co.x *= least / r
            v.co.y *= least / r
    o.data.update()
    return o


def marked(o, name, value=1.0):
    """Give every point of a shape a number that a material can ask for (Glaze.told)."""
    a = o.data.attributes.new(name, "FLOAT", "POINT")
    a.data.foreach_set("value", [value] * len(o.data.vertices))
    return o


# ---- what they are glazed with ----------------------------------------------------------------------------
class Glaze(Mat):
    """The same glazes, clay and iron as stoneware() in stuff.py, for things that are seen from close by: with the rings of
    the wheel, the marks of the hand that dipped it, and the stains of what was in it."""

    def __init__(self, name):
        super().__init__(name)
        self.p = self.at()
        self.z = self.p.part(2)
        self.r = self.sum("LENGTH", self.p * (1, 1, 0))
        self.round = self.sum("ARCTAN2", self.p.part(1), self.p.part(0))  # -pi .. pi, 0 where the handle is

    def told(self, name):
        return S(self, self.new("ShaderNodeAttribute", attribute_name=name).outputs["Fac"])

    def soft(self, radius):
        """The way the surface looks, with every edge and joint rounded over."""
        n = self.new("ShaderNodeBevel", samples=8)
        n.inputs["Radius"].default_value = radius
        return S(self, n.outputs[0])

    def beside(self, a, wobble=0.0):
        """Metres round the pot from the angle `a` (degrees)."""
        d = self.round - math.radians(a) + (wobble if isinstance(wobble, S) else 0.0)
        return self.sum("WRAP", d, math.pi, -math.pi) * self.r

    def drip(self, a, top, end, wide, seed=0.0):
        """A dried run from height `top` to `end`: (its film, its darker edge)."""
        way = self.noise(self.at(scale=(0, 0, 1), move=(0, 0, seed)), 55, 2) - 0.5
        x = self.sum("ABSOLUTE", self.beside(a, way * 0.16))
        low = self.step(self.z, end + 0.006, end)  # it ends in a drop
        half = wide * (0.45 + 0.45 * self.noise(self.at(scale=(0, 0, 1), move=(0, 0, seed + 3)), 130, 1) + 0.55 * low)
        tip = self.sum("MAXIMUM", end + half - self.z, 0.0)
        d = self.sum("SQRT", x * x + tip * tip) / half
        film = self.step(d, 1.05, 0.88) * self.step(self.z, top, top - 0.0015)
        return film, film * self.step(d, 0.50, 0.92)

    def specks(self, much=1.0):
        """Iron in the clay, burnt through in sizes from a grain of pepper down to dust."""
        out = None
        for scale, size, share, dark, move in ((210, 0.15, 0.60, 1.0, (3.1, 1.7, 0.4)), (430, 0.20, 0.55, 0.85, (0, 0, 0)), (1050, 0.26, 0.50, 0.6, (1.3, 4.1, 2.4))):
            at = self.at(move=move)
            at = at + (self.noise(at, scale * 1.7, 2, colour=True) - 0.5) * (0.55 / scale)  # none of them is round
            s = self.step(self.cells(at, scale), size, size * 0.35) * self.step(self.noise(at, scale * 0.42, 1), share, share + 0.07) * dark
            out = self.sum("MAXIMUM", out, s) if out else s
        return out * much


def glazed(name, glaze=OAT, foot=0.006, top=None, who=None, inside=None, rings=0.0, pitch=0.0058, shine=0.13, speck=1.0, runs=(), stains=None, joint=0.0, over=None, edge=0.0014):
    """`foot`: below it the clay is bare. `top`: where the lip is, and the glaze breaks brown. `rings`: how deep the wheel
    left them, in metres. `runs` (angle, wide, how far down): where the glaze ran, or, going up, where fingers held
    it for dipping. `stains(m)` -> (how much, dark) for what was in it. `joint`: how round its joints are.
    `over` (glaze, height, tongues): what it was dipped in next, upside down, down to that height, and where that ran:
    (angle, half its width, how far)."""
    m = Glaze(name)
    p, z = m.p, m.z
    if who:
        glaze = worn(who)
    is_strap = m.told("strap")
    big, mid, small = m.noise(p, 19, 3, 0.55), m.noise(p, 75, 4, 0.6), m.noise(p, 230, 3, 0.6)
    sag = m.noise(m.at(scale=(1, 1, 0.22)), 80, 4, 0.6)  # it ran down a little while it was melted

    # the wheel: one groove going up round the pot, deeper here than there
    turns = z / pitch - m.round / (2 * math.pi) + (m.noise(m.at(scale=(0.25, 0.25, 1)), 34, 2) - 0.5) * 2.6
    wave = 0.5 + 0.5 * m.sum("SINE", turns * (2 * math.pi))
    wave = wave**1.4 * m.step(m.noise(m.at(scale=(0.4, 0.4, 1), move=(2, 5, 1)), 42, 2), 0.30, 0.68, 0.25, 1.0) * (1.0 - is_strap)
    trim = 0.5 + 0.5 * m.sum("SINE", (z * 0.7 + m.r) / 0.0009 * math.pi + small * 2.0)  # and the tool that cut the foot

    # where the glaze stops
    line = z + (m.noise(p, 30, 3) - 0.5) * 0.0042
    for a, wide, down in runs:
        x = m.beside(a) / wide
        line = line + m.step(m.sum("ABSOLUTE", x), 1.0, 0.12) * down
    covered = m.step(line, foot - 0.0002, foot + 0.0003)
    roll = covered * m.step(line, foot + 0.0042, foot + 0.0004)

    # how thick it lies: thin over what stands out, thick in what lies back and low down
    lip = m.step(z + (mid - 0.5) * 0.0035, top - 0.0042, top - 0.0006) if top else 0.0
    thin = m.sum("MINIMUM", m.sum("MAXIMUM", m.edge(edge) * m.step(m.corner(0.005), 0.45, 0.15) * (0.35 + 0.9 * mid), lip * (0.65 + 0.7 * small)), 1.0)
    pool = m.sum("MINIMUM", 0.12 * (1.0 - wave) * (1.0 if rings else 0.0) + 0.9 * roll + 0.30 * m.corner(0.007) + 0.35 * m.step(sag, 0.45, 0.75), 1.0)

    way = m.new("ShaderNodeVectorMath", operation="NORMALIZE")
    m.put(way.inputs[0], p * (1, 1, 0))
    m.inward = m.step(m.sum("DOT_PRODUCT", S(m, way.outputs[0]), m.facing()) + (mid - 0.5) * 0.5, 0.10, -0.10) * (1.0 - is_strap)
    outer = 1.0 - m.inward if inside else 1.0
    colour = m.mix(m.inward, glaze, inside) if inside else glaze
    halo = 0.0
    if over:
        second, down_to, tongues = over
        from_edge = z - down_to + (m.noise(m.at(scale=(1, 1, 0.12)), 24, 3) - 0.5) * 0.014
        for a, wide, down in tongues:
            x, y = m.beside(a, (m.noise(p, 60, 2) - 0.5) * 0.03), m.sum("MINIMUM", z - (down_to - down + wide), 0.0)
            from_edge = m.sum("SMOOTH_MAX", from_edge, wide - m.sum("SQRT", x * x + y * y), 0.0045)
        two = m.step(from_edge + (small - 0.5) * 0.0010, -0.0004, 0.0006)
        halo = m.step(from_edge, -0.0022, 0.0002) * (1.0 - two) * 0.8 + two * m.step(from_edge, 0.0032, 0.0002) * 0.8
        colour = m.mix(two, colour, m.mix(m.step(sag, 0.40, 0.72) * 0.5, second, tuple(c * 1.6 + 0.015 for c in second)))
    colour = m.mix(halo * 0.65, colour, m.mix(small, (0.20, 0.095, 0.042), (0.36, 0.20, 0.10)))  # where two glazes meet they turn rust
    colour = m.mix(1.0, colour, m.mix(big * 0.6 + sag * 0.4, (0.74, 0.73, 0.72), (1.22, 1.20, 1.17)), "MULTIPLY")
    colour = m.mix(1.0, colour, m.mix(m.step(m.noise(p, 330, 4, 0.7), 0.36, 0.66), (0.94, 0.935, 0.93), (1.045, 1.04, 1.035)), "MULTIPLY")
    colour = m.mix(pool * 0.75, colour, m.mix(1.0, colour, (0.56, 0.52, 0.50) if who else (0.70, 0.62, 0.52), "MULTIPLY"))
    colour = m.mix(wave * (0.16 if rings else 0.0), colour, m.mix(1.0, colour, (1.25, 1.16, 1.04), "MULTIPLY"))
    iron = m.mix(small, (0.15, 0.068, 0.030), (0.31, 0.165, 0.080))
    colour = m.mix(thin * 0.82, colour, iron)
    dots = m.specks(speck)
    colour = m.mix(dots * 0.93, colour, (0.050, 0.028, 0.017))
    if who:
        m.only(covered * outer * (1.0 - dots * 0.93) * (1.0 - thin * 0.82), WEARS)
    rough = shine + 0.17 * m.step(m.noise(m.at(scale=(1, 1, 0.4)), 30, 5, 0.65), 0.45, 0.78) + 0.16 * thin + 0.22 * dots + 0.05 * mid
    if stains:
        much, stain = stains(m)
        colour = m.mix(much, colour, m.mix(1.0, colour, stain, "MULTIPLY"))
        rough = rough + 0.12 * much
    body = m.mix(m.noise(p, 320, 4, 0.7), tuple(c * 0.74 for c in CLAY), tuple(c * 1.18 for c in CLAY))
    body = m.mix(m.step(m.noise(p, 60, 3), 0.5, 0.75) * 0.35, body, (0.30, 0.155, 0.080))  # toasted by the fire
    return m.out(
        base=m.mix(covered, body, colour),
        rough=m.mix(covered, 0.88, rough),
        spec=m.mix(covered, 0.22, 0.52),
        normal=m.soft(joint) if joint else None,
        height=[
            (big, 0.0009),
            (wave, rings),
            (trim * (1.0 - covered) * m.step(z, foot + 0.0012, foot - 0.0004), 0.00010),
            (m.noise(p, 1000, 3, 0.7) * (1.0 - covered), 0.00018),
            (covered, 0.00030),
            (roll * covered, 0.00035),
            (small, 0.00005),
            (two if over else 0.0, 0.00030),
            (1.0 - dots * covered, 0.000015),
        ],
    )


# ---- the two cups -----------------------------------------------------------------------------------------
def chai_(level, r):
    """Milky tea, boiled with its spices: bubbles left along the edge from pouring, and a skin beginning on it."""
    m = Glaze("chai")
    p = m.p
    edge = r - m.r  # metres from the wall
    swirl = m.noise(m.at(scale=(1, 1, 0)), 30, 5, 0.6, 1.8)
    drift = m.noise(p, 45, 3, 0.6)
    near = m.step(edge, 0.0062, 0.0008) * m.step(drift, 0.42, 0.62)  # where bubbles gather
    dome, ring = 0.0, 0.0
    for scale, share, move in ((380, 0.55, (0, 0, 0)), (800, 0.46, (2.2, 0.4, 0)), (1400, 0.40, (0.7, 3.1, 0))):
        at = m.at(scale=(1, 1, 0), move=move)
        d = m.cells(at, scale, random=0.8)
        there = m.step(m.grey(m.cells(at, scale, random=0.8, colour=True)) + near * 0.55 - 0.34, share, share + 0.02) * m.step(near, 0.02, 0.10)
        b = m.step(d, 0.40, 0.36) * there
        ring = m.sum("MAXIMUM", ring, b * m.step(d, 0.18, 0.36))
        dome = m.sum("MAXIMUM", dome, m.sum("SQRT", m.sum("MAXIMUM", 1.0 - (d / 0.40) ** 2.0, 0.0)) * there)
    skin = m.step(swirl, 0.50, 0.72)
    base = m.mix(m.step(swirl, 0.30, 0.55), (0.330, 0.145, 0.050), (0.400, 0.190, 0.072))
    base = m.mix(skin * 0.45, base, (0.520, 0.285, 0.130))
    base = m.mix(m.step(edge, 0.0016, 0.0002) * 0.55, base, (0.190, 0.070, 0.022))  # what dried along the wall
    base = m.mix(ring * 0.55, base, (0.640, 0.420, 0.230))
    return m.out(base=base, rough=0.07 + 0.16 * skin, spec=0.5, ior=1.34, height=[(m.noise(p, 17, 1), 0.00005), (dome, 0.00045), (skin, 0.00003)])


def unrolled(o, profile, foot, tall):
    """Lay a drawing out of painted.py on a thrown thing: once round it, and from the point `foot` of its profile up its side,
    over the lip and on, `tall` millimetres in all."""
    run = [0.0]
    for a, b in zip(profile, profile[1:]):
        run.append(run[-1] + math.hypot(b[0] - a[0], b[1] - a[1]) * 1000)
    uv = np.empty(len(o.data.loops) * 2, np.float32)
    layer = o.data.uv_layers[0].data
    layer.foreach_get("uv", uv)
    uv[1::2] = np.clip((uv[1::2] * run[-1] - run[foot]) / tall, 0.002, 0.998)  # (what is not drawn is as the edge of the drawing)
    layer.foreach_set("uv", uv)


def far(profile, foot, lip):
    """How far it is from the foot up the side to the lip, in millimetres: what a drawing for it has to know."""
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(profile[foot:lip], profile[foot + 1 : lip + 1])) * 1000


def drawing(m, name, c):
    """The drawing as something a material can ask: its colours; how much of them is its own; how high, how glazed; the tone."""

    def asked(what, a):
        im = bpy.data.images.new(f"{name} {what}", c.w, c.h, float_buffer=True, is_data=True)
        im.pixels.foreach_set(np.concatenate([a, np.ones_like(a[..., :1])], -1).astype(np.float32).ravel())
        im.update()
        n = m.new("ShaderNodeTexImage", image=im, extension="REPEAT", interpolation="Cubic")
        m.put(n.inputs[0], m.at("UV"))
        return S(m, n.outputs[0])

    says = asked("says", np.stack([c.own, np.clip(c.high, 0, 1), c.glaze], -1))
    return asked("paint", c.rgb), says.part(0), says.part(1), says.part(2), asked("tone", np.stack([c.tone * 0.5] * 3, -1)).part(0) * 2.0


def quartz(name, c, who):
    """Jaipur blue pottery: painted white quartz under a glaze like thick clear glass, faintly green where it is deep, with a few hair cracks."""
    m = Glaze(name)
    p, z = m.p, m.z
    paint, own, _, _, tone = drawing(m, name, c)
    big, small = m.noise(p, 26, 3, 0.55), m.noise(p, 240, 3, 0.6)
    crack = m.cells(p + (m.noise(p, 60, 2, colour=True) - 0.5) * 0.012, 95, feature="DISTANCE_TO_EDGE")
    crack = m.step(crack, 0.022, 0.006) * m.step(m.noise(p, 30, 2), 0.50, 0.66)
    colour = paint + m.mix(1.0, worn(who), m.mix(big, (0.90, 0.90, 0.90), (1.08, 1.08, 1.08)), "MULTIPLY") * tone * (1.0 - own)
    deep = m.corner(0.006)
    colour = m.mix(1.0, colour, m.mix(deep, (1.0, 1.0, 1.0), (0.70, 0.80, 0.78)), "MULTIPLY")
    colour = m.mix(crack * 0.22, colour, (0.30, 0.22, 0.14))
    bare = m.step(z + (small - 0.5) * 0.0010, 0.0022, 0.0014)  # it stood on this in the kiln
    colour = m.mix(bare, colour, m.mix(small, (0.62, 0.56, 0.46), (0.76, 0.71, 0.61)))
    m.only((1.0 - own) * (1.0 - bare), WEARS)
    smear = m.step(m.noise(m.at(scale=(1, 1, 0.4)), 30, 5, 0.65), 0.45, 0.78)
    return m.out(base=colour, rough=m.mix(bare, 0.085 + 0.09 * smear, 0.85), spec=0.55, normal=m.soft(0.0012), height=[(big, 0.0008), (small, 0.00003), (1.0 - bare, 0.00025), (1.0 - crack, 0.000008)])


def handle_paint(name, length):
    """The same body, for a handle: a leaf at a time down the middle of it, between two lines. It wants strap()'s UV map."""
    m = Glaze(name)
    p, uv = m.p, m.at("UV")
    way = (m.noise(p, 150, 2) - 0.5) * 0.06
    # (the outer side is the first half of the way round: 0.25 is its middle)
    x = m.sum("ABSOLUTE", uv.part(0) + way * 0.5 - 0.25) / 0.25
    run = uv.part(1) / 0.0090 + way * 2.0
    t = m.sum("MINIMUM", m.sum("FRACT", run) / 0.86, 1.0)
    leaf = m.step(x - 0.46 * m.sum("SINE", m.sum("POWER", t, 0.62) * math.pi), 0.0, -0.06)  # round where the brush was set down, and pointed where it left
    vein = m.step(x, 0.085, 0.035) * m.step(t, 0.74, 0.60) * m.step(t, 0.10, 0.20)
    lines = m.step(m.sum("ABSOLUTE", x - 0.80), 0.075, 0.035)
    ends = m.step(uv.part(1), 0.005, 0.0065) * m.step(uv.part(1), length - 0.005, length - 0.0065)
    white, blue = tuple(brushes().QUARTZ), tuple(brushes().COBALT)
    colour = m.mix(m.sum("MAXIMUM", leaf * (1.0 - vein), lines) * ends * (0.86 + 0.14 * m.step(m.noise(p, 300, 2), 0.3, 0.6)), white, blue)
    colour = m.mix(1.0, colour, m.mix(m.corner(0.006), (1.0, 1.0, 1.0), (0.70, 0.80, 0.78)), "MULTIPLY")
    return m.out(base=colour, rough=0.095, spec=0.55, normal=m.soft(0.0012), height=[(m.noise(p, 40, 3), 0.0006)])


def brushes():
    from kinds import painted

    return painted


def cup_shape(outside, wall):
    """The whole profile of a cup from its outside (foot upward): then over the lip and down again inside, `wall` thick, thicker low
    down. Gives it, and where in it the foot and the lip are. (The foot is hollowed out below.)"""
    r0 = outside[0][0]
    under = [(0.0, 0.0034), (r0 - 0.0085, 0.0034), (r0 - 0.0068, 0.0016), (r0 - 0.0056, 0.0003), (r0 - 0.0044, 0.0)]
    top = outside[-1]
    over = [(top[0] - 0.0003, top[1] + 0.0009), (top[0] - wall * 0.40, top[1] + 0.0013), (top[0] - wall * 0.80, top[1] + 0.0009), (top[0] - wall * 1.02, top[1])]
    inner = [(r - wall * (1 + 0.5 * max(0.0, (0.030 - z) / 0.030)), z) for r, z in reversed(outside[:-1]) if z > 0.013]
    whole = under + outside + over + inner + [(inner[-1][0] * 0.6, 0.0085), (0.0, 0.0080)]
    return whole, len(under), len(under) + len(outside) + 1


def filled(name, level, r):
    """What is in it, up to `level`, drawn up a little along the wall at `r`."""
    ripple = [(q, level + 0.0009 * math.exp((q - r) / 0.0009)) for q in (0.0, 0.012, 0.022, 0.027, r - 0.0040, r - 0.0024, r - 0.0016, r - 0.0010, r - 0.0005, r - 0.0001, r + 0.0006)]
    return turned(name, ripple, chai_(level, r), 96, fine=1)


def jaipur_cup(turn=0, who="a", seed=1):
    """The first cup: Jaipur blue pottery, with a small foot, a lip that turns out, and a painted handle."""
    level, wall = 0.0785, 0.0032
    outside = [(0.0268, 0.0), (0.0276, 0.0008), (0.0277, 0.0030)] + [tuple(q) for q in curve([(0.0274, 0.0045), (0.0262, 0.0078), (0.0290, 0.0118), (0.0345, 0.0180), (0.0391, 0.0280), (0.0406, 0.0400), (0.0397, 0.0530), (0.0381, 0.0650), (0.0378, 0.0760), (0.0394, 0.0850), (0.0410, 0.0892)], fine=4)]
    profile, foot, lip = cup_shape(outside, wall)
    up = far(profile, foot, lip)
    c = brushes().lotus(lip=up, tall=up + 15)
    body = turned("cup", profile, quartz(f"jaipur {who}", c, who), 120, fine=1)
    unrolled(body, profile, foot, c.tall)
    path = [(0.0368, 0, 0.0720), (0.0430, 0, 0.0748), (0.0520, 0, 0.0765), (0.0612, 0, 0.0735), (0.0680, 0, 0.0650), (0.0697, 0, 0.0540), (0.0668, 0, 0.0430), (0.0604, 0, 0.0340), (0.0530, 0, 0.0285), (0.0455, 0, 0.0255), (0.0385, 0, 0.0245)]
    p = eased(curve(path, fine=8))
    ear = strap("ear", path, (0.0170, 0.0138, 0.0126, 0.0120, 0.0116, 0.0114, 0.0116, 0.0124, 0.0150), (0.0100, 0.0078, 0.0068, 0.0062, 0.0058, 0.0058, 0.0060, 0.0064, 0.0080), handle_paint("jaipur handle", sum((b - a).length for a, b in zip(p, p[1:]))))
    joined_on(uneven(ear, 0.0003, 0.026, seed), outside, 0.0018, 0.0026)
    chai = filled("chai", level, radius_at(outside, level) - wall)
    for o in (body, ear, chai):
        bent(o, by_hand(0.090, 0.0406, seed, 0.0005, 0.0005, 0.0004))
        o.rotation_euler = (0, 0, math.radians(-24))
    return [body, ear, chai]


def kulhad_clay(name, c, who):
    """Red earth thrown fast and fired once, chalk painted on it, and what was dipped in glaze: that takes the colour."""
    m = Glaze(name)
    p, z = m.p, m.z
    paint, own, high, glaze, tone = drawing(m, name, c)
    big, mid, small, fine = m.noise(p, 19, 3, 0.55), m.noise(p, 75, 4, 0.6), m.noise(p, 230, 3, 0.6), m.noise(p, 900, 3, 0.7)
    turns = z / 0.0074 - m.round / (2 * math.pi) + (m.noise(m.at(scale=(0.25, 0.25, 1)), 34, 2) - 0.5) * 2.2
    wave = (0.5 + 0.5 * m.sum("SINE", turns * (2 * math.pi))) ** 1.4
    pits = m.step(m.cells(p, 330), 0.18, 0.06) * m.step(m.noise(p, 70, 2), 0.5, 0.62)
    # the earth: paler and darker as the fire reached it, and smoked in one place
    clay = m.mix(1.0, paint, m.mix(mid, (0.84, 0.82, 0.80), (1.13, 1.14, 1.15)), "MULTIPLY")
    clay = m.mix(m.step(m.noise(m.at(move=(5, 2, 1)), 16, 3), 0.56, 0.78) * 0.28, clay, tuple(brushes().SMOKE))
    clay = m.mix(pits * 0.5, clay, tuple(x * 0.5 for x in brushes().SMOKE))
    thin = m.sum("MINIMUM", m.edge(0.0016) * (0.35 + 0.9 * mid), 1.0) * glaze * 0.75
    theirs = m.mix(1.0, worn(who), m.mix(big * 0.6 + wave * 0.4, (0.84, 0.84, 0.84), (1.12, 1.12, 1.12)), "MULTIPLY") * tone
    theirs = m.mix(m.corner(0.006) * 0.4, theirs, theirs * 0.55)
    dots = m.specks(0.7) * glaze * (1.0 - own)
    colour = m.mix(own, theirs, clay)
    colour = m.mix(thin, colour, (0.30, 0.125, 0.060))
    colour = m.mix(dots * 0.85, colour, (0.085, 0.040, 0.022))
    m.only((1.0 - own) * (1.0 - thin) * (1.0 - dots * 0.85), WEARS)
    shine = 0.11 + 0.15 * m.step(m.noise(m.at(scale=(1, 1, 0.4)), 30, 5, 0.65), 0.45, 0.78) + 0.2 * thin
    return m.out(
        base=colour,
        rough=m.mix(glaze, 0.90, m.mix(own, shine, 0.55)),
        spec=m.mix(glaze, 0.22, 0.52),
        height=[(big, 0.0010), (wave, 0.00022), (fine * (1.0 - glaze), 0.00016), ((1.0 - pits) * (1.0 - glaze), 0.0003), (high, 0.0010), (small, 0.00005)],
    )


def kulhad(turn=0, who="b", seed=3):
    """The second: a kulhad, the clay cup of every tea stall in India, with no handle, painted as the walls of a house in Rajasthan
    are, and dipped in glaze where one drinks."""
    level, wall = 0.0770, 0.0040
    outside = [(0.0262, 0.0), (0.0274, 0.0006), (0.0278, 0.0022)] + [tuple(q) for q in curve([(0.0284, 0.0048), (0.0318, 0.0140), (0.0356, 0.0270), (0.0383, 0.0410), (0.0393, 0.0530), (0.0387, 0.0630), (0.0375, 0.0705), (0.0372, 0.0745), (0.0380, 0.0800), (0.0398, 0.0855), (0.0410, 0.0886)], fine=4)]
    profile, foot, lip = cup_shape(outside, wall)
    up = far(profile, foot, lip)
    c = brushes().mandana(lip=up, tall=up + 15)
    body = turned("kulhad", profile, kulhad_clay(f"kulhad {who}", c, who), 120, fine=1)
    unrolled(body, profile, foot, c.tall)
    chai = filled("chai", level, radius_at(outside, level) - wall)
    for o in (body, chai):
        bent(o, by_hand(0.090, 0.0410, seed, 0.0008, 0.0007, 0.0007))  # (made in a minute, a hundred in an hour)
        o.rotation_euler = (0, 0, math.radians(-11))
    return [body, chai]


# ---- a teapot ---------------------------------------------------------------------------------------------
def spout(name, path, radii, mat, wall=0.0024, cut=(0.35, 0, 1), deep=0.6, sides=32):
    """A thrown spout on a path in the plane y = 0, thinner toward its tip and cut off there with a wire: `cut` is the way
    the cut looks. It is hollow for `deep` of its length."""
    p = eased(curve(path, fine=6), 6)
    n = len(p)
    q = curve([(k, r) for k, r in enumerate(radii)], fine=12)
    r_at = lambda i: q[round(i / (n - 1) * (len(q) - 1))].y
    cut = Vector(cut).normalized()
    hoops = [(i, r_at(i)) for i in range(n)]
    tip = r_at(n - 1)
    hoops += [(n - 1 + 0.0007, tip - 0.0004), (n - 1 + 0.0009, tip - wall * 0.5), (n - 1 + 0.0004, tip - wall + 0.0003)]  # the lip
    hoops += [(i, r_at(i) - wall) for i in range(n - 1, round(n * (1 - deep)), -1)]
    v = []
    for i, r in hoops:
        k = min(n - 1, int(i))
        way = (p[min(k + 1, n - 1)] - p[max(k - 1, 0)]).normalized()
        s = max(0.0, (k / (n - 1) - 0.72) / 0.28)
        plane = way.lerp(cut, s * s * (3 - 2 * s)).normalized()
        side = Vector((0, 1, 0))
        up = plane.cross(side).normalized()
        for j in range(sides):
            a = 2 * math.pi * j / sides
            d = side * math.cos(a) + up * math.sin(a)
            d *= r / math.sqrt(max(0.05, 1 - d.dot(way) ** 2))
            v.append(p[k] + d + plane * (i - k))
    m = len(hoops)
    f = [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j) for i in range(m - 1) for j in range(sides)]
    f += [tuple(reversed(range(sides))), tuple((m - 1) * sides + j for j in range(sides))]
    return add(name, v, f, mat, True)


def cane(name="cane", pitch=0.0034, tint=(0.44, 0.265, 0.115)):
    """Split cane wound round a handle: a UV map (round, metres along) says where each turn lies."""
    m = Mat(name)
    uv = m.at("UV")
    turn = m.sum("FRACT", uv.part(1) / pitch - uv.part(0))
    gap = m.step(m.sum("ABSOLUTE", turn - 0.5), 0.41, 0.49)
    p = m.at()
    fibre = m.step(m.noise(m.at("UV", scale=(2.0, 2400.0, 1.0)), 1.0, 3, 0.65), 0.32, 0.68)
    each = m.sum("FLOOR", uv.part(1) / pitch - uv.part(0))
    tone = m.noise(p, 60, 4, 0.6) * 0.5 + m.step(m.noise(m.at(of=each * (1, 1, 1)), 0.37, 1), 0.3, 0.7) * 0.5
    hands = m.step(m.noise(p, 24, 4), 0.40, 0.68)
    colour = m.mix(1.0, tint, m.mix(tone * 0.6 + fibre * 0.4, (0.56, 0.49, 0.40), (1.34, 1.35, 1.34)), "MULTIPLY")
    colour = m.mix(hands * 0.35, colour, tuple(c * 0.55 for c in tint))
    colour = m.mix(gap * 0.92, colour, (0.035, 0.018, 0.008))
    return m.out(base=colour, rough=0.36 + 0.20 * fibre + 0.3 * gap, spec=0.45, height=[(fibre, 0.00012), (1.0 - gap, 0.00025)])


def wound(name, path, core, strip, pitch, mat, sides=16):
    """Something wound round and round a rod along a path."""
    p = [Vector(q) for q in path]
    n = len(p)
    v, uv, run = [], [], 0.0
    for i in range(n):
        way = (p[min(i + 1, n - 1)] - p[max(i - 1, 0)]).normalized()
        side = Vector((0, 1, 0))
        up = way.cross(side)
        run += (p[i] - p[i - 1]).length if i else 0
        for j in range(sides + 1):
            t = (run / pitch - j / sides) % 1.0
            r = core + strip * math.sqrt(max(0.0, 1 - abs(2 * t - 1) ** 5))
            a = 2 * math.pi * j / sides
            v.append(p[i] + side * (r * math.cos(a)) + up * (r * math.sin(a)))
            uv.append((j / sides, run))
    k = sides + 1
    f = [(i * k + j, i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j) for i in range(n - 1) for j in range(sides)]
    f += [tuple(reversed(range(sides))), tuple((n - 1) * k + j for j in range(sides))]
    return _uv(add(name, v, f, mat, True), uv)


def teapot(turn=0, who=None, seed=4, tilt=1.4, lean=5.0):
    """A round teapot for two, dipped in oat and then its shoulders in slate, with a brass bail wound with cane."""
    h = 0.0975
    foot = [(0.0, 0.0040), (0.0385, 0.0040), (0.0400, 0.0018), (0.0410, 0.0003), (0.0422, 0.0), (0.0456, 0.0), (0.0466, 0.0006), (0.0470, 0.0018), (0.0473, 0.0050), (0.0482, 0.0066)]
    side = [tuple(q) for q in curve([(0.0482, 0.0066), (0.0560, 0.0118), (0.0675, 0.0235), (0.0755, 0.0395), (0.0768, 0.0530), (0.0725, 0.0690), (0.0625, 0.0820), (0.0520, 0.0900), (0.0456, 0.0940)], fine=4)]
    neck = [(0.0446, 0.0958), (0.0443, 0.0985), (0.0436, 0.0997), (0.0427, 0.1001), (0.0418, 0.0995), (0.0415, 0.0980), (0.0414, 0.0966), (0.0396, 0.0960), (0.0355, 0.0957), (0.0346, 0.0948), (0.0346, 0.0930)]
    within = [(0.0500, 0.0855), (0.0650, 0.0730), (0.0725, 0.0530), (0.0640, 0.0260), (0.0450, 0.0110), (0.0, 0.0095)]
    outside = foot[5:] + side

    tip = (0.1195, 0.0, 0.0955)

    def poured(m):
        """Tea that ran back under the spout, more than once."""
        d = m.sum("DISTANCE", m.p, tip)
        rag = m.noise(m.p, 150, 3)
        wet = m.step(d + (rag - 0.5) * 0.010, 0.0125, 0.0065) * 0.55
        under = m.step(m.facing().part(2), 0.15, -0.25)
        way = (m.noise(m.at(scale=(1, 0, 1)), 55, 2) - 0.5) * 0.005
        x = m.sum("ABSOLUTE", m.p.part(1) + way) / 0.0021
        run = m.step(x, 1.05, 0.85) * under * m.step(m.p.part(0), 0.082, 0.088) * (0.45 + 0.35 * m.step(x, 0.5, 0.95))
        return m.sum("MAXIMUM", wet, run) * m.step(m.p.part(0), 0.076, 0.080), (0.50, 0.29, 0.14)

    how = dict(shine=0.17, over=(SLATE, 0.0715, ((-92, 0.0030, 0.0150), (-103, 0.0022, 0.0080), (-38, 0.0026, 0.0110), (38, 0.0026, 0.0130), (118, 0.0032, 0.0170), (131, 0.0022, 0.0070), (176, 0.0028, 0.0120))), runs=((150, 0.010, 0.0035), (-60, 0.008, 0.0028), (-140, 0.010, -0.0050), (70, 0.009, -0.0040)))
    clay = glazed("teapot", foot=0.0070, top=0.1003, rings=0.00013, pitch=0.0072, stains=poured, joint=0.0022, **how)
    body = turned("teapot", foot + side[1:] + neck + within, clay, 120, fine=1)
    pipe = spout("spout", [(0.0590, 0, 0.0500), (0.0740, 0, 0.0535), (0.0885, 0, 0.0600), (0.1010, 0, 0.0720), (0.1100, 0, 0.0845), tip], (0.0250, 0.0215, 0.0163, 0.0125, 0.0102, 0.0089, 0.0092), clay)
    parts = [body, joined_on(uneven(pipe, 0.0005, 0.03, seed), outside, 0.0030, 0.0050, 0.0020)]
    x, zs = 0.0530, 0.0893
    for way in (1, -1):  # the lugs that hold the bail
        loop = eased(curve([(x * way, -0.0095, zs - 0.0040), (x * way, -0.0100, zs + 0.0040), (x * way, -0.0068, zs + 0.0115), (x * way, 0.0002, zs + 0.0142), (x * way, 0.0070, zs + 0.0112), (x * way, 0.0098, zs + 0.0040), (x * way, 0.0095, zs - 0.0040)], fine=5), 2)
        lug = tube("lug", loop, [0.0040 - 0.0008 * math.sin(math.pi * i / (len(loop) - 1)) for i in range(len(loop))], clay, 14)
        parts.append(joined_on(uneven(settled(lug), 0.0005, 0.01, seed + way), outside, 0.0016, 0.0025, 0.0012))
    for o in parts[1:]:
        marked(o, "strap")
    pot = together("teapot", parts)
    bent(pot, by_hand(h, 0.077, seed, 0.0004, 0.0004, 0.0003))

    cap = [(0.0, 0.0955), (0.0290, 0.0955), (0.0310, 0.0950), (0.0322, 0.0956), (0.0328, 0.0966), (0.0386, 0.0967), (0.0394, 0.0973), (0.0395, 0.0986), (0.0388, 0.0994)]
    cap += [tuple(q) for q in curve([(0.0388, 0.0994), (0.0335, 0.1030), (0.0240, 0.1066), (0.0140, 0.1086), (0.0085, 0.1098), (0.0066, 0.1118), (0.0070, 0.1146), (0.0098, 0.1180), (0.0120, 0.1212), (0.0118, 0.1244), (0.0088, 0.1268), (0.0040, 0.1276), (0.0, 0.1277)], fine=3)][1:]
    glaze = glazed("lid", SLATE, foot=0.0968, rings=0.00008, pitch=0.0060, shine=0.17, joint=0.0010)
    lid = turned("lid", cap, glaze, 88, 0.0003, seed, 1)
    lid.location = (0.0003, 0.0007, 0.0005)
    lid.rotation_euler = (math.radians(0.6 * tilt), math.radians(-0.8 * tilt), 0.7)

    zh = zs + 0.0082
    bow = [(x - 0.0052, 0, zh + 0.0052), (x - 0.0068, 0, zh + 0.0024), (x - 0.0050, 0, zh - 0.0002), (x + 0.0010, 0, zh), (x + 0.0085, 0, zh + 0.0022), (x + 0.0128, 0, zh + 0.0110), (x + 0.0130, 0, zh + 0.0260), (x + 0.0075, 0, zh + 0.0460), (x - 0.0100, 0, zh + 0.0640), (x - 0.0300, 0, zh + 0.0735), (0.0, 0, zh + 0.0765)]
    bow += [(-a, 0, b + 0.0006) for a, _, b in reversed(bow[:-1])]
    line = eased(curve(bow, fine=5), 3)
    wire = tube("bail", line, 0.0019, brass("bail"), 10)
    a, b = round(len(line) * 0.32), round(len(line) * 0.68)
    wrap = wound("grip", evenly(curve(line[a : b + 1 : 2], fine=20), 0.0009), 0.0034, 0.0006, 0.0036, cane(pitch=0.0036))
    ends = [tube("binding", line[k - 1 : k + 2], 0.0045, dark("thread", (0.06, 0.035, 0.02), 0.7), 14) for k in (a, b)]
    top = held("bail", [wire, wrap, *ends], (0, 0, zh))
    top.rotation_euler = (math.radians(lean), 0, 0)
    made = [pot, lid, top, wire, wrap, *ends]
    e = held("teapot", [pot, lid, top])
    e.rotation_euler = (0, 0, math.radians(207))
    return [e, *made]


# ---- a bowl of fruit --------------------------------------------------------------------------------------
def turned_walnut(name="bowl", tint=WALNUT, size=0.62):
    """walnut() for something turned out of one thick board: the grain goes straight down through it, so that it comes out
    in long lines round the sides and lies open in the bottom. Oiled, and dry again where fruit has stood."""
    m = Mat(name)
    o = m.at()
    z = o.part(2)
    lies = o * (1, 1, 0) + (0.09, 0.03, 0) + m.sum("MULTIPLY", (0.0, 0.30, 0.0), z * (1, 1, 1)) + (m.noise(o, 7, 2, colour=True) - 0.5) * (0.02, 0.014, 0)
    p = m.at(scale=1.0 / size, of=lies)
    colour = m.toned(m.scan("european_walnut_veneer_04", at=p, box=False), tint, 1.7)
    colour = m.mix(1.0, colour, m.mix(m.noise(m.at(scale=(0.3, 1, 1)), 13, 3), (0.72, 0.69, 0.66), (1.30, 1.32, 1.34)), "MULTIPLY")
    colour = m.mix(m.edge(0.003) * 0.35, colour, tuple(c * 1.9 + 0.02 for c in tint))
    colour = m.mix(m.corner(0.02) * 0.35, colour, tuple(c * 0.35 for c in tint))
    pores = m.grey(m.scan("european_walnut_veneer_04", "Displacement", p, box=False))
    used = m.step(m.noise(o, 17, 5, 0.65), 0.38, 0.70)
    cuts = 0.5 + 0.5 * m.sum("SINE", m.sum("LENGTH", o * (1, 1, 0)) / 0.0011 * math.pi)  # the gouge went round
    return m.out(base=colour, rough=0.32 + 0.18 * used + 0.10 * (1.0 - pores), spec=0.42, height=[(m.noise(o, 22, 2), 0.0007), (cuts, 0.00002), (pores, 0.00022)])


def around(mat):
    """A material that came with a scan, to be worked on like one of ours."""
    m = object.__new__(Mat)
    m.mat, m.nt = mat, mat.node_tree
    m.b = next(n for n in m.nt.nodes if n.type == "BSDF_PRINCIPLED")
    return m


def had(m, socket):
    """What feeds an input of such a material now."""
    i = m.b.inputs[socket]
    return S(m, i.links[0].from_socket) if i.links else i.default_value


def fruit(scan, part, size, triangles):
    """One piece of fruit out of a scan (what bring() gave), with its middle at the origin and no more triangles than it
    needs."""
    src = sorted((o for o in scan if o.type == "MESH"), key=lambda o: o.name)[part]
    o = src.copy()
    o.data = src.data.copy()
    scene.collection.objects.link(o)
    o.data.transform(src.matrix_world)
    o.parent = None
    o.matrix_world = mathutils.Matrix()
    mid = sum((p.center * p.area for p in o.data.polygons), Vector()) / sum(p.area for p in o.data.polygons)  # not the stem's
    o.data.transform(mathutils.Matrix.Scale(size, 4) @ mathutils.Matrix.Translation(-mid))
    d = o.modifiers.new("fewer", "DECIMATE")
    d.ratio = min(1.0, triangles / len(o.data.polygons))
    settled(o)
    o.data.shade_smooth()
    return o


def stem_of(o):
    """How far from the middle of a pear its stem begins: from there on out, all that is left is as thin as a stem. (None
    where it has lost it.)"""
    far = max(o.data.vertices, key=lambda v: v.co.length).co
    co = np.array([tuple(v.co) for v in o.data.vertices if v.co.angle(far) < 0.7])
    d = np.linalg.norm(co, axis=1)
    out = far.length
    while out > 0.01:
        here = co[(d > out - 0.003) & (d <= out)]
        if len(here) and np.ptp(here, 0).max() > 0.012:
            break
        out -= 0.001
    return out if far.length - out > 0.008 else None


def is_stem(v, begins):
    return begins is not None and v.co.length > begins and v.co.z > 0.5 * begins


def touches(o, stem):
    """The points a fruit can lie on: as many as say what shape it is. A stem carries nothing."""
    co = np.array([tuple(v.co) for v in o.data.vertices if not (stem and is_stem(v, stem_of(o)))])
    z = 1 - (2 * np.arange(180) + 1) / 180
    a = np.arange(180) * 2.39996
    ways = np.stack([np.sqrt(1 - z * z) * np.cos(a), np.sqrt(1 - z * z) * np.sin(a), z])
    return co[np.unique((co @ ways).argmax(0))].round(5)


def stem_up(o):
    """Turn a pear over until its stem stands upright."""
    far = max(o.data.vertices, key=lambda v: v.co.length).co
    o.data.transform(far.rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4())
    return o


def broken_off(o, others):
    """A stem that would run into something else was broken off when it was put there."""
    import bmesh
    from mathutils.bvhtree import BVHTree

    begins = stem_of(o)
    if not begins:
        return o
    stem = [v for v in o.data.vertices if is_stem(v, begins)]
    ends = 1.0
    for x in others:
        there = BVHTree.FromPolygons([x.matrix_world @ v.co for v in x.data.vertices], [tuple(p.vertices) for p in x.data.polygons])
        for v in stem:
            at = o.matrix_world @ v.co
            near, way, _, gap = there.find_nearest(at, 0.02)
            if near and (gap < 0.0008 or (at - near).dot(way) < 0):
                ends = min(ends, v.co.length)
    if ends < 1.0:
        gone = {v.index for v in stem if v.co.length > max(ends - 0.002, begins + 0.003)}
        b = bmesh.new()
        b.from_mesh(o.data)
        b.verts.ensure_lookup_table()
        bmesh.ops.delete(b, geom=[b.verts[i] for i in gone], context="VERTS")
        bmesh.ops.holes_fill(b, edges=[e for e in b.edges if e.is_boundary and e.verts[0].co.length > begins], sides=0)
        b.to_mesh(o.data)
        b.free()
        o.data.shade_smooth()
    return o


# what is in it: the scan, which one of it, how large beside the scan, and where it is let go: x, y, height
IN_THE_BOWL = [
    ("food_pomegranate_01", 0, 0.84, (-0.050, 0.025, 0.09)),
    ("food_apple_01", 0, 0.87, (0.050, 0.040, 0.09)),
    ("food_apple_01", 0, 0.82, (0.020, -0.055, 0.09)),
    ("food_pears_asian_01", 0, 1.36, (-0.070, -0.050, 0.17)),
    ("food_pears_asian_01", 2, 1.40, (0.085, -0.015, 0.17)),
    ("lemon", 0, 0.88, (0.000, 0.085, 0.17)),
    ("food_pears_asian_01", 3, 1.34, (0.000, 0.000, 0.20)),
    ("food_apple_01", 0, 0.84, (-0.020, -0.020, 0.29)),
    ("lemon", 0, 0.84, (0.045, 0.010, 0.29)),
    ("food_pears_asian_01", 4, 1.38, (0.000, 0.045, 0.37)),
]


def fruit_bowl(turn=0, who=None, seed=17):
    """A wide low bowl of turned walnut, with fruit let fall into it."""
    foot = [(0.0, 0.0030), (0.0465, 0.0030), (0.0480, 0.0020), (0.0488, 0.0004), (0.0500, 0.0), (0.0552, 0.0), (0.0562, 0.0005), (0.0566, 0.0016), (0.0568, 0.0060), (0.0578, 0.0082)]
    out = [tuple(q) for q in curve([(0.0578, 0.0082), (0.0760, 0.0132), (0.1010, 0.0250), (0.1220, 0.0425), (0.1350, 0.0615), (0.1392, 0.0725)], fine=4)]
    rim = [(0.1400, 0.0750), (0.1399, 0.0768), (0.1388, 0.0781), (0.1370, 0.0785), (0.1352, 0.0777), (0.1340, 0.0760)]
    within = [tuple(q) for q in curve([(0.1340, 0.0760), (0.1275, 0.0610), (0.1140, 0.0440), (0.0920, 0.0290), (0.0600, 0.0185), (0.0300, 0.0150), (0.0, 0.0142)], fine=3)]
    bowl = turned("bowl", foot + out[1:] + rim + within[1:], turned_walnut(), 104, fine=1)
    bent(bowl, by_hand(0.078, 0.14, 2, 0.0010, 0.0, 0.0006))  # wood goes a little oval as it dries
    scans = {name: bring(name) for name in {x[0] for x in IN_THE_BOWL}}
    bpy.context.view_layer.update()
    things = [fruit(scans[name], part, size, 1750) for name, part, size, _ in IN_THE_BOWL]
    for o, (name, *_) in zip(things, IN_THE_BOWL):
        if "pear" in name:
            stem_up(o)
    for o in sum(scans.values(), []):
        bpy.data.objects.remove(o)
    paler = around(things[2].data.materials[0].copy())  # one apple hung in the shade
    paler.put(paler.b.inputs["Base Color"], paler.shift(had(paler, "Base Color"), 0.522, 1.0, 1.10))
    things[2].data.materials[0] = paler.mat
    peel = around(next(o for o in things if "lemon" in o.name).data.materials[0])  # the scan makes it wet
    peel.put(peel.b.inputs["Roughness"], had(peel, "Roughness") * 0.6 + 0.28)
    for n in peel.nt.nodes:
        if n.type == "NORMAL_MAP":
            n.inputs["Strength"].default_value = 0.6

    def fallen():
        """Let it all fall into the bowl, ten times too large (small things shake), and write down how it lies: for each
        fruit its middle and its three directions, as the corners of a face."""
        K = 10.0
        bpy.ops.rigidbody.world_add()
        w = scene.rigidbody_world
        w.substeps_per_frame, w.solver_iterations = 7, 14
        w.point_cache.frame_end = 230
        scene.frame_start, scene.frame_end = 1, 230
        stand_ins = []

        def body(o, kind, shape, mass):
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.select_all(action="DESELECT")
            o.select_set(True)
            bpy.ops.rigidbody.object_add(type=kind)
            b = o.rigid_body
            b.collision_shape, b.mass, b.friction, b.restitution = shape, mass, 0.6, 0.02
            b.use_margin, b.collision_margin = True, 0.0 if shape == "CONVEX_HULL" else 0.005
            b.linear_damping, b.angular_damping = 0.15, 0.75
            return o

        dish = lathe("dish", [(r * K, z * K) for r, z in within], None, 56)
        body(dish, "PASSIVE", "MESH", 1)
        hands = lathe("hands", [(1.27, 0.7), (1.27, 6.0)], None, 56)  # round it until everything has come to rest
        body(hands, "PASSIVE", "MESH", 1).rigid_body.kinematic = True
        rolls = np.random.default_rng(seed)
        for co, (name, _, _, at) in zip(shapes, IN_THE_BOWL):
            hull = add("hull", (co * K).tolist(), [], None)
            hull.location = Vector(at) * K + Vector(rolls.uniform(-0.1, 0.1, 3))
            hull.rotation_euler = (math.pi / 2 if name == "lemon" else rolls.uniform(-0.7, 0.7), rolls.uniform(-0.7, 0.7), rolls.uniform(0, 6.3))
            stand_ins.append(body(hull, "ACTIVE", "CONVEX_HULL", 0.2))
        for k in range(1, 231):
            hands.location.z = 0 if k < 130 else 0.05 * (k - 130)
            scene.frame_set(k)
        dg = bpy.context.evaluated_depsgraph_get()
        v = []
        for h in stand_ins:
            t = h.evaluated_get(dg).matrix_world
            v += [t.translation / K] + [t.translation / K + t.to_3x3().col[i] for i in range(3)]
        for o in [dish, hands, *stand_ins]:
            bpy.data.objects.remove(o)
        bpy.ops.rigidbody.world_remove()
        scene.frame_set(1)
        return add("fallen", v, [(i, i + 1, i + 2, i + 3) for i in range(0, len(v), 4)], None)

    shapes = [touches(o, "pear" in x[0]) for o, x in zip(things, IN_THE_BOWL)]
    lies = kept("fruit", fallen, seed, IN_THE_BOWL, within, [co.tolist() for co in shapes])
    co = [v.co.copy() for v in lies.data.vertices]
    bpy.data.objects.remove(lies)
    for i, o in enumerate(things):
        mid, x, y, z = co[4 * i : 4 * i + 4]
        o.matrix_world = mathutils.Matrix.Translation(mid) @ mathutils.Matrix((x - mid, y - mid, z - mid)).transposed().to_4x4()
    bpy.context.view_layer.update()
    for o, (name, *_) in zip(things, IN_THE_BOWL):
        if "pear" in name:
            broken_off(o, [x for x in (bowl, *things) if x is not o])
    return [bowl, *things]
