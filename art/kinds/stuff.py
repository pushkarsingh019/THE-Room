# What the furniture is made of. One potter, one joiner and one brass founder made all of it, so that it belongs together:
# use these, and only make a material of your own for what is not here. All of them are measured in metres on the thing
# itself (Object coordinates), so they have the same grain on a small thing and on a large one.
from forms import *  # noqa: F403 (and craft)
from nodes import Mat

OAT, SLATE, MOSS, RUST = (0.62, 0.56, 0.46), (0.13, 0.16, 0.18), (0.16, 0.19, 0.10), (0.36, 0.115, 0.045)  # glazes
CLAY = (0.42, 0.27, 0.165)  # the buff stoneware body they all have, bare at the foot
WALNUT, OAK = (0.135, 0.066, 0.034), (0.40, 0.25, 0.135)


def stoneware(name, glaze=OAT, foot=0.006, speck=1.0, shine=0.16, who=None, inside=None):
    """Thrown stoneware under a glaze that was dipped by hand: iron specks, thin and brown where it breaks over an edge,
    thicker and darker in the hollows, and bare clay below `foot` metres. `who` makes it wear that person's colour (grey,
    and marked). `inside` is a glaze for wherever the surface looks at the middle axis (the inside of a cup)."""
    m = Mat(name)
    p = m.at()
    if who:
        glaze = worn(who)
    big = m.noise(p, 21, 3, 0.55)
    small = m.noise(p, 160, 4, 0.6)
    # the line where the glaze stops: never quite level, with a thick lip
    line = p.part(2) + (m.noise(p, 38, 2) - 0.5) * 0.0028
    glazed = m.step(line, foot - 0.0004, foot + 0.0005)
    lip = glazed * m.step(line, foot + 0.0045, foot + 0.0002)
    # iron in the clay, burnt through as specks of three sizes
    s1 = m.step(m.cells(p, 520, random=1.0), 0.16, 0.05) * m.step(m.noise(p, 210, 1), 0.52, 0.60)
    s2 = m.step(m.cells(m.at(move=(3.1, 1.7, 0.4)), 240, random=1.0), 0.13, 0.04) * m.step(m.noise(p, 90, 1), 0.56, 0.66)
    s3 = m.step(m.cells(m.at(move=(1.3, 4.1, 2.4)), 1150, random=1.0), 0.22, 0.08) * m.step(m.noise(p, 400, 1), 0.50, 0.58)
    specks = m.sum("MAXIMUM", m.sum("MAXIMUM", s1 * 0.8, s2), s3 * 0.55) * speck
    thin = m.edge(0.0022) * (0.55 + 0.9 * small)
    deep = m.corner(0.014)
    body = m.mix(m.noise(p, 260, 3), tuple(c * 0.80 for c in CLAY), tuple(c * 1.16 for c in CLAY))
    if inside:
        c = p * (1, 1, 0)
        n = m.new("ShaderNodeVectorMath", operation="NORMALIZE")
        m.put(n.inputs[0], c)
        from nodes import S

        inward = m.step(m.sum("DOT_PRODUCT", S(m, n.outputs[0]), m.facing()), 0.02, -0.02)
        colour = m.mix(inward, glaze, inside)
        outer = 1.0 - inward
    else:
        colour, outer = glaze, 1.0
    colour = m.mix(1.0, colour, m.mix(big, (0.90, 0.90, 0.90), (1.08, 1.07, 1.05)), "MULTIPLY")  # nobody stirs a glaze quite evenly
    colour = m.mix(0.35 * deep + 0.45 * lip, colour, m.mix(1.0, colour, (0.60, 0.55, 0.50), "MULTIPLY"))
    broken = m.mix(1.0, colour, (0.62, 0.42, 0.30), "MULTIPLY") if who else m.mix(0.75, colour, tuple(c * 0.85 for c in CLAY))
    colour = m.mix(thin, colour, broken)
    colour = m.mix(specks * 0.92, colour, (0.055, 0.032, 0.020))
    if who:
        m.only(glazed * outer * (1.0 - specks * 0.92), WEARS)
    smear = m.noise(m.at(scale=(1, 1, 0.35)), 34, 5, 0.65)
    rough = shine + 0.16 * m.step(smear, 0.42, 0.78) + 0.12 * thin + 0.25 * specks
    return m.out(
        base=m.mix(glazed, body, colour),
        rough=m.mix(glazed, 0.86, rough),
        spec=m.mix(glazed, 0.25, 0.55),
        height=[
            (m.noise(p, 900, 3, 0.7) * (1.0 - glazed), 0.00016),  # the bare clay is like fine sandpaper
            (glazed, 0.00035),
            (big, 0.0011),
            (small * glazed, 0.00016),
            (1.0 - specks * glazed, 0.00006),
        ],
    )


def terracotta(name, tint=(0.46, 0.185, 0.085), age=1.0):
    """An old flower pot: burnt clay, chalk where water has come through, darker where it is damp, knocked at the rim."""
    m = Mat(name)
    p = m.at()
    big, mid, fine = m.noise(p, 9, 4, 0.6), m.noise(p, 46, 5, 0.62), m.noise(p, 420, 4, 0.7)
    drip = m.noise(m.at(scale=(1, 1, 0.22)), 26, 6, 0.68)
    chalk = m.step(drip * 0.6 + big * 0.55, 0.60, 0.76) * (0.35 + 0.65 * m.step(mid, 0.35, 0.65)) * age
    damp = m.step(m.noise(m.at(move=(5, 2, 1)), 6, 3), 0.50, 0.72) * age
    colour = m.mix(1.0, tint, m.mix(mid, (0.82, 0.80, 0.78), (1.14, 1.15, 1.16)), "MULTIPLY")
    colour = m.mix(damp * 0.42, colour, tuple(c * 0.45 for c in tint))
    colour = m.mix(chalk * 0.62, colour, (0.60, 0.52, 0.44))
    colour = m.mix(m.edge(0.003) * 0.5 * m.step(mid, 0.3, 0.6), colour, (0.58, 0.33, 0.20))
    colour = m.mix(m.corner(0.02) * 0.5, colour, tuple(c * 0.4 for c in tint))
    pits = m.step(m.cells(p, 330), 0.18, 0.06) * m.step(m.noise(p, 70, 2), 0.5, 0.62)
    return m.out(base=colour, rough=0.80 + 0.15 * chalk, spec=0.3, height=[(big, 0.0012), (fine, 0.00022), (1.0 - pits, 0.0005), (chalk * fine, 0.0002)])


def wood(name, scan, tint, keep=1.0, size=1.0, turn=0.0, move=(0, 0, 0), rough=0.36, wear=1.0, end=0.0, is_=None):
    """Solid wood, oiled. The grain runs along x on the front of a thing, and from front to back on its top (turn=90° for the
    other way round). `size` is how many metres the scan covers. Edges are paler where hands have been, hollows darker, and the oil is uneven."""
    m = Mat(name, is_)
    p = m.at(scale=1.0 / size, turn=(0, 0, turn), move=move)
    d = m.scan(scan, at=p)
    o = m.at(move=move)
    colour = m.toned(d, tint, keep)
    colour = m.mix(1.0, colour, m.mix(m.noise(m.at(scale=(0.4, 1, 1)), 7, 3), (0.84, 0.82, 0.80), (1.14, 1.15, 1.16)), "MULTIPLY")
    colour = m.mix(m.edge(0.0022) * 0.45 * wear * m.step(m.noise(o, 60, 3), 0.35, 0.65), colour, tuple(min(1, c * 2.1 + 0.03) for c in tint))
    colour = m.mix(m.corner(0.01) * 0.55, colour, tuple(c * 0.35 for c in tint))
    pores = m.grey(m.scan(scan, "Displacement", p))
    hands = m.step(m.noise(o, 13, 5, 0.65), 0.38, 0.72)
    return m.out(base=colour, rough=rough - 0.06 + 0.16 * hands + 0.10 * (1.0 - pores), spec=0.42, height=[(pores, 0.00022), (m.noise(o, 18, 2), 0.0006)])


def walnut(name="walnut", tint=WALNUT, **how):
    return wood(name, "european_walnut_veneer_04", tint, **{"keep": 1.7, "size": 0.7, **how})


def oak(name="oak", tint=OAK, **how):
    return wood(name, "oak_veneer_05", tint, **{"keep": 1.5, "size": 0.8, **how})


def brass(name="brass", age=0.5, rough=0.20):
    """Brass that is polished now and then: bright where it is touched, brown in its corners, with fingerprints."""
    m = Mat(name)
    p = m.at()
    old = m.step(m.noise(p, 40, 5, 0.65) * 0.55 + m.corner(0.008) * 0.75, 0.62 - 0.36 * age, 1.02 - 0.3 * age)
    cloud = m.noise(p, 90, 4, 0.6)
    scratch = m.noise(m.at(scale=(1, 1, 14)), 160, 3, 0.7)
    colour = m.mix(old * 0.85, m.mix(cloud, (0.62, 0.42, 0.18), (0.72, 0.53, 0.27)), (0.17, 0.092, 0.038))
    return m.out(base=colour, metal=1.0 - 0.25 * old, rough=rough + 0.13 * m.step(cloud, 0.4, 0.7) + 0.26 * old + 0.05 * scratch, height=[(scratch, 0.00002), (cloud, 0.00006)])


def steel(name="steel", rough=0.22, tint=(0.60, 0.59, 0.57)):
    m = Mat(name)
    p = m.at()
    cloud = m.noise(p, 70, 4, 0.6)
    return m.out(base=m.mix(cloud, tuple(c * 0.92 for c in tint), tint), metal=1.0, rough=rough + 0.10 * m.step(cloud, 0.45, 0.75), height=(m.noise(m.at(scale=(1, 12, 12)), 220, 3), 0.000012))


def cloth(name, scan="rough_linen", tint=(0.5, 0.45, 0.36), keep=0.9, size=0.27, coords="UV", deep=0.0005, sheen=0.25, soft=0.92, is_=None, worn_=0.5, turn=0.0):
    """Woven cloth. `coords` "UV" wants a UV map in metres (or `size` to match it), "Object" lays the weave on by boxes.
    `size` is how many metres the scan covers (they were taken life size: about 0.27). Washed and used: paler along its
    edges and folds, a little uneven all over."""
    m = Mat(name, is_)
    p = m.at(coords, scale=1.0 / size, turn=(0, 0, turn))
    box = coords != "UV"
    d = m.scan(scan, at=p, box=box)
    colour = m.toned(d, tint, keep)
    o = m.at()
    colour = m.mix(1.0, colour, m.mix(m.noise(o, 6, 4, 0.6), (0.88, 0.88, 0.89), (1.09, 1.09, 1.08)), "MULTIPLY")
    colour = m.mix(m.edge(0.004) * 0.35 * worn_, colour, tuple(min(1, c * 1.45 + 0.02) for c in tint))
    h = m.grey(m.scan(scan, "Displacement", p, box=box))
    return m.out(base=colour, rough=soft, spec=0.18, sheen=sheen, sheen_rough=0.5, height=(h, deep))


def dark(name="dark", tint=(0.022, 0.021, 0.020), rough=0.42):
    """Black that is not quite black: enamel, rubber, a wick."""
    m = Mat(name)
    n = m.noise(m.at(), 60, 5, 0.65)
    return m.out(base=m.mix(n, tint, tuple(c * 1.7 for c in tint)), rough=rough + 0.2 * m.step(n, 0.45, 0.7), height=(m.noise(m.at(), 700, 2), 0.00003))


def painted(name="painted", tint=(0.60, 0.56, 0.48), rough=0.38):
    """Wood or metal painted by hand: brush marks, and worn through a little at the edges."""
    m = Mat(name)
    p = m.at()
    n = m.noise(m.at(scale=(0.12, 1, 1)), 260, 3, 0.6)
    e = m.edge(0.002) * m.step(m.noise(p, 90, 4), 0.48, 0.62)
    base = m.mix(m.noise(p, 11, 4), tuple(c * 0.94 for c in tint), tuple(min(1, c * 1.05) for c in tint))
    base = m.mix(m.corner(0.015) * 0.4, base, tuple(c * 0.55 for c in tint))
    return m.out(base=m.mix(e * 0.8, base, (0.28, 0.19, 0.11)), rough=rough + 0.12 * m.step(m.noise(p, 30, 4), 0.4, 0.7), height=[(n, 0.00005), (1.0 - e, 0.00012)])
