# Lamps, on the table and on the wall. Where their light comes from is in BULB, in things.py: the light sits inside the
# bulb there, so a bulb (and the glass of the globe) lets the rays that ask for the light pass. Shades are two skins with
# a hair of air between them, as cloth over a frame has two faces, and each lets a little through.
from kinds.stuff import *  # noqa: F403 (and forms, craft, Mat)
from nodes import S

LINEN, PAPER = (0.74, 0.665, 0.545), (0.82, 0.76, 0.655)
LAMP_AT, GLOBE_AT, SCONCE_AT = 0.285, 0.177, 0.105  # how high the light is in each, the same as BULB in things.py


# ---- what lamps are made of
def clear_to_light(m, tint):
    """Rays that go looking for the light pass through, in this colour; everything else sees the surface."""
    out = m.nt.nodes["Material Output"].inputs[0]
    was = out.links[0].from_socket
    path = m.new("ShaderNodeLightPath")
    clear = m.new("ShaderNodeBsdfTransparent")
    m.put(clear.inputs[0], tint)
    x = m.new("ShaderNodeMixShader")
    m.nt.links.new(path.outputs["Is Shadow Ray"], x.inputs[0])
    m.nt.links.new(was, x.inputs[1])
    m.nt.links.new(clear.outputs[0], x.inputs[2])
    m.nt.links.new(x.outputs[0], out)
    return m.mat


def poured(mat, over, under, z, seed=0.0):
    """A second glaze poured over the first from the top, `z` metres up: thin at its edge, where the
    iron from below burns through, with a lip where it stopped. The specks of the clay come through both."""
    m = Mat.__new__(Mat)
    m.mat, m.nt, m.b = mat, mat.node_tree, mat.node_tree.nodes["Principled BSDF"]
    base, normal = (S(m, m.b.inputs[k].links[0].from_socket) for k in ("Base Color", "Normal"))
    o = m.at()
    # dipped a little askew, so the line leans; and in three places it sagged a little in the kiln
    wavy = m.noise(m.at(scale=(1, 1, 0.05), move=(seed, 0, 0)), 9, 0)
    round_ = m.sum("ARCTAN2", o.part(0), o.part(1) * -1.0)  # 0 in front, more to the right
    line = o.part(2) + (wavy - 0.5) * 0.016 + o.part(0) * 0.05 + (m.noise(o, 150, 2) - 0.5) * 0.0010
    for middle_, half, long in ((-0.60, 0.55, 0.0080), (1.1, 0.40, 0.0050), (2.5, 0.60, 0.0090)):
        far = (round_ - middle_) / half
        line = line + m.sum("MAXIMUM", 1.0 - far * far, 0.0) ** 2.0 * long
    on = m.step(line, z - 0.0010, z + 0.0016)
    thin = on * m.step(line, z + 0.009, z + 0.001)
    lip = on * m.step(line, z + 0.0040, z + 0.0005)
    streak = m.noise(m.at(scale=(1, 1, 0.10)), 85, 4, 0.6)
    iron = m.step(m.grey(base) / (0.21 * under[0] + 0.72 * under[1] + 0.07 * under[2]), 0.82, 0.50)
    white = m.mix(iron * 0.8, base * tuple(a / b for a, b in zip(over, under)), base)
    rusty = m.mix(streak, tuple(0.75 * a for a in CLAY), tuple(0.62 * a + 0.38 * b for a, b in zip(over, CLAY)))
    colour = m.mix(on, base, m.mix(thin * m.step(streak, 0.25, 0.70, 0.35, 1.0), white, rusty))
    m.put(m.b.inputs["Base Color"], colour)
    rings = m.noise(m.at(scale=(0.06, 0.06, 1)), 95, 2)  # the fingers that drew it up are still in it
    m.put(m.b.inputs["Normal"], m.bump(rings, 0.0013, m.bump(on + lip * 0.6, 0.0005, normal)))
    return mat


def dusty(m, colour, how=0.35):
    """Dust lies on whatever looks up."""
    up = m.step(m.facing().part(2), 0.45, 0.95) * m.step(m.noise(m.at(), 55, 5, 0.7), 0.30, 0.62)
    return m.mix(up * how, colour, (0.47, 0.44, 0.40))


def stitches(m, across, along, at, long=0.0034, gap=0.0011, wide=0.00042):
    """A row of stitches: 1 on the thread, and 1 on the holes at the ends of each. `across` and `along` in metres."""
    beat = m.sum("FRACT", along / (long + gap)) * (long + gap)
    near = m.step(m.sum("ABSOLUTE", across - at), wide, wide * 0.45)
    thread = near * m.step(beat, 0.0, 0.0005) * m.step(beat, long, long - 0.0005)
    hole = m.step(m.sum("ABSOLUTE", across - at), wide * 1.3, wide * 0.6) * m.step(beat, long - 0.0002, long + 0.0002)
    return thread, hole


def linen(name, tint=LINEN, share=0.20, size=0.40, seam=False, sewn=None, lit=LAMP_AT):
    """The cloth of a shade, laid out in metres in its UV map. Against the light the thick threads are the dark ones.
    `seam`: where its ends overlap, at the back. `sewn`: how far across a hem its stitches run, in metres.
    `lit`: how high the bulb is."""
    m = Mat(name, SHINES)
    p = m.at("UV", scale=1.0 / size)
    thick = m.grey(m.scan("rough_linen", "Displacement", p, box=False))
    colour = m.toned(m.scan("rough_linen", at=p, box=False), tint, 1.1)
    o = m.at()
    old = m.noise(o, 11, 4, 0.6)
    colour = m.mix(1.0, colour, m.mix(old, (0.93, 0.92, 0.90), (1.05, 1.05, 1.05)), "MULTIPLY")
    dark_ = m.step(thick, 0.30, 0.85)
    colour = m.mix(dark_ * 0.45, colour, tuple(c * 0.78 for c in tint))
    height = [(thick, 0.00035), (m.noise(o, 23, 3), 0.0006)]
    shade = 1.15 - 0.50 * dark_
    if seam:
        x, y = o.part(0), o.part(1)
        edge = m.step(x + 0.0006 * m.noise(o, 90, 2), 0.0046, 0.0040)
        lap = edge * m.step(x, -0.0052, -0.0046) * m.step(y, 0.0, 0.01)
        thread, hole = stitches(m, x, o.part(2), 0.0024)
        thread, hole = thread * m.step(y, 0.0, 0.01), hole * m.step(y, 0.0, 0.01)
        colour = m.mix(lap * 0.10, colour, tuple(c * 0.7 for c in tint))
        shade = shade * (1.0 - 0.42 * lap)
        height.append((edge * m.step(y, 0.0, 0.01), 0.0006))
    if sewn is not None:
        uv = m.at("UV")
        thread, hole = stitches(m, uv.part(1), uv.part(0), sewn)
        pull = m.step(m.sum("ABSOLUTE", uv.part(1) - sewn), 0.0016, 0.0)
        height.append((1.0 - pull, 0.0004))
    if seam or sewn is not None:
        colour = m.mix(thread * 0.8, colour, (0.80, 0.74, 0.63))
        colour = m.mix(hole * 0.65, colour, (0.16, 0.12, 0.08))
        height.append((thread, 0.0004))
    colour = dusty(m, colour)
    m.out(base=colour, rough=0.92, spec=0.15, height=height)
    # it is brightest beside the bulb, and yellower toward its ends
    z = o.part(2)
    near = m.step(z, lit - 0.095, lit - 0.01) * m.step(z, lit + 0.10, lit + 0.01)
    return m.through(m.mix(1.0, colour * shade, m.mix(near, (0.74, 0.60, 0.42), (1.12, 1.05, 0.92)), "MULTIPLY"), share)


def paper(name="paper", tint=PAPER, share=0.19, lit=SCONCE_AT):
    """Thick handmade paper: long fibres in it, a little yellow where the bulb has been near it."""
    m = Mat(name, SHINES)
    p = m.at()
    cloud = m.noise(p, 45, 5, 0.62)
    fibre = m.step(m.noise(m.at(scale=(1, 1, 0.16), turn=(0.5, 0.3, 0)), 420, 3, 0.6, 1.0), 0.60, 0.72)
    colour = m.mix(cloud, tuple(c * 0.94 for c in tint), tuple(min(1, c * 1.05) for c in tint))
    colour = m.mix(fibre * 0.28, colour, (0.50, 0.41, 0.29))
    colour = m.mix(m.corner(0.006) * 0.25, colour, tuple(c * 0.6 for c in tint))
    colour = dusty(m, colour, 0.30)
    m.out(base=colour, rough=0.88, spec=0.2, height=[(cloud, 0.0002), (fibre, 0.00012)])
    z = p.part(2)
    near = m.step(z, lit - 0.07, lit - 0.005) * m.step(z, lit + 0.065, lit + 0.005)
    return m.through(colour * (0.88 + 0.18 * cloud - 0.30 * fibre) * m.mix(near, (0.78, 0.66, 0.48), (1.10, 1.04, 0.93)), share)


def braid(name, tint, fleck, round_=5, steep=210):
    """Cloth plaited round a lead: threads that go both ways round it, over and under one another."""
    m = Mat(name)
    uv = m.at("UV")
    a, b = uv.part(0) * round_, uv.part(1) * steep
    tri = lambda s: m.sum("ABSOLUTE", m.sum("FRACT", s) - 0.5) * 2.0
    one, two = tri(a + b), tri(a - b)
    over = m.step(m.noise(m.at("UV", scale=(round_, steep, 1)), 1.0, 0), 0.42, 0.58)
    hill = m.mix(over, one, two)
    colour = m.mix(m.step(one - two, -0.35, 0.35), tint, fleck)
    colour = m.mix(m.step(hill, 0.42, 0.05) * 0.6, colour, tuple(c * 0.25 for c in tint))
    colour = m.mix(1.0, colour, m.mix(m.noise(m.at(), 34, 4), (0.86, 0.86, 0.86), (1.12, 1.12, 1.12)), "MULTIPLY")
    return m.out(base=dusty(m, colour, 0.22), rough=0.86, spec=0.2, sheen=0.15, height=(hill, 0.0004))


def frosted(tint=(0.87, 0.85, 0.81)):
    """The glass of a bulb, etched white inside."""
    m = Mat("bulb", SHINES)
    m.out(base=tint, rough=0.32, spec=0.5, height=(m.noise(m.at(), 60, 2), 0.0001))
    m.through(tint, 0.5)
    return clear_to_light(m, 1.0)


def opal(name, low, middle_, high, share=0.025):
    """Milk glass blown by mouth: white all through, its skin not quite even, with a seed of air here and there. Lit, it
    is brightest round its `middle_` and warmer toward its `low` and `high` ends (heights in metres)."""
    m = Mat(name, SHINES)
    p = m.at()
    swirl = m.noise(m.at(scale=(1, 1, 2.2), turn=(0.35, 0.2, 0)), 9, 3, 0.45, 1.2)
    thin = m.noise(m.at(scale=(1, 1, 0.8)), 16, 3, 0.5, 0.8)
    seed = m.step(m.cells(m.at(scale=(1, 1, 0.55)), 95), 0.075, 0.03) * m.step(m.noise(p, 31, 1), 0.60, 0.66)
    colour = m.mix(thin, (0.80, 0.785, 0.745), (0.87, 0.86, 0.83))
    colour = m.mix(seed * 0.35, colour, (0.55, 0.54, 0.51))
    colour = dusty(m, colour, 0.16)
    hands = m.step(m.noise(p, 24, 6, 0.7), 0.50, 0.75)
    m.out(base=colour, rough=0.11 + 0.10 * hands, spec=0.5, coat=0.6, coat_rough=0.03 + 0.10 * hands, height=[(swirl, 0.0016), (seed, 0.0002)])
    z = p.part(2)
    heart = m.step(z, low, middle_) * m.step(z, high, middle_, 0.28, 1.0)
    m.through(m.mix(heart, (0.36, 0.23, 0.12), (1.0, 0.94, 0.84)) * (0.90 + 0.20 * thin), share)
    return clear_to_light(m, 0.68)


# ---- the parts of a lamp
def by_hand(o, amount, lumps, seed):
    """Take the trueness out of something turned, once it is shut (turned()'s own wander opens it at its middle). What it
    stands on, or hangs against, stays flat."""
    uneven(settled(o), amount, lumps, seed)
    for v in o.data.vertices:
        v.co.z = max(0.0, v.co.z)
    return o


def laid(o, rule):
    """Lay the UV map out anew: rule(u, v) -> (u, v)."""
    for l in o.data.uv_layers[0].data:
        l.uv = rule(l.uv.x, l.uv.y)
    return o


def hoop(name, r, z, wire, mat, steps=72, sides=6):
    return tube(name, [(x, y, z) for x, y in ring(r, steps)], wire, mat, sides, closed=True)


def climb(v, nv):
    """How far up a shade a line round its cloth is: up the outside, over the edge, down the inside, and shut at the foot.
    Returns that, from 0 to 1, and whether it is inside."""
    j = round(v * (2 * nv + 2)) % (2 * nv + 2)
    return (j / nv, False) if j <= nv else ((2 * nv + 1 - j) / nv, True)


def shell(name, side, nu, nv, mat, wall=0.0008, crease=50):
    """A tube of cloth or paper with two faces: side(u, t) -> (radius, height), t from the bottom to the top. Where it
    turns by more than `crease` degrees, as it does at both ends, it is a fold and not a curve."""

    def at(u, v):
        t, inside = climb(v, nv)
        r, z = side(u % 1.0, t)
        r -= wall if inside else 0
        return (r * math.cos(2 * math.pi * u), r * math.sin(2 * math.pi * u), z)

    o = settled(sheet(name, at, nu, 2 * nv + 2, mat, True))
    o.data.set_sharp_from_angle(angle=math.radians(crease))
    return o


def hem(name, side, end, mat, wide=0.0085, wire=0.0016, nu=96, seed=0):
    """A strip of the cloth folded over a ring of the frame: down the outside, round the wire, up the inside. `end` is 0
    for the bottom of the shade and 1 for its top. Its UV map is in metres: round, and across from its outer edge."""
    s = 1 if end else -1
    lift = 0.0009
    # across the strip: (out from the cloth, along the shade away from its middle)
    line = [(0.0, -wide), (lift, -wide + 0.0002), (lift + 0.0003, -wide * 0.55), (lift + wire * 0.55, -wire * 0.9)]
    line += [(wire * 1.25 * math.cos(a) + 0.0002, wire * 1.25 * math.sin(a)) for a in (0.25, 0.8, 1.35, 1.9, 2.5, 3.0)]
    line += [(-lift - wire * 0.9, -wire * 0.9), (-lift - 0.0012, -wide * 0.5), (-lift - 0.0010, -wide * 0.8), (-0.0009, -wide * 0.82), (0.0, -wide)]
    n = len(line) - 1

    def at(u, v):
        out, along = line[round(v * n)]
        a = 2 * math.pi * (u % 1.0)
        c, s_ = math.cos(a), math.sin(a)
        if along <= -wide * 0.8:  # nobody cuts or folds it quite straight
            along += 0.0009 * mathutils.noise.noise(Vector((c * 6, s_ * 6, seed)))
        r, z = side(u % 1.0, end)
        r_, z_ = side(u % 1.0, end - s * 0.1)
        d = math.hypot(r - r_, z - z_)
        way = ((r - r_) / d, (z - z_) / d)
        pucker = 0.00025 * mathutils.noise.noise(Vector((c * 24, s_ * 24, seed + 9)))
        r += way[0] * along + (out + pucker) * abs(way[1])
        z += way[1] * along - out * way[0] * (1 if way[1] > 0 else -1)
        return (r * c, r * s_, z)

    o = sheet(name, at, nu, n, mat, True)
    if not end:
        o.data.flip_normals()
    run = [0.0]
    for a, b in zip(line, line[1:]):
        run.append(run[-1] + math.dist(a, b))
    around = 2 * math.pi * side(0.0, end)[0]
    return laid(o, lambda u, v: (u * around, run[round(v * n)]))


def bulb(at, r=0.030, neck=0.050):
    """A frosted bulb, its light in the middle of the ball. `neck` is how far below that its glass ends."""
    ball = [(r * math.cos(a), r * math.sin(a)) for a in (math.radians(d) for d in range(-38, 91, 8))]
    line = [(0.0125, -neck), (0.0135, -neck + 0.004), *curve([(0.0150, -neck + 0.010), (0.0190, -r * 0.92), ball[0]], fine=4)[:-1], *ball]
    line[-1] = (0.0, r)
    o = turned("bulb", line, frosted(), 48, fine=0.01)
    o.location = at
    return o


def holder(at, metal, high=0.068, key=-50):
    """What a bulb is screwed into: a brass cap and a brass shell, a rolled edge between them, and a key to turn."""
    h = high
    o = turned("holder", [
        (0.0, 0.0), (0.0085, 0.0), (0.0095, 0.0010), (0.0095, 0.0045), (0.0085, 0.0055),
        *curve([(0.0090, 0.0065), (0.0135, 0.0100), (0.0178, 0.0165), (0.0190, 0.0240)], fine=5),
        (0.0190, 0.0290), (0.0203, 0.0296), (0.0207, 0.0308), (0.0203, 0.0320), (0.0192, 0.0326),
        (0.0190, h - 0.012), (0.0198, h - 0.011), (0.0198, h - 0.008), (0.0189, h - 0.007), (0.0187, h - 0.001), (0.0180, h), (0.0170, h - 0.0008), (0.0168, h - 0.012), (0.0, h - 0.012),
    ], metal, 48, fine=0.02)
    parts = [o]
    if key is not None:
        pin = tube("pin", [(0.016, 0, 0.0215), (0.030, 0, 0.0215)], 0.0019, metal, 12)
        nut = tube("nut", [(0.0175, 0, 0.0215), (0.0215, 0, 0.0215)], 0.0042, metal, 24)
        flat = slab("key", rounded(0.0085, 0.0115, 0.0036, 6), -0.0010, 0.0010, metal, 0.0006, 2)
        flat.data.transform(mathutils.Matrix.Translation((0.0325, 0, 0.0215)) @ mathutils.Matrix.Rotation(math.radians(62), 4, "X"))
        for q in (pin, nut, flat):
            q.data.transform(mathutils.Matrix.Rotation(math.radians(key), 4, "Z"))
        parts += [pin, nut, flat]
    for q in parts:
        q.location = at
    return parts


def screw(metal, at, turn):
    """A round-headed screw with a slot, left at whatever angle it came tight, facing out from the wall."""
    o = turned("screw", [(0.0, 0.0), (0.0042, 0.0), (0.0042, 0.0006), *[(0.0042 * math.cos(a), 0.0006 + 0.0019 * math.sin(a)) for a in (0.3, 0.6, 0.9, 1.2)], (0.0, 0.0025)], metal, 32, fine=0.02)
    settled(o)
    cut = box("cut", -0.0060, 0.0060, -0.00045, 0.00045, 0.0012, 0.0040, None)
    b = o.modifiers.new("slot", "BOOLEAN")
    b.object, b.operation = cut, "DIFFERENCE"
    settled(o)
    bpy.data.objects.remove(cut)
    o.matrix_world = mathutils.Matrix.Translation(at) @ mathutils.Matrix.Rotation(math.pi / 2, 4, "X") @ mathutils.Matrix.Rotation(math.radians(turn), 4, "Z")
    return o


def lead(start, middle_, wide, deep, mat, turns=2.5, r=0.0030, left=False):
    """The lead comes out at the back and the rest of it lies there in a hank, held by a strip of leather, with its end
    under that. `start` is its way out as far as the left end of the hank, whose middle is at `middle_`; half its size is
    `wide` by `deep`. It lies to the right, or to the `left`."""
    path = [*start]
    for i in range(1, round(turns * 14) + 1):
        s = i / 14
        a = math.pi - 2 * math.pi * s
        tied = 0.5 + 0.5 * math.cos(a)  # 1 at the leather, 0 at the far end, where it lies loose
        pitch = (2 * r + 0.0003) * s * (1.45 - 0.45 * tied)
        loose = 0.0016 * mathutils.noise.noise(Vector((math.cos(a) * 1.3, math.sin(a) * 1.3, 8.0)))
        path.append((middle_[0] + (wide - pitch + loose) * math.cos(a), middle_[1] + (deep - pitch + loose) * math.sin(a), r + 0.0011 * tied**6))
    # the strip goes round all that lie side by side at the right-hand end
    many = math.ceil(turns - 0.5)
    out = middle_[0] + wide - 0.5 * (2 * r + 0.0003) + r + 0.0002
    across = many * (2 * r + 0.0003) + 0.0008
    line = rounded(across, 2 * r + 0.0008, r, 5, out - across / 2, r + 0.0013)
    n = len(line)
    face = [(0.0045, 0.0), (0.0045, 0.0009), (0.0040, 0.0012), (-0.0040, 0.0012), (-0.0045, 0.0009), (-0.0045, 0.0), (0.0045, 0.0)]

    def strip(u, v):
        i = round(u * n)
        p, q, o = (Vector(line[(i + k) % n]) for k in (0, 1, -1))
        way = (q - o).normalized()
        y, up = face[round(v * 6)]
        return (p.x + way.y * up, middle_[1] + y, max(0.0, p.y - way.x * up))

    made = [tube("lead", curve(path, fine=3), r, mat, 12), sheet("strip", strip, n, 6, dark("leather", (0.075, 0.034, 0.016), 0.5), True)]
    if left:  # the other way round
        for o in made:
            o.data.transform(mathutils.Matrix.Scale(-1, 4, (1, 0, 0)))
            o.data.flip_normals()
    return made


# ---- the lamps
def lamp(turn=0, who=None, glaze="slate", top=0.101, pour=0.098):
    """A table lamp: a round stoneware jar, made of two bowls set mouth to mouth, brass, and a linen shade."""
    metal = brass(age=0.35)
    under = {"slate": (0.086, 0.099, 0.101), "rust": RUST, "moss": MOSS}[glaze]
    pot = poured(stoneware("lamp pot", under, foot=0.010, speck=1.6, shine=0.20), OAT, under, pour)
    belly = curve([(0.0435, 0.004), (0.0545, 0.017), (0.0672, 0.040), (0.0725, 0.066), (0.0700, 0.092), (0.0560, 0.117), (0.0380, 0.1315), (0.0285, 0.1385), (0.0262, 0.1445)], fine=5)
    belly = [(p.x + 0.0007 * math.exp(-(((p.y - 0.069) / 0.0040) ** 2)), p.y) for p in belly]  # the join of the two bowls
    jar = turned("jar", [(0.0, 0.0045), (0.030, 0.0045), (0.0335, 0.0004), (0.0350, 0.0), (0.0405, 0.0), (0.0420, 0.0012), *belly, (0.0258, 0.1468), (0.0244, 0.1478), (0.0228, 0.1470), (0.0220, 0.144), (0.0, 0.144)], pot, 96, fine=0.02)
    by_hand(jar, 0.0013, 0.060, 4)

    cap = turned("cap", [(0.0, 0.1462), (0.0262, 0.1462), (0.0270, 0.1470), (0.0268, 0.1482), (0.0250, 0.1492), *curve([(0.0235, 0.1494), (0.0140, 0.1512), (0.0085, 0.1550), (0.0070, 0.1605)], fine=5), (0.0070, 0.1660), (0.0, 0.1660)], metal, 56, fine=0.02)
    sock = holder((0, 0, 0.1655), metal, 0.070)

    # the shade: three spokes on a ring under the bulb hold the lower hoop, six wires go up from that to the upper one
    low, high, ribs = (0.1238, 0.2085), (top, 0.3715), 6

    def side(u, t):
        a = 2 * math.pi * u
        r = low[0] + (high[0] - low[0]) * t
        r *= 1 + 0.004 * math.cos(2 * a + 0.7)
        slack = abs(math.sin(ribs * (a - 0.35) / 2)) ** 1.25 * math.sin(math.pi * t) ** 0.8
        r -= 0.0012 * slack * (1 + 0.4 * math.sin(2.3 * a + 1))
        r += 0.0007 * mathutils.noise.noise(Vector((math.cos(a) * 2.2, math.sin(a) * 2.2, t * 2.1)))
        return r, low[1] + (high[1] - low[1]) * t

    edge, rows = 0.045, 10  # the cloth ends under the hems, which are all there is beyond it
    skin = shell("shade", lambda u, t: side(u, edge + (1 - 2 * edge) * t), 120, rows, linen("shade", seam=True))
    # it was cut flat, as part of a ring: the threads are upright in front and lean at the seam
    slant = math.hypot(low[0] - high[0], high[1] - low[1])
    narrow = (low[0] - high[0]) / slant
    far = low[0] / narrow

    def cut(u, v):
        t = edge + (1 - 2 * edge) * climb(v, rows)[0]
        a = ((u - 0.25) % 1.0 + (1 if u >= 1.25 else 0) - 0.5) * 2 * math.pi * narrow
        d = far - slant * t
        return (d * math.sin(a), -d * math.cos(a))

    laid(skin, cut)
    binding = linen("binding", share=0.17, sewn=0.0024)
    wire = painted("wire", (0.62, 0.60, 0.55))
    hems = [hem("hem", side, 0, binding, seed=3), hem("hem", side, 1, binding, seed=8)]
    frame = [hoop("hoop", low[0] - 0.0022, low[1], 0.0013, wire), hoop("hoop", high[0] - 0.0022, high[1], 0.0013, wire), hoop("fitter", 0.0212, 0.2235, 0.0013, wire, 48)]
    for i in range(ribs):
        a = 0.35 + 2 * math.pi * i / ribs
        c, s = math.cos(a), math.sin(a)
        frame.append(tube("rib", [((r - 0.0026) * c, (r - 0.0026) * s, z) for r, z in (low, high)], 0.0007, wire, 8))
        if i % 2 == 0:
            spoke = curve([(0.0212, 0.2235), (0.034, 0.2235), (0.072, 0.217), (low[0] - 0.004, low[1] + 0.001)], fine=5)
            frame.append(tube("spoke", [(p.x * c, p.x * s, p.y) for p in spoke], 0.0012, wire, 8))
    nut = turned("shade ring", [(0.0192, 0.2195), (0.0228, 0.2195), (0.0234, 0.2203), (0.0234, 0.2215), (0.0228, 0.2222), (0.0192, 0.2222)], metal, 48, fine=0.02)
    # it never hangs quite straight
    hung = [skin, *hems, *frame]
    lean = mathutils.Matrix.Translation((0, 0, 0.2235)) @ mathutils.Matrix.Rotation(math.radians(0.9), 4, (0.8, 0.6, 0)) @ mathutils.Matrix.Translation((0, 0, -0.2235))
    for o in hung:
        o.matrix_world = lean

    grommet = tube("grommet", [(0, 0.0475, 0.0150), (0, 0.0575, 0.0140)], 0.0052, dark("rubber"), 20)
    cord = lead([(0, 0.046, 0.0150), (0.0005, 0.058, 0.0135), (-0.002, 0.069, 0.0080), (-0.008, 0.079, 0.0040)], (0.060, 0.0900), 0.062, 0.033, braid("braid", (0.13, 0.042, 0.020), (0.24, 0.105, 0.048)), left=True)
    return [jar, cap, *sock, nut, bulb((0, 0, LAMP_AT)), *hung, grommet, *cord]


def globe_lamp(turn=0, who=None):
    """A small round lamp: a ball of opal glass in a brass ring with three screws, on a foot of turned walnut."""
    metal = brass(age=0.35)
    foot = turned("foot", [(0.0, 0.0022), (0.0445, 0.0022), (0.0460, 0.0), (0.0520, 0.0), *curve([(0.0535, 0.0006), (0.0550, 0.0030), (0.0552, 0.0070), (0.0535, 0.0125), (0.0485, 0.0165), (0.0400, 0.0186), (0.0250, 0.0194), (0.0120, 0.0196)], fine=4), (0.0, 0.0196)], walnut("foot"), 96, fine=0.02)
    by_hand(foot, 0.0003, 0.040, 2)
    # brass, from the foot up: a flange, a rod with a ball in it where the key is, a cup, and the ring that takes the glass
    neck = turned("neck", [
        (0.0, 0.0190), (0.0165, 0.0190), (0.0170, 0.0196), (0.0168, 0.0208), *curve([(0.0155, 0.0214), (0.0095, 0.0226), (0.0064, 0.0260), (0.0058, 0.0310)], fine=4), (0.0056, 0.0430),
        (0.0070, 0.0436), (0.0072, 0.0448), *[(0.0112 * math.sin(a), 0.0545 - 0.0104 * math.cos(a)) for a in (math.radians(d) for d in range(40, 141, 12))], (0.0072, 0.0640), (0.0070, 0.0652), (0.0056, 0.0658), (0.0056, 0.0700),
        *curve([(0.0060, 0.0712), (0.0110, 0.0735), (0.0220, 0.0755), (0.0325, 0.0782), (0.0350, 0.0815)], fine=5), (0.0350, 0.0905), (0.0359, 0.0911), (0.0361, 0.0922), (0.0353, 0.0931), (0.0342, 0.0924), (0.0340, 0.0830), (0.0, 0.0800)], metal, 56, fine=0.02)
    key = [tube("pin", [(0, -0.008, 0), (0, -0.0205, 0)], 0.0017, metal, 12), slab("key", rounded(0.0100, 0.0068, 0.0030, 6), -0.0009, 0.0009, metal, 0.0005, 2)]
    key[1].data.transform(mathutils.Matrix.Translation((0, -0.0235, 0)) @ mathutils.Matrix.Rotation(math.radians(28), 4, "Y"))
    for q in key:
        q.matrix_world = mathutils.Matrix.Translation((0, 0, 0.0545)) @ mathutils.Matrix.Rotation(math.radians(38), 4, "Z")
    screws = []
    for i in range(3):
        a = math.radians(-62 + 120 * i)
        q = turned("screw", [(0.0, 0.0), (0.0016, 0.0), (0.0016, 0.0050), (0.0040, 0.0052), (0.0044, 0.0058), (0.0044, 0.0088), (0.0040, 0.0094), (0.0, 0.0096)], metal, 24, fine=0.02)
        q.matrix_world = mathutils.Matrix.Translation((0.0335 * math.cos(a), 0.0335 * math.sin(a), 0.0868)) @ mathutils.Matrix.Rotation(a, 4, "Z") @ mathutils.Matrix.Rotation(math.pi / 2, 4, "Y")
        screws.append(q)

    R, c = 0.0820, GLOBE_AT - 0.001
    ball = [(R * math.cos(a), c + R * 0.965 * math.sin(a)) for a in (math.radians(d) for d in range(-64, 91, 5))]
    ball[-1] = (0.0, c + R * 0.965)
    outer = [(0.0310, 0.0835), (0.0310, 0.0935), *curve([(0.0313, 0.0960), (0.0328, 0.0998), ball[0]], fine=3)[:-1], *ball]
    inner = [(max(0.0, r - 0.0028), h) if h < c else (r * 0.968, c + (h - c) * 0.968) for r, h in outer]
    globe = turned("globe", [*outer, *reversed(inner), outer[0]], opal("opal", 0.080, 0.175, 0.262), 96, fine=0.02)
    by_hand(globe, 0.0009, 0.055, 4)
    cord = lead([(0, 0.046, 0.0085), (0, 0.0575, 0.0078), (-0.002, 0.066, 0.0045), (-0.0045, 0.0745, 0.0030)], (0.036, 0.0880), 0.041, 0.024, braid("braid", (0.36, 0.31, 0.23), (0.10, 0.085, 0.065)), 1.5)
    return [foot, neck, *key, *screws, globe, *cord]


def sconce(turn=0, who=None, pleats=52):
    """A lamp on the wall: a brass arm, a small shade of folded paper that is open above and below, and a cord to pull."""
    metal = brass(age=0.0, rough=0.24)
    Y = -0.111
    flat = mathutils.Matrix.Rotation(math.pi / 2, 4, "X")  # what was up is out of the wall
    plate = turned("plate", [(0.0, 0.0), (0.0425, 0.0), (0.0432, 0.0008), (0.0432, 0.0026), (0.0422, 0.0036), (0.0385, 0.0040), (0.0378, 0.0046), (0.0372, 0.0060), (0.0355, 0.0068), (0.0165, 0.0076), (0.0140, 0.0082), (0.0132, 0.0105), (0.0118, 0.0122), (0.0075, 0.0128), (0.0066, 0.0150), (0.0, 0.0150)], metal, 96, fine=0.02)
    by_hand(plate, 0.0002, 0.030, 5).matrix_world = flat
    screws = [screw(metal, (0.0004, -0.0070, 0.0272), 17), screw(metal, (-0.0003, -0.0070, -0.0270), 74)]
    arm = tube("arm", curve([(0, -0.012, 0), (0, -0.026, -0.0005), (0, -0.045, -0.0080), (0, -0.063, -0.0205), (0, -0.081, -0.0265), (0, -0.098, -0.0205), (0, Y + 0.0015, -0.0040), (0, Y, 0.012), (0, Y, 0.022)], fine=7), 0.0046, metal, 20)
    sock = holder((0, Y, 0.0190), metal, 0.050, None)
    light = bulb((0, Y, SCONCE_AT), 0.0292, 0.041)

    low, high = (0.0800, 0.0420), (0.0500, 0.1630)

    def side(u, t):
        k = u * pleats
        i = math.floor(k + 1e-6)
        f = k - i
        deep = 0.0062 + (0.0044 - 0.0062) * t
        # folded by hand: no two are the same depth, and the folds lean a little
        wild = mathutils.noise.noise(Vector((i * 1.7, 3.1, 0)))
        fold = 1 - abs(2 * f - 1)  # 0 in the valley, 1 on the ridge
        r = low[0] + (high[0] - low[0]) * t + deep * (fold - 0.5) * (1 + 0.28 * wild)
        r += 0.0014 * mathutils.noise.noise(Vector((math.cos(2 * math.pi * u) * 1.5, math.sin(2 * math.pi * u) * 1.5, t * 1.7 + 4)))
        z = low[1] + (high[1] - low[1]) * t + 0.0007 * mathutils.noise.noise(Vector((i * 0.9, t * 9, 7)))
        return r, z

    skin = shell("shade", side, pleats * 4, 6, paper(), 0.0005, 30)
    thread = cloth("thread", tint=(0.55, 0.47, 0.36), coords="Object", size=0.1)
    tie = [hoop("tie", low[0] + (high[0] - low[0]) * t - 0.0002, low[1] + (high[1] - low[1]) * t, 0.0007, thread, pleats * 2, 6) for t in (0.10, 0.90)]
    wire = painted("wire", (0.62, 0.60, 0.55))
    frame = [hoop("hoop", low[0] - 0.0055, 0.0540, 0.0011, wire, 72), hoop("fitter", 0.0212, 0.0600, 0.0012, wire, 48)]
    for i in range(3):
        a = 0.5 + 2 * math.pi * i / 3
        frame.append(tube("spoke", [(0.0212 * math.cos(a), 0.0212 * math.sin(a), 0.0600), (0.0745 * math.cos(a), 0.0745 * math.sin(a), 0.0540)], 0.0010, wire, 8))
    lean = mathutils.Matrix.Translation((0, Y, 0.06)) @ mathutils.Matrix.Rotation(math.radians(1.3), 4, (0.3, 0.95, 0)) @ mathutils.Matrix.Translation((0, 0, -0.06))
    hung = [skin, *tie, *frame]
    for o in hung:
        o.matrix_world = lean

    # the cord comes out of a brass nose on the holder and hangs as it likes
    x, y = 0.0245, Y - 0.006
    nose = tube("nose", curve([(0.015, Y - 0.0035, 0.0405), (0.0205, Y - 0.005, 0.0400), (x, y, 0.0375), (x, y, 0.0335)], fine=4), 0.0028, metal, 14)
    pull = tube("pull", curve([(x, y, 0.036), (x + 0.0003, y, 0.010), (x - 0.0004, y + 0.0003, -0.040), (x, y, -0.090)], fine=8), 0.0009, thread, 8)
    drop = turned("drop", [(0.0, -0.1202), *curve([(0.0014, -0.1201), (0.0044, -0.1188), (0.0068, -0.1156), (0.0073, -0.1112), (0.0058, -0.1030), (0.0036, -0.0950), (0.0032, -0.0905)], fine=4), (0.0026, -0.0893), (0.0, -0.0893)], walnut("drop", size=0.35), 32, fine=0.02)
    along = mathutils.Matrix.Rotation(math.pi / 2, 4, "Y")  # its grain runs down it, and wood has its grain along x
    drop.data.transform(along)
    drop.matrix_world = mathutils.Matrix.Translation((x, y, 0)) @ along.inverted()
    knot = turned("knot", [(0.0, -0.0020), (0.0016, -0.0014), (0.0021, 0.0), (0.0016, 0.0014), (0.0, 0.0020)], thread, 12, fine=0.02)
    knot.location = (x, y, -0.0877)
    return [plate, *screws, arm, *sock, light, *hung, nose, pull, drop, knot]
