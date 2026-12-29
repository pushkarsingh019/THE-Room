# The record player: a walnut cabinet of about 1960 that somebody restored, with cloth in front of its speaker, a deck of
# warm white enamel let into its top. The sleeve of the record that is on stands in a little stand: a piece of its own.
#
# What moves or changes is an object of its own, with its origin on its own axis:
#   "record"   the disc. Turns about its z, clockwise from above (rotation_euler.z goes down), 33 1/3 times a minute.
#              Its grooves are the same all the way round, so the light on it stays where it is while it turns.
#   "platter"  what it lies on, which turns with it (it need not be seen to: only the dots on its rim tell).
#   "label"    the flat disc on it that turns with it. UV 0..1 over the square that holds the cover, and marked `cover`.
#   "arm"      origin at its pivot, built at rest. arm["edge"] and arm["end"] are how far to turn it about z, in radians
#              from there, to put the needle at the edge of the record and at its label; arm["lift"] about its own x,
#              before that, takes the needle off the record.
#   "sleeve"   the front of the cover, very gently bowed, leaning back in its foot. UV 0..1, and marked `cover`.
#
# The label and the sleeve read nothing but their own UV map and pictures drawn here, so that they can be baked as they are.
# The grain of the wood and the braid of the lead are laid on by a second UV map, "grain", in metres: baking unwraps the
# first one anew.
from mathutils.geometry import tessellate_polygon

from kinds.stuff import *  # noqa: F403 (and forms, and craft)
from nodes import S

WIDE, DEEP = 0.42, 0.35
DECK = 0.098  # the top of the cabinet
SPINDLE = (-0.052, 0.004, DECK)
TOP = 0.1195  # the playing surface of the record
RECORD_R, LABEL_R = 0.1505, 0.050
PIVOT = (0.150, 0.096, 0.1375)
REACH = 0.2361  # from the pivot to the needle
R_EDGE, R_END, R_REST = 0.1460, 0.0600, 0.1740  # how far the needle is from the spindle
ARM_UP = math.radians(-1.6)
SLEEVE = 0.315
SLEEVE_AT, SLEEVE_LEAN = (0, -0.045), math.radians(27)  # (so that the middle of its foot is where it stands)

FLOOR = 0.0125  # the underside of the cabinet, which stands on rubber feet
BOARD = 0.0125  # how thick its boards are
GRILLE = (-0.043, 0.0555, 0.284, 0.060)  # the opening in the front: its middle (x, z), how wide, how high
KNOBS = (0.133, 0.176)
KNOB_Z = 0.050
OFFSET = math.radians(23.5)  # how far the headshell is turned in from the line to the pivot, so that it follows the groove
GAPS = (0.1262, 0.1098, 0.0921, 0.0748)  # the smooth rings between the five songs
GROOVES = (0.0605, 0.1452)  # where the music begins and ends
IVORY, INK = (0.66, 0.565, 0.40), (0.018, 0.016, 0.014)


def arm_turn(along):
    """How far the arm is turned about its pivot: None at rest, else 0 (the needle at the edge) … 1 (at the label)."""
    r = R_REST if along is None else R_EDGE + (R_END - R_EDGE) * along
    dx, dy = SPINDLE[0] - PIVOT[0], SPINDLE[1] - PIVOT[1]
    d = math.hypot(dx, dy)
    # the angle at the pivot between the spindle and the needle; the arm is modelled pointing along -y
    a = math.acos((REACH**2 + d**2 - r**2) / (2 * REACH * d))
    return math.atan2(dy, dx) + a + math.pi / 2


# ---- shapes ------------------------------------------------------------------------------------------------------------
def eased(line, r=0.0004, n=2, closed=False):
    """A line with its corners broken: nothing that was filed or turned has a sharp one."""
    p = [Vector(q) for q in line]
    ends = [] if closed else [p[0]]
    out = list(ends)
    for i in range(len(p)) if closed else range(1, len(p) - 1):
        a, b, c = p[i - 1], p[i], p[(i + 1) % len(p)]
        if (b - a).angle(c - b) < 0.3:
            out.append(b)
            continue
        s, e = (b + (q - b).normalized() * min(r, (q - b).length * 0.45) for q in (a, c))
        out += [s.lerp(b, k / n).lerp(b.lerp(e, k / n), k / n) for k in range(n + 1)]
    return out if closed else out + [p[-1]]


def crisp(o):
    """Flat stays flat and only the broken edges catch the light, as on anything that came off a machine."""
    k = o.modifiers.new("flat", "WEIGHTED_NORMAL")
    k.keep_sharp = True
    return o


def lathed(name, profile, mat, steps=64, r=0.0004, knurl=None):
    """Turned on a lathe. `knurl` is (from, to, how many, how deep): ridges to hold it by."""
    line = eased(profile, r, 1 if r < 0.0007 else 2)
    if knurl:
        lo, hi, many, deep = knurl
        steps = many * 2
    o = lathe(name, [tuple(p) for p in line], mat, steps)
    if knurl:
        n = len(line)
        for i, v in enumerate(o.data.vertices):
            if (i // n) % 2 and lo <= v.co.z <= hi and v.co.xy.length > 0.6 * max(p.x for p in line):
                k = 1 - deep / v.co.xy.length
                v.co.x, v.co.y = v.co.x * k, v.co.y * k
        for p in o.data.polygons:  # each ridge has its two flat sides
            p.use_smooth = not all(lo <= o.data.vertices[i].co.z <= hi for i in p.vertices)
    return crisp(o)


def moved(o, at=(0, 0, 0), turn=None):
    """The mesh itself put somewhere, so that the object stays at the origin."""
    o.data.transform(mathutils.Matrix.Translation(at) @ (turn.to_4x4() if turn else mathutils.Matrix()))
    return o


def about(axis, angle):
    return mathutils.Matrix.Rotation(angle, 3, axis)


OUT_FRONT = about("X", math.pi / 2)  # what stood up now sticks out of the front
BACKWARD = about("X", -math.pi / 2)  # and now toward the back


def holed(name, outline, holes, z0, z1, mat, round_=0.0004):
    """slab() with holes in it. All outlines go round anticlockwise."""
    rings = [outline] + [list(reversed(h)) for h in holes]
    p = [Vector((*q[:2], 0)) for r in rings for q in r]
    n = len(p)
    f = []
    for a, b, c in tessellate_polygon([[Vector((*q[:2], 0)) for q in r] for r in rings]):
        if (p[b] - p[a]).cross(p[c] - p[a]).z < 0:
            b, c = c, b
        f += [(a, b, c), (c + n, b + n, a + n)]
    at = 0
    for r in rings:
        k = len(r)
        f += [(at + i + n, at + (i + 1) % k + n, at + (i + 1) % k, at + i) for i in range(k)]
        at += k
    o = add(name, [(q.x, q.y, z1) for q in p] + [(q.x, q.y, z0) for q in p], f, mat, True)
    if round_:
        b = o.modifiers.new("edge", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit, b.harden_normals = round_, 2, "ANGLE", math.radians(40), True
    return o


def strip(name, path, wide, thick, mat):
    """A tongue of metal bent up at its end: a line in x and z, that is `wide` in y and narrows toward its tip."""
    v = []
    for i, q in enumerate(path):
        way = path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]
        up = Vector((-way.z, 0, way.x)).normalized() * (thick / 2)
        half = Vector((0, wide / 2 * (1 - 0.35 * (i / (len(path) - 1)) ** 3), 0))
        v += [q - half - up, q + half - up, q + half + up, q - half + up]
    f = [(3, 2, 1, 0), tuple(len(v) - 4 + k for k in range(4))]
    f += [(4 * i + k, 4 * i + (k + 1) % 4, 4 * i + 4 + (k + 1) % 4, 4 * i + 4 + k) for i in range(len(path) - 1) for k in range(4)]
    o = add(name, v, f, mat, True)
    b = o.modifiers.new("edge", "BEVEL")
    b.width, b.segments, b.limit_method, b.angle_limit, b.harden_normals = thick * 0.35, 2, "ANGLE", math.radians(40), True
    return o


def grain(o, rule):
    """Lay the wood on: rule(where, which way it looks, the middle of its face) -> (along the grain, across it), in metres."""
    me = o.data
    if not me.uv_layers:
        me.uv_layers.new(name="UVMap")
    lay = me.uv_layers.new(name="grain")
    for p in me.polygons:
        for i in p.loop_indices:
            lay.data[i].uv = rule(me.vertices[me.loops[i].vertex_index].co, p.normal, p.center)
    me.uv_layers.active_index = 0
    me.uv_layers[0].active_render = True
    return o


def along(axis, off=0.0):
    """The rule for a stick of wood, whose grain runs the length of it."""
    a, b = [i for i in range(3) if i != axis]

    def rule(co, n, _):
        return co[axis] + off, off * 3 + (co[b] if abs(n[a]) > abs(n[b]) else co[a]) + 0.3 * (abs(n[a]) > abs(n[b]))

    return rule


def ticks(name, places, mat, long=0.003, wide=0.00035, up=0.00004):
    """Engraved lines filled with colour, lying in a surface: [(x, y, angle), …], pointing away along the angle."""
    v, f = [], []
    for x, y, a in places:
        c, s, n = math.cos(a), math.sin(a), len(v)
        for z in (-0.0004, up):
            v += [(x + c * l - s * w, y + s * l + c * w, z) for l, w in ((0, -wide / 2), (long, -wide / 2), (long, wide / 2), (0, wide / 2))]
        f += [(n + 4, n + 5, n + 6, n + 7)] + [(n + i, n + (i + 1) % 4, n + (i + 1) % 4 + 4, n + i + 4) for i in range(4)]
    return add(name, v, f, mat)


# ---- what it is made of ------------------------------------------------------------------------------------------------
def by(m, name):
    """The place on one of a mesh's own UV maps."""
    return S(m, m.new("ShaderNodeUVMap", uv_map=name).outputs[0])


def round_and_out(m):
    """How far round the axis of the thing (0..1), and how far from it."""
    p = m.at()
    x, y = p.part(0), p.part(1)
    return m.sum("ARCTAN2", y, x) / (2 * math.pi) + 0.5, m.sum("SQRT", x * x + y * y)


def line_of(m, x, y=0.0):
    """A place on a line, for patterns that differ along one thing only."""
    n = m.new("ShaderNodeCombineXYZ")
    m.put(n.inputs[0], x)
    m.put(n.inputs[1], y)
    return S(m, n.outputs[0])


def figured(name="cabinet walnut", size=0.95, move=(0.0, 0.0, 0.0), mitres=False):
    """Walnut chosen for its figure, oiled and waxed by whoever restored it: dark lines, honey between them, a few old knocks."""
    m = Mat(name)
    p = m.at(of=by(m, "grain"), scale=1 / size, move=move)
    d = m.scan("american_walnut_veneer", at=p, box=False)
    calm = m.scan("european_walnut_veneer_04", at=p, box=False)  # a second, straighter grain takes the stripes out of the first
    line = m.step(0.55 * m.grey(d) / middle(d.image) + 0.8 * m.grey(calm) / middle(calm.image) - 0.35, 0.62, 1.38)
    colour = m.ramp(line, (0.0, (0.050, 0.026, 0.0150)), (0.34, (0.086, 0.046, 0.0245)), (0.58, (0.120, 0.066, 0.0350)), (1.0, (0.175, 0.102, 0.0560)))
    # the log was not one colour: wide bands of it along the grain
    band = m.noise(m.at(of=by(m, "grain"), scale=(0.9, 24, 1)), 1.0, 5, 0.62)
    colour = m.mix(1.0, colour, m.mix(m.step(band, 0.32, 0.68), (0.58, 0.54, 0.52), (1.34, 1.32, 1.26)), "MULTIPLY")
    o = m.at()
    rubbed = m.edge(0.0016) * m.step(m.noise(o, 75, 4, 0.6), 0.36, 0.66)
    colour = m.mix(rubbed * 0.5, colour, (0.27, 0.16, 0.088))
    colour = m.mix(m.corner(0.007) * 0.6, colour, (0.016, 0.009, 0.006))
    if mitres:  # the joints at the corners: a hairline that has opened a little here and there
        x, y = o.part(0), o.part(1)
        off = m.sum("ABSOLUTE", (m.sum("ABSOLUTE", x) - WIDE / 2) - (m.sum("ABSOLUTE", y) - DEEP / 2))
        joint = m.step(off, 0.00042, 0.00010) * m.step(m.noise(o, 130, 2), 0.25, 0.5)
        colour = m.mix(joint * 0.85, colour, (0.010, 0.006, 0.004))
    pores = m.grey(m.scan("american_walnut_veneer", "Displacement", p, box=False))
    knocks = m.step(m.cells(o, 26), 0.055, 0.02) * m.step(m.noise(o, 9, 2), 0.55, 0.62)
    hands = m.step(m.noise(o, 15, 5, 0.65), 0.36, 0.72)
    return m.out(
        base=m.mix(knocks * 0.5, colour, (0.03, 0.016, 0.01)),
        rough=0.30 + 0.14 * hands + 0.13 * (1.0 - line),
        spec=0.45,
        height=[(pores, 0.00016), (line, 0.00005), (m.noise(o, 16, 2), 0.0005), (1.0 - knocks, 0.0003)],
    )


def enamel(name="enamel", tint=(0.53, 0.50, 0.435)):
    """Stove enamel, sprayed and baked: satin, faintly pebbled, yellowed a little, chipped at an edge or two."""
    m = Mat(name)
    p = m.at()
    big, mid = m.noise(p, 7, 3), m.noise(p, 55, 5, 0.65)
    chip = m.edge(0.0011) * m.step(m.noise(p, 120, 3), 0.60, 0.68)
    colour = m.mix(big, tuple(c * 0.93 for c in tint), tuple(c * 1.05 for c in tint))
    colour = m.mix(m.corner(0.012) * 0.45, colour, (0.20, 0.17, 0.125))
    colour = m.mix(chip, colour, (0.10, 0.085, 0.07))
    specks = m.step(m.cells(p, 260), 0.10, 0.05) * m.step(m.noise(p, 34, 2), 0.50, 0.60)
    hair = m.step(m.noise(m.at(of=m.at(turn=(0, 0, 0.7)), scale=(1, 70, 1)), 6, 2, 0.4), 0.72, 0.75)
    smear = m.step(mid, 0.42, 0.72) * m.step(m.noise(p, 13, 2), 0.35, 0.65)
    return m.out(
        base=m.mix(specks * 0.55, m.mix(hair * 0.10, colour, (0.20, 0.17, 0.13)), (0.17, 0.14, 0.10)),
        rough=0.30 + 0.20 * smear + 0.06 * mid,
        spec=0.5,
        height=[(m.noise(p, 520, 2), 0.000022), (big, 0.0006), (1.0 - chip, 0.0001)],
    )


def grille_cloth(name="grille cloth"):
    """The cloth in front of the speaker: a loose weave of linen and brown silk that sixty years have yellowed."""
    m = Mat(name)
    p = m.at()
    x, z = p.part(0), p.part(2)
    # it has sunk a little in the middle, and no thread is straight any more
    n = m.new("ShaderNodeCombineXYZ")
    m.put(n.inputs[0], x + 0.0016 * m.noise(p, 11, 2))
    m.put(n.inputs[1], p.part(1))
    m.put(n.inputs[2], z + 0.0024 * m.noise(m.at(scale=(1, 1, 0.3)), 9, 2) + 0.12 * (x - GRILLE[0]) ** 2.0)
    q = m.at(of=S(m, n.outputs[0]), scale=1 / 0.125)
    d = m.scan("hessian_230", at=q)
    thread = m.grey(d) / middle(d.image)
    old = m.mix(m.noise(p, 14, 4, 0.6), (0.33, 0.255, 0.155), (0.46, 0.375, 0.25))
    colour = old * m.sum("POWER", thread, 0.85)
    slub = m.step(m.noise(m.at(scale=(1, 1, 0.012)), 420, 2), 0.60, 0.68)  # a darker thread now and then
    colour = m.mix(slub * 0.42, colour, m.mix(1.0, colour, (0.42, 0.32, 0.24), "MULTIPLY"))
    dust = m.step(z, GRILLE[1] - GRILLE[3] / 2 + 0.012, GRILLE[1] - GRILLE[3] / 2)
    colour = m.mix(dust * 0.25, colour, (0.32, 0.28, 0.22))
    h = m.grey(m.scan("hessian_230", "Displacement", q))
    return m.out(base=colour, rough=0.86, spec=0.2, sheen=0.15, sheen_rough=0.5, height=(h, 0.0005))


def turned_metal(name, tint=(0.74, 0.73, 0.70), rough=0.24, line=0.00001):
    """Aluminium off the lathe: the fine rings the tool left, dulled by hands."""
    m = Mat(name)
    p = m.at()
    _, r = round_and_out(m)
    rings = m.noise(line_of(m, r + p.part(2) * 0.7), 1500, 3, 0.8)
    cloud = m.noise(p, 45, 5, 0.65)
    return m.out(base=m.mix(cloud, tuple(c * 0.9 for c in tint), tint), metal=1.0, rough=rough + 0.10 * m.step(cloud, 0.42, 0.72) + 0.10 * rings,
        height=(rings, line))


def strobe(name="platter"):
    """The rim of the platter: rows of bright dots on a darker band, that seem to stand still when the speed is right."""
    m = Mat(name)
    z = m.at().part(2)
    a, r = round_and_out(m)
    rows = [(0.0050, 192), (0.0077, 180), (0.0104, 168)]
    dots = None
    for at, many in rows:
        far = m.sum("ABSOLUTE", m.sum("FRACT", a * many) - 0.5) * (2 * math.pi * 0.1512 / many)
        d = m.sum("SQRT", far * far + (z - at) * (z - at))
        dot = m.step(d, 0.00098, 0.00078)
        dots = dot if dots is None else m.sum("MAXIMUM", dots, dot)
    band = m.step(z, 0.0033, 0.0036) * m.step(z, 0.0121, 0.0118) * m.step(r, 0.150, 0.1503)
    cloud = m.noise(m.at(), 60, 5, 0.6)
    rings = m.noise(line_of(m, r + z), 1800, 3, 0.8)
    dull = band * (1.0 - dots)
    base = m.mix(dull, m.mix(cloud, (0.70, 0.69, 0.66), (0.78, 0.77, 0.74)), (0.105, 0.10, 0.094))
    return m.out(base=base, metal=1.0 - 0.35 * dull, rough=0.20 + 0.10 * m.step(cloud, 0.4, 0.7) + 0.22 * dull + 0.06 * rings,
        height=[(rings, 0.000006), (1.0 - dull, 0.00022)])


def vinyl(name="vinyl"):
    """Black vinyl. The walls of the groove throw light in and out but not sideways, so a window shows as two bright wedges
    that point at it; every groove is cut a little differently, which frays their edges."""
    m = Mat(name)
    p = m.at()
    a, r = round_and_out(m)
    cut = m.step(r, GROOVES[0] - 0.0002, GROOVES[0] + 0.0002) * m.step(r, GROOVES[1] + 0.0002, GROOVES[1] - 0.0002)
    for g in GAPS:  # between the songs there is one wide turn of the groove, and it is dark
        cut = cut * m.step(m.sum("ABSOLUTE", r - g), 0.00042, 0.00062)
    # the spiral that leads in at the edge, and out toward the label
    for lo, hi, wide in ((0.1462, 0.1478, 0.0008), (0.0535, 0.0600, 0.0032)):
        turn = m.sum("ABSOLUTE", m.sum("FRACT", r / wide + a) - 0.5) * wide
        cut = m.sum("MAXIMUM", cut, m.step(turn, 0.00022, 0.00010) * m.step(r, lo - 0.0001, lo) * m.step(r, hi + 0.0001, hi) * 0.7)
    loud = m.noise(line_of(m, r, 3.0), 420, 4, 0.7)  # how the music swells and falls, seen across the grooves
    fine = m.noise(line_of(m, r, 7.0), 2600, 2, 0.8)
    each = 0.55 * loud + 0.45 * fine
    # what a life of being played leaves: hairlines, a little dust
    hair = 0.0
    for i, t in enumerate((0.5, 1.9, 2.8)):
        n = m.noise(m.at(of=m.at(turn=(0, 0, t)), scale=(0.9, 60, 1), move=(i * 2.3, i, 0)), 5.5, 2, 0.4)
        hair = hair + m.step(n, 0.735, 0.76)
    dust = m.step(m.cells(p, 260), 0.055, 0.03) * m.step(m.noise(p, 28, 3), 0.50, 0.62)
    film = m.step(m.noise(p, 17, 4, 0.6), 0.35, 0.75)
    base = m.mix(cut, (0.0032, 0.0032, 0.0034), m.mix(each, (0.0030, 0.0030, 0.0032), (0.0068, 0.0066, 0.0068)))
    base = m.mix(dust * 0.8, m.mix(hair * 0.25, base, (0.10, 0.10, 0.10)), (0.30, 0.28, 0.25))
    tangent = m.new("ShaderNodeTangent", direction_type="RADIAL", axis="Z")
    return m.out(
        base=base,
        rough=m.mix(cut, 0.10 + 0.07 * film, 0.48 + 0.24 * each) + 0.10 * hair + 0.4 * dust,
        spec=m.mix(cut, 0.5, 0.25 + 0.95 * m.step(each, 0.25, 0.75)),
        ior=m.mix(cut, 1.54, 1.74),
        streak=cut * (0.86 + 0.14 * (1.0 - fine)),
        streak_turn=0.25,  # (the tangent goes round with the groove: a quarter turn from it is across)
        tangent=S(m, tangent.outputs[0]),
        height=[(each * cut, 0.00004), (1.0 - 0.5 * cut, 0.00003)],
    )


def felt():
    """The mat under the record: grey-brown wool, pressed."""
    m = Mat("felt")
    p = m.at()
    n = m.noise(p, 900, 4, 0.8)
    return m.out(base=m.mix(n, (0.030, 0.027, 0.024), (0.085, 0.077, 0.068)), rough=0.95, spec=0.1, sheen=0.2, height=(n, 0.0002))


def ivory(name="ivory", tint=IVORY):
    """Old ivory-coloured bakelite, handled until it shone."""
    m = Mat(name)
    n = m.noise(m.at(), 130, 4, 0.6)
    return m.out(base=m.mix(n, tuple(c * 0.88 for c in tint), tint), rough=0.26 + 0.12 * n, spec=0.5)


def hardboard():
    """The board that closes the back, with holes drilled in it for the valves to breathe."""
    m = Mat("hardboard")
    p = m.at()
    x, z = p.part(0), p.part(2)
    u, v = (m.sum("FRACT", x / 0.009) - 0.5) * 0.009, (m.sum("FRACT", (z - 0.0555) / 0.009 + 0.5) - 0.5) * 0.009
    here = m.step(m.sum("ABSOLUTE", x + 0.036), 0.1085, 0.1080) * m.step(m.sum("ABSOLUTE", z - 0.0555), 0.0140, 0.0135)
    hole = m.step(m.sum("SQRT", u * u + v * v), 0.0021, 0.0018) * here
    n = m.noise(p, 300, 5, 0.75)
    base = m.mix(m.noise(p, 8, 4), (0.105, 0.060, 0.032), (0.155, 0.092, 0.050))
    base = m.mix(1.0, base, m.mix(n, (0.8, 0.8, 0.8), (1.2, 1.2, 1.2)), "MULTIPLY")
    return m.out(base=m.mix(hole, base, (0.003, 0.003, 0.003)), rough=0.62 + 0.3 * hole, spec=m.mix(hole, 0.35, 0.0), height=[(n, 0.00008), (1.0 - hole, 0.0006)])


def braid():
    """The lead: oat and rust cotton braided over rubber."""
    m = Mat("braid")
    q = by(m, "grain")
    u, v = q.part(0) * 6.0, q.part(1) / 0.0048
    over = m.sum("FRACT", u + v), m.sum("FRACT", u - v)
    ridge = m.sum("ABSOLUTE", over[0] - 0.5) + m.sum("ABSOLUTE", over[1] - 0.5)
    rust = m.step(m.sum("FRACT", (u + v) / 3.0), 0.36, 0.33)
    return m.out(base=m.mix(rust, (0.40, 0.335, 0.235), (0.23, 0.075, 0.032)) * (0.55 + 0.6 * ridge), rough=0.9, spec=0.2, height=(ridge, 0.0003))


def plain(name, tint, rough=0.5, **more):
    m = Mat(name)
    m.out(base=tint, rough=rough, **more)
    return m.mat


# ---- pictures drawn here -------------------------------------------------------------------------------------------------
def rough_sea(n, cells, seed):
    """Smooth chance, 0..1, on a square of n pixels. (It lies askew, or one sees the squares it is made of.)"""
    g = np.random.default_rng(seed).random((cells * 2 + 4, cells * 2 + 4))
    q = np.arange(n) / n * cells
    c, s = math.cos(0.5 + seed), math.sin(0.5 + seed)
    x, y = q[None] * c - q[:, None] * s, q[None] * s + q[:, None] * c
    i, j = np.floor(y).astype(int), np.floor(x).astype(int)
    v, u = y - i, x - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    k = len(g)
    at = lambda a, b: g[a % k, b % k]
    return (at(i, j) * (1 - u) + at(i, j + 1) * u) * (1 - v) + (at(i + 1, j) * (1 - u) + at(i + 1, j + 1) * u) * v


def edge_(x, lo, hi):
    t = np.clip((x - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def drawn(name, make, data=False):
    """A picture worked out here once: make() gives rows from the bottom up, three numbers to a pixel."""
    img = bpy.data.images.get(name)
    if not img:
        a = make()
        img = bpy.data.images.new(name, a.shape[1], a.shape[0], is_data=data)
        img.pixels.foreach_set(np.concatenate([a, np.ones((*a.shape[:2], 1))], 2).astype(np.float32).ravel())
        img.update()
    return img


def first_light(n=1400):
    """A cover of our own, for looking at: a print in seven inks. The sun comes up between two hills, in rings like those of
    a record, and on each hill somebody has a lamp on."""
    y, x = np.mgrid[0:n, 0:n] / n
    grit = np.random.default_rng(5).random((n, n))
    mottle = 0.45 * rough_sea(n, 520, 1) + 0.25 * rough_sea(n, 110, 2) + 0.30 * rough_sea(n, 14, 3)
    paper = np.array([0.905, 0.865, 0.775]) * (1 - 0.03 * rough_sea(n, 300, 4)[..., None])
    a = paper.copy()

    def ink(where, tint, shy=0.10):
        """Ink rolled on with a screen: a little of the paper shows through, more where the screen was dry."""
        nonlocal a
        thin = 1 - shy * edge_(mottle + 0.35 * (grit - 0.5), 0.58, 0.92)
        k = (where * thin)[..., None]
        a = a * (1 - k) + np.array(tint) * k

    px = 1.6 / n
    sun = np.hypot(x - 0.5, y - 0.475)
    wob = 0.0014 * (rough_sea(n, 70, 8) - 0.5)
    ink(np.ones((n, n)), (0.305, 0.345, 0.375))  # slate, for the last of the night
    for i, (r, tint) in enumerate([(0.505, (0.420, 0.405, 0.415)), (0.425, (0.545, 0.450, 0.425)), (0.348, (0.705, 0.475, 0.385)),
        (0.277, (0.830, 0.550, 0.370)), (0.213, (0.900, 0.670, 0.430)), (0.157, (0.940, 0.785, 0.550))]):
        ink(edge_(r - sun + wob, -px, px), tint, 0.12)
    ink(edge_(0.108 - sun + wob, -px, px), (0.965, 0.915, 0.785), 0.05)
    ridge = lambda s, k: sum(np.sin(x * math.tau * f * k + s * f * 1.7) / f**1.25 for f in (1, 2, 3.1, 5.3, 9.7, 17.0))
    hills = [
        (0.375 + 0.016 * ridge(0.6, 1.1) + 0.07 * (2 * abs(x - 0.52)) ** 1.6, (0.545, 0.475, 0.455)),
        (0.300 + 0.020 * ridge(2.1, 0.8) + 0.16 * edge_(x, 0.62, 0.05) ** 1.5, (0.345, 0.385, 0.375)),
        (0.245 + 0.018 * ridge(4.0, 0.7) + 0.175 * edge_(x, 0.45, 1.05) ** 1.4, (0.275, 0.325, 0.255)),
        (0.150 + 0.014 * ridge(5.2, 0.9) + 0.03 * np.cos(x * 5.0), (0.150, 0.165, 0.150)),
    ]
    for i, (h, tint) in enumerate(hills):
        dy = (0.0012, -0.0010, 0.0009, 0.0)[i]  # no two screens ever lie quite right on one another
        ink(edge_(h + dy - y, -px, px), tint, 0.09)
        if i in (1, 2):
            lx = (0.205, 0.815)[i - 1]
            ly = np.interp(lx, x[0], h[0]) - 0.030
            ink(edge_(0.0062 - np.hypot(x - lx, y - ly), -px, px), (0.985, 0.875, 0.585), 0.0)
    return np.clip(a, 0, 1)


def handled(n=1400):
    """What the years do to a sleeve: how much of the print is rubbed off (red), where it has gone dull (green), and the
    ring that the record has pressed into it (blue)."""
    y, x = np.mgrid[0:n, 0:n] / n * 315.0
    grit = 0.45 * rough_sea(n, 620, 11) + 0.30 * rough_sea(n, 210, 12) + 0.25 * np.random.default_rng(13).random((n, n))
    slow = rough_sea(n, 9, 14)
    d = np.minimum(np.minimum(x, 315 - x), np.minimum(y, 315 - y))
    corner = np.hypot(np.minimum(x, 315 - x), np.minimum(y, 315 - y))
    rub = edge_(grit + (0.25 + 0.55 * slow) * np.exp(-d / 0.45) + 0.30 * np.exp(-d / 2.2) * edge_(slow, 0.35, 0.9) + 0.50 * np.exp(-corner / 3.0), 0.74, 1.0)
    r = np.hypot(x - 158.4, y - 155.6)
    arc = edge_(rough_sea(n, 6, 15), 0.30, 0.85)
    ring_ = np.exp(-(((r - 148.6) / 2.6) ** 2)) * arc
    rub = np.maximum(rub, 0.36 * edge_(grit + 0.30 * ring_ + 0.12 * rough_sea(n, 60, 16), 0.68, 1.0) * edge_(ring_, 0.05, 0.5))
    for k in range(9):  # where it was slid in beside others
        g = np.random.default_rng(40 + k)
        px, py, t, long = g.uniform(20, 295), g.uniform(20, 295), g.normal(1.5, 0.35), g.uniform(15, 70)
        u, v = (x - px) * math.cos(t) + (y - py) * math.sin(t), -(x - px) * math.sin(t) + (y - py) * math.cos(t)
        rub = np.maximum(rub, 0.30 * np.exp(-((v / 0.16) ** 2)) * edge_(long / 2 - abs(u), 0, 12) * edge_(grit, 0.45, 0.7))
    dull = np.clip(0.35 * slow + 0.5 * np.exp(-d / 9) + 0.4 * np.exp(-(((r - 148.6) / 4.0) ** 2)) * arc + 0.25 * grit, 0, 1)
    press = 0.55 + 0.38 * edge_(r, 151.5, 148.6) * np.clip(arc, 0, 1) - 0.2 * edge_(corner, 5, 0)
    return np.clip(np.stack([rub, dull, press], -1), 0, 1)


def behind(n=1000):
    """The back of the sleeve, once round from its open side to the front: pale board gone brown at its edges, a small sun,
    and the five songs as lines as long as they are."""
    v, p = np.mgrid[0:n, 0:n] / n
    x, y = p / 0.47 * 315.0, v * 315.0
    round_it = (p[0] / 0.47 * n).astype(int) % n  # (the picture goes twice round a square's width)
    sea = lambda cells, seed: rough_sea(n, cells, seed)[:, round_it]
    grit = 0.6 * sea(400, 21) + 0.4 * sea(130, 22)
    a = np.array([0.795, 0.735, 0.615]) * (0.95 + 0.07 * sea(8, 23) + 0.03 * grit)[..., None]
    d = np.minimum(np.minimum(x, 315 - x), np.minimum(y, 315 - y))
    r = np.hypot(x - 158, y - 156)
    brown = 0.30 * np.exp(-np.maximum(d, 0) / 7) + 0.16 * np.exp(-(((r - 149) / 2.5) ** 2)) * edge_(sea(6, 24), 0.2,
        0.8) + 0.35 * edge_(sea(80, 25), 0.93, 0.98)
    a = a * (1 - brown[..., None] * np.array([0.35, 0.50, 0.70]))
    line = np.zeros((n, n))
    s = np.hypot(x - 157.5, y - 206)
    for k in range(5):
        line = np.maximum(line, edge_(abs(s - 6 - 4.2 * k), 0.75, 0.35) * (y > 206))
    edges = [GROOVES[1], *GAPS, GROOVES[0]]
    for k, (q, w) in enumerate(zip(edges, edges[1:])):
        line = np.maximum(line, edge_(abs(y - 184 + 7.5 * k), 0.75, 0.35) * (abs(x - 157.5) < (q - w) * 1350))
    k = (line * (0.80 - 0.3 * grit))[..., None]
    a = a * (1 - k) + np.array([0.30, 0.31, 0.30]) * k
    spine = (edge_(p, 0.468, 0.472) * (1 - 0.75 * edge_(grit + 0.25 * np.exp(-abs(p - 0.472) / 0.004) + 0.25 * np.exp(-abs(p - 0.5285) / 0.004), 0.62,
        0.92)))[..., None]
    a = a * (1 - spine) + np.array([0.305, 0.345, 0.375]) * spine
    return np.clip(a, 0, 1)


def printed(m, img):
    n = m.new("ShaderNodeTexImage", image=img, extension="EXTEND")
    m.put(n.inputs[0], m.at("UV"))
    return S(m, n.outputs[0])


def covered(name, ours=bool(WORN)):
    """What carries the cover of the album: grey for the browser to paint on, or (for looking at) one of our own."""
    m = Mat(name)
    cover(m.nt)
    base = printed(m, drawn("first light", first_light)) if ours else (0.6, 0.6, 0.6)
    if name == "label":  # matt paper, pressed into the hot vinyl
        m.out(base=base, rough=0.72, spec=0.3)
        return m.mat
    w = printed(m, drawn("handled", handled, True))
    m.out(base=m.mix(w.part(0), base, (0.72, 0.685, 0.60)), rough=0.36 + 0.34 * w.part(1) + 0.2 * w.part(0), spec=0.42, height=(w.part(2), 0.00035))
    return m.mat


def board_back():
    m = Mat("card")
    p = printed(m, drawn("the back", behind))
    m.out(base=p, rough=0.68, spec=0.3)
    return m.mat


# ---- the parts -----------------------------------------------------------------------------------------------------------
def opening(x, z, w, h, r, mat_, deep=0.009, ease=0.0009):
    """The front board with a hole cut in it, and the walls of the hole. (For the back: turn it round.)"""
    lo, hi, far = FLOOR + 0.0014, DECK - 0.0014, WIDE / 2 - 0.003
    grow = lambda e: rounded(w + 2 * e, h + 2 * e, r + e, 7, x, z)
    hole = grow(ease)
    rings = [[(-far, lo), (far, lo), (far, hi), (-far, hi)], list(reversed(hole))]
    p = [q for ring_ in rings for q in ring_]
    v = [(a, -DEEP / 2, b) for a, b in p]
    f = []
    for a, b, c in tessellate_polygon([[Vector((*q, 0)) for q in ring_] for ring_ in rings]):
        if (Vector(v[b]) - Vector(v[a])).cross(Vector(v[c]) - Vector(v[a])).y > 0:
            b, c = c, b
        f.append((a, b, c))
    n = len(hole)
    for e, y in ((ease, 0.0), (ease * 0.3, ease * 0.3), (0.0, ease), (0.0, deep)):
        v += [(a, -DEEP / 2 + y, b) for a, b in grow(e)]
    at = 4 + n
    f += [(at + k * n + i, at + k * n + (i + 1) % n, at + (k + 1) * n + (i + 1) % n, at + (k + 1) * n + i) for k in range(3) for i in range(n)]
    return add("player.opening", v, f, mat_, True)


def cabinet(mat_):
    """Four boards of one plank, so that the grain runs round the front, mitred at the corners."""
    e, s = 0.0014, 4
    profile = [(BOARD, FLOOR), (e, FLOOR), (0, FLOOR + e), (0, DECK - e), (e * 0.3, DECK - e * 0.3), (e, DECK), (BOARD - 0.0006, DECK), (BOARD, DECK - 0.0006),
        (BOARD, DECK - 0.007)]
    v = [(x, y, z) for d, z in profile for x, y in rounded(WIDE - 2 * d, DEEP - 2 * d, max(0.003 - d, 0.0002), s)]
    n = 4 * (s + 1)
    open_ = {(2, n - 1), (2, 2 * (s + 1) - 1)}  # the front and the back are cut out, and come from opening()
    f = [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for k in range(len(profile) - 1) for i in range(n) if (k, i) not in open_]
    shell = add("player.cabinet", v, f, mat_, True)
    front = opening(*GRILLE[:2], *GRILLE[2:], 0.011, mat_)
    back = moved(opening(0, 0.0555, 0.37, 0.060, 0.004, mat_), turn=about("Z", math.pi))

    def rule(co, no, mid):
        # which board: the one whose edge is nearest
        near = min((mid.y + DEEP / 2, 0), (WIDE / 2 - mid.x, 1), (DEEP / 2 - mid.y, 2), (mid.x + WIDE / 2, 3))[1]
        go = (co.x, WIDE / 2 + co.y + DEEP / 2, WIDE / 2 + DEEP + WIDE / 2 - co.x, -WIDE / 2 - co.y - DEEP / 2)[near]
        deep = (co.y + DEEP / 2, WIDE / 2 - co.x, DEEP / 2 - co.y, co.x + WIDE / 2)[near]
        if abs(no.z) > 0.7:
            return go, co.z + (deep if no.z > 0 else -deep)
        return go + (deep if mid.z < DECK - 0.003 else 0), co.z + deep

    return crisp(grain(together("player.cabinet", [shell, front, back]), rule))


def front_things(m):
    """What is in the front: the cloth behind its brass bead, two knobs, and a drop of amber for a lamp."""
    x, z, w, h = GRILLE
    y = -DEEP / 2

    def cloth_at(u, v):
        a, b = x + (u - 0.5) * (w + 0.004), z + (v - 0.5) * (h + 0.004)
        # it is stretched over a board, and sinks a little where the speaker is
        d = math.hypot((a - (x - 0.062)) / 0.058, (b - z) / 0.026)
        sink = 0.0011 * max(0.0, 1 - d**4) + 0.0004 * math.sin(u * 21) * v
        return a, y + 0.0052 + sink, b

    out = [sheet("player.cloth", cloth_at, 40, 10, m["cloth"])]
    line = [(a, y + 0.0034, b) for a, b in rounded(w - 0.0016, h - 0.0016, 0.0102, 7, x, z)]
    out.append(tube("player.bead", line, 0.00125, m["brass"], 10, closed=True))
    for i, at in enumerate(KNOBS):
        turn = math.radians((-52, 18)[i])
        plate = lathed("player.rose", [(0, 0), (0.0172, 0), (0.0172, 0.0009), (0.0160, 0.0012), (0, 0.0012)], m["brass"], 40, 0.0002)
        knob = lathed("player.knob", [(0, 0.0012), (0.0132, 0.0012), (0.0132, 0.0032), (0.0119, 0.0040), (0.0119, 0.0142), (0.0107, 0.0153), (0.0055, 0.0157),
            (0, 0.0158)], m["knob"], r=0.0005, knurl=(0.0045, 0.0139, 38, 0.0008))
        mark = moved(ticks("player.mark", [(0, -0.0026, math.pi / 2)], m["ink"], 0.0046, 0.0010, 0.00008), (0, 0.0086, 0.01549), about("X", -0.077))
        for o in (knob, mark):
            moved(o, turn=about("Z", turn))
        for o in (plate, knob, mark):
            out.append(moved(o, (at, y, KNOB_Z), OUT_FRONT))
        marks = [(0.0186 * math.cos(a), 0.0186 * math.sin(a), a) for a in (math.radians(-45 + 270 * k / 8) for k in range(9))]
        out.append(moved(ticks("player.scale", marks, m["ivory"], 0.0017, 0.0004, 0.00005), (at, y, KNOB_Z), OUT_FRONT))
    lamp = ((KNOBS[0] + KNOBS[1]) / 2, y, 0.0805)
    out.append(moved(lathed("player.jewel ring", [(0, 0), (0.0042, 0), (0.0042, 0.0010), (0.0034, 0.0018), (0.0028, 0.0018), (0.0027, 0.0010)], m["brass"], 32,
        0.0003), lamp, OUT_FRONT))
    out.append(moved(lathed("player.jewel", [(0.0029, 0.0008), (0.0026, 0.0018), (0.0018, 0.0025), (0.0008, 0.0029), (0, 0.0030)], m["amber"], 24, 0.0002),
        lamp, OUT_FRONT))
    return out


def back_things(m):
    """The board that closes the back, with four screws, and the lead: it comes out, lies in a bend and goes away under it."""
    y = DEEP / 2
    out = [box("player.back", -0.19, 0.19, y - 0.0062, y - 0.0032, 0.022, 0.089, m["board"])]
    moved(out[0], out[0].location)
    out[0].location = (0, 0, 0)
    for x in (-0.176, 0.176):
        for z in (0.031, 0.080):
            s = lathed("player.screw", [(0, 0), (0.0029, 0), (0.0029, 0.0004), (0.0018, 0.0012), (0, 0.0014)], m["brass"], 14, 0.0002)
            out.append(moved(s, (x, y - 0.0033, z), BACKWARD))
    out.append(moved(lathed("player.grommet", [(0, 0), (0.0062, 0), (0.0062, 0.0018), (0.0044, 0.0036), (0, 0.0036)], m["rubber"], 18, 0.0006),
        (0.146, y - 0.0033, 0.040), BACKWARD))
    r = 0.0026
    way = curve([(0.146, y - 0.004, 0.040), (0.146, y + 0.007, 0.0385), (0.143, y + 0.0165, 0.026), (0.134, y + 0.022, 0.009), (0.112, y + 0.027, r),
        (0.070, y + 0.032, r), (0.028, y + 0.024, r), (0.012, y - 0.002, r), (0.020, y - 0.05, r), (0.05, y - 0.09, r)], fine=6)
    way = [Vector((q.x, q.y, max(q.z, r))) for q in way]
    lead = tube("player.lead", way, r, m["braid"], 10)
    lay = lead.data.uv_layers.new(name="grain")
    for a, b in zip(lay.data, lead.data.uv_layers[0].data):
        a.uv = b.uv
    lead.data.uv_layers.active_index = 0
    return out + [lead]


def sway(t):
    """The line the tube of the arm follows, seen from the pivot, from 0 (there) to 1 (at the headshell): it leans out and
    comes back in, so that the headshell lies along the groove."""
    d = Vector((-math.sin(OFFSET), -math.cos(OFFSET), 0))
    p = [Vector((0, -0.030, 0)), Vector((0, -0.108, 0)), Vector((0, -REACH, 0)) - d * 0.104, Vector((0, -REACH, 0)) - d * 0.042]
    s = 1 - t
    return p[0] * s**3 + 3 * p[1] * s * s * t + 3 * p[2] * s * t * t + p[3] * t**3


def deck_things(m):
    """What stands on the deck and stays there: the foot of the arm, its rest, its lever, a switch and a middle for singles."""
    inset = BOARD + 0.0005
    out = [
        slab("player.well", rounded(WIDE - 2 * BOARD + 0.002, DEEP - 2 * BOARD + 0.002, 0.001, 2), DECK - 0.0062, DECK - 0.0050, m["rubber"], 0),
        slab("player.deck", rounded(WIDE - 2 * inset, DEEP - 2 * inset, 0.0042, 8), DECK - 0.0048, DECK - 0.0004, m["enamel"], 0.0009, 3),
        slab("player.floor", rounded(WIDE - 0.004, DEEP - 0.004, 0.002, 2), FLOOR + 0.0006, FLOOR + 0.003, m["board"], 0),
    ]
    on = DECK - 0.0004
    for x in (-1, 1):
        for y in (-1, 1):
            f = lathed("player.foot", [(0, 0), (0.0125, 0), (0.0150, 0.0030), (0.0155, 0.0135), (0, 0.0135)], m["rubber"], 20, 0.0012)
            out.append(moved(f, (x * (WIDE / 2 - 0.042), y * (DEEP / 2 - 0.042), 0)))
    out.append(moved(lathed("player.spindle", [(0.0036, 0), (0.0036, 0.0265), (0.0033, 0.0290), (0.0022, 0.0308), (0, 0.0314)], m["steel"], 28, 0.0005), SPINDLE))

    # the arm's foot
    px, py = PIVOT[:2]
    h = PIVOT[2] - on
    out.append(moved(lathed("player.base", [(0, 0), (0.0245, 0), (0.0245, 0.0030), (0.0232, 0.0044), (0.0150, 0.0050), (0.0125, 0.0072), (0.0118, 0.0110),
        (0.0118, h - 0.0165), (0.0130, h - 0.0155), (0.0130, h - 0.0137), (0, h - 0.0137)], m["steel"], 40, 0.0005), (px, py, on)))
    for k in range(3):
        a = math.radians(80 + 120 * k)
        out.append(moved(lathed("player.screw", [(0, 0), (0.0021, 0), (0.0021, 0.0006), (0.0012, 0.0012), (0, 0.0013)], m["brass"], 16, 0.0002),
            (px + 0.0195 * math.cos(a), py + 0.0195 * math.sin(a), on + 0.0046)))
    # the little wheel that keeps the arm from being drawn inward, with its scale
    wheel = (px + 0.0325, py + 0.0290, on)
    out.append(moved(lathed("player.wheel", [(0, 0), (0.0078, 0), (0.0078, 0.0048), (0.0070, 0.0056), (0, 0.0056)], m["steel"], r=0.0003,
        knurl=(0.0006, 0.0050, 26, 0.0004)), wheel))
    out.append(moved(ticks("player.wheel scale", [(0.0088 * math.cos(a), 0.0088 * math.sin(a), a) for a in (math.radians(150 + 22 * k) for k in range(8))],
        m["ink"], 0.0016, 0.0003), wheel))
    out.append(moved(ticks("player.wheel mark", [(-0.0030, -0.0011, math.radians(200))], m["ink"], 0.0034, 0.0006), (wheel[0], wheel[1], on + 0.0056)))

    # the lever, and the wire it lifts the arm with
    low = -0.0042 - 0.0011 - 0.0009
    cue = Vector((px + 0.0315, py - 0.0060, 0))
    out.append(moved(lathed("player.lift", [(0, 0), (0.0062, 0), (0.0062, 0.0020), (0.0042, 0.0032), (0.0042, h + low - 0.0050), (0.0047, h + low - 0.0044),
        (0.0047, h + low + 0.0012), (0, h + low + 0.0018)], m["steel"], 20, 0.0004), (cue.x, cue.y, on)))
    bow = [Vector((px + 0.0335 * math.cos(a), py + 0.0335 * math.sin(a), PIVOT[2] + low)) for a in (math.radians(-154 + 142 * k / 20) for k in range(21))]
    out.append(tube("player.wire", bow, 0.0011, m["steel"], 8))
    grip = [Vector((cue.x, cue.y, on + 0.0165)), Vector((cue.x + 0.0052, cue.y - 0.0110, on + 0.0168)), Vector((cue.x + 0.0068, cue.y - 0.0250, on + 0.0190)),
        Vector((cue.x + 0.0070, cue.y - 0.0380, on + 0.0225))]
    out.append(tube("player.lever", curve(grip, fine=6), 0.0013, m["steel"], 10))
    d = (grip[-1] - grip[-2]).normalized()
    out.append(moved(lathed("player.grip", [(0, 0), (0.0016, 0), (0.0028, 0.0040), (0.0029, 0.0090), (0.0021, 0.0112), (0, 0.0116)], m["ivory"], 20, 0.0008),
        grip[-1] - d * 0.002, d.to_track_quat("Z", "Y").to_matrix()))

    # the rest, a hook of brass on a post beside the platter, open toward the record
    rest = about("Z", arm_turn(None))
    t = 0.40
    at, way = Vector(PIVOT) + rest @ sway(t), (rest @ (sway(t + 0.01) - sway(t))).normalized()
    side = way.cross(Vector((0, 0, 1)))
    side = side if side.x > 0 else -side  # away from the record
    arc = lambda r, a0, a1, n: [(r * math.cos(math.radians(a0 + (a1 - a0) * k / n)), r * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]
    hook = arc(0.0062, -168, 35, 26) + [(0.0081, 0.0092), (0.0069, 0.0098)] + arc(0.0047, 40, -168, 24)
    turn = mathutils.Matrix((side, Vector((0, 0, 1)), side.cross(Vector((0, 0, 1))))).transposed()
    out.append(moved(slab("player.hook", hook, -0.0032, 0.0032, m["brass"], 0.0003, 2), at, turn))
    out.append(moved(lathed("player.post", [(0, 0), (0.0068, 0), (0.0068, 0.0018), (0.0036, 0.0030), (0.0027, 0.0060), (0.0027, h - 0.0062), (0, h - 0.0058)],
        m["brass"], 20, 0.0005), (at.x, at.y, on)))

    # the switch, and the middle for singles
    s = (0.160, -0.128, on)
    out.append(moved(lathed("player.switch", [(0, 0), (0.0110, 0), (0.0110, 0.0072), (0.0100, 0.0084), (0, 0.0084)], m["brass"], r=0.0004,
        knurl=(0.0008, 0.0074, 36, 0.0006)), s))
    out.append(moved(ticks("player.switch mark", [(0.0040 * math.cos(-1.71), 0.0040 * math.sin(-1.71), -1.71)], m["ink"], 0.0055, 0.0009),
        (s[0], s[1], on + 0.0084)))
    out.append(moved(ticks("player.switch scale", [(0.0132 * math.cos(a), 0.0132 * math.sin(a), a) for a in (math.radians(k) for k in (-126, -98, -70))],
        m["ink"], 0.0026, 0.0005), s))
    out.append(moved(lathed("player.middle", [(0.0038, 0.0002), (0.0186, 0.0002), (0.0191, 0.0010), (0.0191, 0.0032), (0.0172, 0.0050), (0.0080, 0.0066),
        (0.0046, 0.0066), (0.0038, 0.0058), (0.0038, 0.0002)], m["aluminium"], 40, 0.0005), (0.158, -0.056, on)))
    return out


def arm(m):
    """The arm, pointing along -y from its pivot: a swan of satin steel in a yoke, with an ivory cartridge."""
    line = [Vector((0, 0.004, 0)), Vector((0, -0.012, 0))] + [sway(k / 20) for k in range(21)]
    out = [
        tube("arm", line, 0.0042, m["steel"], 16),
        slab("arm.block", rounded(0.0185, 0.0215, 0.0030, 5), -0.0068, 0.0068, m["steel"], 0.0010, 3),
        lathed("arm.turret", [(0, -0.0137), (0.0118, -0.0137), (0.0118, -0.0112), (0, -0.0112)], m["steel"], 48),
        slab("arm.yoke", rounded(0.0370, 0.0150, 0.0025, 5), -0.0114, -0.0088, m["steel"], 0.0006, 2),
        tube("arm.stub", [(0, 0.008, 0), (0, 0.0585, 0)], 0.0031, m["steel"], 12),
        moved(lathed("arm.collar", [(0, 0), (0.0052, 0), (0.0056, 0.0010), (0.0056, 0.0052), (0.0044, 0.0060), (0, 0.0060)], m["brass"], 24, 0.0003),
            (0, -0.0290, 0), about("X", math.pi / 2)),
    ]
    upright = eased([(-0.0072, -0.0100), (0.0072, -0.0100), (0.0056, 0.0040), (0.0036, 0.0078), (-0.0036, 0.0078), (-0.0056, 0.0040)], 0.0022, 4, True)
    onto_x = mathutils.Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0)))  # an outline in (y, z), standing across x
    for s in (-1, 1):
        x = s * 0.0156
        out.append(moved(slab("arm.cheek", upright, -0.0015, 0.0015, m["steel"], 0.0005, 2), (x, 0, 0), onto_x))
        pin = lathed("arm.pin", [(0, -0.0050), (0.0021, -0.0016), (0.0021, 0.0014), (0.0036, 0.0014), (0.0036, 0.0032), (0.0024, 0.0036), (0.0022, 0.0052),
            (0, 0.0054)], m["brass"], 14, 0.0002)
        out.append(moved(pin, (x, 0, 0), about("Y", s * math.pi / 2)))
    # the weight at the back, which screws along the stub, and the ring that says how far
    out.append(moved(lathed("arm.weight", [(0, 0), (0.0148, 0), (0.0162, 0.0012), (0.0162, 0.0090), (0.0154, 0.0097), (0.0154, 0.0113), (0.0162, 0.0120),
        (0.0162, 0.0225), (0.0140, 0.0248), (0.0070, 0.0248), (0.0062, 0.0236), (0, 0.0236)], m["brass"], r=0.0006, knurl=(0.0126, 0.0222, 36, 0.0006)),
        (0, 0.0290, 0), BACKWARD))
    out.append(moved(lathed("arm.dial", [(0, 0), (0.0112, 0), (0.0128, 0.0050), (0, 0.0050)], m["ivory"], 40, 0.0003), (0, 0.0236, 0), BACKWARD))
    marks = []
    for k in range(24):
        a, long = 2 * math.pi * k / 24, 0.0030 if k % 4 == 0 else 0.0018
        o = ticks("arm.mark", [(0, -0.0008 - long, math.pi / 2)], m["ink"], long, 0.00042, 0.00006)
        # on the slope of the dial, which looks a little forward
        moved(o, (0, 0, 0.01279), about("X", math.radians(17.7)))
        marks.append(moved(o, (0, 0.0286, 0), about("Y", a)))
    out += marks
    head = headshell(m)
    k = mathutils.Matrix.Translation((0, -REACH, TOP - PIVOT[2])) @ mathutils.Matrix.Rotation(-OFFSET, 4, "Z")
    for o in head:
        o.data.transform(k)
    return together("arm", out + head)


def headshell(m):
    """The headshell and its cartridge, seen from the tip of the needle, which is the origin. It points along -y."""
    shape = eased([(-0.0046, 0.0370), (-0.0088, 0.0230), (-0.0090, -0.0050), (-0.0060, -0.0078), (0.0060, -0.0078), (0.0090, -0.0050), (0.0088, 0.0230),
        (0.0046, 0.0370)], 0.0040, 5, True)
    slots = [rounded(0.0028, 0.0130, 0.00135, 5, s * 0.00635, 0.0085) for s in (-1, 1)]
    z = 0.0170
    out = [
        holed("head.plate", [tuple(q) for q in shape], slots, z, z + 0.0021, m["black"]),
        moved(lathed("head.neck", [(0, 0), (0.0016, 0.0004), (0.0031, 0.0020), (0.0041, 0.0050), (0.0046, 0.0090), (0.0046, 0.0150), (0, 0.0150)], m["black"],
            24, 0.0012), (0, 0.0262, 0.0180), BACKWARD),
        moved(lathed("head.nut", [(0, 0), (0.0062, 0), (0.0062, 0.0072), (0.0050, 0.0080), (0, 0.0080)], m["steel"], r=0.0004,
            knurl=(0.0008, 0.0066, 24, 0.0005)), (0, 0.0398, 0.0180), BACKWARD),
        # the body of the cartridge, and the holder of the needle that pulls out of it
        slab("head.body", rounded(0.0162, 0.0205, 0.0016, 4, 0, 0.0085), 0.0082, z, m["ivory"], 0.0007, 3),
        slab("head.holder", rounded(0.0104, 0.0165, 0.0014, 4, 0, 0.0062), 0.0043, 0.0083, m["rust"], 0.0008, 3),
        tube("head.cantilever", [(0, 0.0068, 0.0046), (0, 0.0001, 0.00085)], 0.00034, m["satin"], 10),
        lathe("head.needle", [(0.0, 0.0), (0.00008, 0.00006), (0.00026, 0.0006), (0.00026, 0.0011), (0, 0.0011)], m["ink"], 10),
        strip("head.lift", curve([(0.0040, 0.0016, z + 0.0004), (0.0110, 0.0012, z + 0.0004), (0.0165, 0.0004, z + 0.0014), (0.0212, -0.0010, z + 0.0046),
            (0.0232, -0.0018, z + 0.0084)], fine=5), 0.0046, 0.0008, m["steel"]),
    ]
    for s in (-1, 1):
        out.append(moved(lathed("head.screw", [(0, 0), (0.0023, 0), (0.0023, 0.0011), (0.0017, 0.0015), (0, 0.0015)], m["brass"], 20, 0.0002),
            (s * 0.00635, 0.0085, z + 0.0021)))
        out.append(moved(ticks("head.slot", [(-0.0019, 0, 0)], m["ink"], 0.0038, 0.0005), (s * 0.00635, 0.0085, z + 0.00362), about("Z", 0.5 + s)))
    for i, k in enumerate(("rust", "white", "moss", "slate")):  # four fine wires, each its own colour
        x = (i - 1.5) * 0.0031
        out.append(tube("head.wire", curve([(x, 0.0180, 0.0112 + 0.0012 * (i % 2)), (x * 1.2, 0.0235, 0.0108 + 0.0015 * (i % 2)),
            (x * 0.9, 0.0290, 0.0128 + 0.0007 * i), (x * 0.4, 0.0340, 0.0165)], fine=5), 0.00042, m[k], 6))
    return out


def disc(m):
    """The record: thin where the music is, thicker at its lip and under its label, and not perfectly flat."""
    top = TOP - DECK
    profile = [(0.0, top - 0.0022), (0.1478, top - 0.0022), (0.1492, top - 0.0022), (0.1502, top - 0.0016), (RECORD_R, top - 0.0009), (0.1502, top - 0.0001),
        (0.1493, top + 0.00038), (0.1482, top + 0.00034), (0.1470, top + 0.00002), (0.1455, top), (0.1040, top), (0.0540, top), (0.0522, top + 0.0002),
        (0.0506, top + 0.00022), (LABEL_R, top + 0.00006), (0.0490, top - 0.0001), (0.0, top - 0.0001)]
    o = lathe("record", profile, m["vinyl"], 144)
    crisp(o)
    return o


def warp(o):
    """A record that has once stood in the sun. (The needle rides over it.)"""
    for v in o.data.vertices:
        r = v.co.xy.length / RECORD_R
        v.co.z += 0.00022 * r * r * math.cos(2 * math.atan2(v.co.y, v.co.x) + 0.7)
    return o


def label_():
    top = TOP - DECK
    dip = lambda r: 0.00028 - 0.00022 * math.exp(-(((r - 0.0365) / 0.0009) ** 2)) - 0.0002 * edge_(np.float64(r), 0.0492, 0.05)
    rs = [0.00365, 0.0042, 0.0340, 0.0355, 0.0365, 0.0375, 0.0390, 0.0485, 0.0494, LABEL_R]

    def at(u, v):
        r, a = rs[round(v * (len(rs) - 1))], 2 * math.pi * u
        return r * math.cos(a), r * math.sin(a), top + float(dip(r))

    o = sheet("label", at, 60, len(rs) - 1, covered("label"))
    me = o.data
    for l in me.loops:
        c = me.vertices[l.vertex_index].co
        me.uv_layers[0].data[l.index].uv = (0.5 + c.x / (2 * LABEL_R), 0.5 + c.y / (2 * LABEL_R))
    me.flip_normals()  # (round and outward faces down)
    return o


# ---- the sleeve ----------------------------------------------------------------------------------------------------------
def lies(u, v):
    """How far the middle of the sleeve is out of true at a place on it, and how thick it is there."""
    out = -0.0042 * math.sin(math.pi * u) * (0.12 + 0.88 * v) + 0.0050 * (u - 0.5) * (v - 0.3) * v
    out += 0.0030 * (max(0.0, u + v - 1.72) / 0.28) ** 2  # one corner has been bent, and pressed flat again
    thick = 0.0012 + 0.0026 * u * u * math.sin(math.pi * v) ** 0.7
    return out, thick


def sleeve(m):
    """The sleeve of the record that is on, leaning back in a small walnut foot. The record is out, so it
    gapes a little at its open side, and the paper inside looks out."""
    s = SLEEVE / 2
    up = mathutils.Matrix.Translation((0, 0, 0.008)) @ mathutils.Matrix.Rotation(-SLEEVE_LEAN, 4, "X")
    spine = 0.030

    def card(p, v):
        """Once round it: from the open side along the back, about the spine, and along the front."""
        u = max(0.0, (abs(p - 0.5) - spine) / (0.5 - spine))
        out, thick = lies(u, v)
        a = math.pi / 2 * max(-1.0, min(1.0, (0.5 - p) / spine))
        return -s + 2 * s * u - 0.5 * thick * math.cos(a) * (u == 0), out + 0.5 * thick * math.sin(a), 2 * s * v

    back = sheet("sleeve card", card, 50, 12, m["card"])
    k = back.modifiers.new("thick", "SOLIDIFY")
    k.thickness, k.offset = 0.0004, -1.0
    def inside(u, v):
        x, z = 0.02 + (2 * s - 0.0165) * u, 0.004 + (2 * s - 0.0075) * v
        return x - s, lies(min(1.0, x / (2 * s)), z / (2 * s))[0], z

    inner = sheet("sleeve paper", inside, 14, 14, m["paper"])
    k = inner.modifiers.new("thick", "SOLIDIFY")
    k.thickness, k.offset = 0.0002, 0.0

    def face(u, v):
        out, thick = lies(u, v)
        return -s + 2 * s * u, out - thick / 2 - 0.00016, 2 * s * v

    front = sheet("sleeve", face, 18, 18, covered("sleeve"))
    for o in (back, inner, front):
        o.data.transform(up)

    # the foot: a rail with a slanting groove, and two arms behind it that carry the weight
    onto_x = mathutils.Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0)))
    lean = math.tan(SLEEVE_LEAN)
    rail = eased([(-0.0150, 0), (0.0260, 0), (0.0260, 0.0165), (0.0125, 0.0200), (0.0046, 0.0066), (-0.0022, 0.0078), (0.0024, 0.0200), (-0.0100, 0.0200),
        (-0.0150, 0.0150)], 0.0016, 4, True)
    foot = [grain(moved(slab("foot.rail", rail, -0.082, 0.082, m["wood"], 0.0012, 3), turn=onto_x), along(0, 0.31))]
    by_ = lambda z, off: (z - 0.008) * lean + off
    limb = [(0.0240, 0.0), (0.1060, 0.0)] + curve([(0.1060, 0.0062), (0.0820, 0.0086), (0.0600, 0.0160), (0.0510, 0.0360), (0.0465, 0.0760)], fine=6)
    limb += [(by_(0.0790, 0.0075), 0.0790), (by_(0.0785, 0.0030), 0.0785), (by_(0.0765, 0.0012), 0.0765), (by_(0.0300, 0.0012), 0.0300), (0.0240, 0.0150)]
    for i, x in enumerate((-0.052, 0.052)):
        foot.append(grain(moved(slab("foot.arm", [tuple(q)[:2] for q in limb], -0.0055, 0.0055, m["wood"], 0.0011, 3), (x, 0, 0), onto_x), along(1, 0.12 + 0.2 * i)))
    foot = together("sleeve foot", foot)
    for o in (foot, back, inner, front):
        o.location = (*SLEEVE_AT, 0)
    return [foot, back, inner, front]


def record_player(turn=0, who=None, play=None):
    """`play` (0 at the edge of the record … 1 at its label) puts the needle there, for looking at. As it is built, the arm rests."""
    m = {
        "walnut": figured(move=(0.05, 0.690, 0), mitres=True),
        "enamel": enamel(), "cloth": grille_cloth(), "brass": brass("player brass", 0.55, 0.17), "knob": brass("knob brass", 0.15, 0.19),
            "steel": steel("player steel", 0.20),
        "satin": steel("player satin", 0.34, (0.70, 0.69, 0.67)), "aluminium": turned_metal("turned aluminium"), "rubber": dark("player rubber", rough=0.6),
            "black": dark("black enamel", (0.020, 0.020, 0.021), 0.30),
        "ink": plain("engraving", INK, 0.6), "ivory": ivory(), "rust": ivory("rust bakelite", RUST), "white": plain("white wire", (0.6, 0.57, 0.5)),
        "moss": plain("green wire", (0.10, 0.17, 0.07)), "slate": plain("blue wire", (0.05, 0.09, 0.16)),
            "amber": plain("amber", (0.62, 0.19, 0.022), 0.08, coat=0.6),
        "board": hardboard(), "braid": braid(), "vinyl": vinyl(),
    }
    base = [cabinet(m["walnut"]), together("player.deck", deck_things(m)), together("player.front", front_things(m)), together("player.rear", back_things(m))]

    top = TOP - DECK
    rim = lathed("platter", [(0.1, 0.0030), (0.1512, 0.0028), (0.1512, 0.0125), (0.1488, 0.0150), (0.1460, 0.0155), (0.12, 0.0155)], strobe(), 144, 0.0006)
    mat_ = lathed("player.mat", [(0.1465, 0.0154), (0.1465, top - 0.0022), (0.0, top - 0.0022)], felt(), 96, 0.0004)
    platter = together("platter", [rim, mat_])
    record, label = warp(disc(m)), warp(label_())
    for o in (platter, record, label):
        o.location = SPINDLE

    a = arm(m)
    rest = arm_turn(None)
    a.data.transform(mathutils.Matrix.Rotation(rest, 4, "Z"))
    a.location = PIVOT
    a["edge"], a["end"], a["lift"] = arm_turn(0) - rest, arm_turn(1) - rest, ARM_UP
    if play is not None:
        a.rotation_euler = (0, 0, arm_turn(play) - rest)
    return base + [platter, record, label, a]


def record_sleeve(turn=0, who=None):
    return sleeve({"wood": figured("foot walnut", 0.9, (0.3, 0.13, 0)), "card": board_back(), "paper": plain("inner sleeve", (0.68, 0.63, 0.53), 0.85, spec=0.2)})
