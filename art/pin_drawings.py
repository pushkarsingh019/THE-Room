# The sixteen pins, drawn. Later cells lie over earlier ones, walls and all. (The tools are in pins.py.)
import math

import numpy as np

from pins import *


def rays(cx, cy, n, turn=0.0):
    """Struck lines that run out from a point, as the ground under clear enamel."""
    return 0.5 + 0.5 * np.cos(n * (np.arctan2(Y - cy, X - cx) + turn))


def ripples(cx, cy, gap, petals=0, sway=0.0):
    """Struck rings round a point; with petals they weave in and out."""
    r = np.hypot(X - cx, Y - cy)
    return 0.5 + 0.5 * np.cos(2 * math.pi * (r / gap + sway * np.cos(petals * np.arctan2(Y - cy, X - cx))))


def curl(x, y, r, start, turns=1.35, way=1, tight=0.25):
    """A line that winds inward, as clouds and steam do in old prints."""
    s = np.linspace(0, 1, 50)
    a = np.radians(start) + way * 2 * math.pi * turns * s
    q = r * (1 - (1 - tight) * s)
    return np.stack([x + q * np.cos(a), y + q * np.sin(a)], 1)


def heart(p):
    whole = p.cell(path("M50 91C35 79 7 61 7 34C7 18.500 18.500 8.500 30.500 8.500C39.500 8.500 46.500 14 50 22.500C53.500 14 60.500 8.500 69.500 8.500C81.500 8.500 93 18.500 93 34C93 61 65 79 50 91Z"), MADDER)
    d = depth(whole)
    p.cell(edge(d - 5.2), IVORY)
    p.cell(edge(d - 9.6), "#a32c2e", under=rays(50, 88, 84) * 0.55 + ripples(50, 88, 7.5, 21, 0.22) * 0.45)
    # a rope round it: short slanting strands across the pale band
    for q, t in ring_of(max(outline(d - 7.4), key=len), 2.55):
        p.line(np.array([q - t * 1.5, q + t * 1.5]), w=0.7)
    # two sprigs that meet
    for flip in (False, True):
        stem = smooth([(50, 79), (43.5, 69), (37, 58), (32.5, 45), (32, 31)], closed=False)
        put = lambda pts: np.array([(100 - x, y) for x, y in pts]) if flip else np.asarray(pts)
        p.line(put(stem), w=0.95, taper=(0, 0.5))
        for k, (i, side) in enumerate([(8, 1), (13, -1), (18, 1), (23, -1), (28, 1), (33, -1)]):
            x, y = stem[i]
            l = leaf(x, y, (-30 + 58 * side) - k * 2 + 6, 10.5 - k * 0.55, 4.6 - k * 0.2, veins=0)
            p.cell([put(r) for r in l["whole"]], BUTTER, wall=0.8)
            p.line(put(l["rib"][:30]), w=0.45, taper=(0, 0.6))
        p.beads([put([stem[-1]])[0]], 1.5)


def ring_of(line, gap):
    """Even places along a closed line, and a slanting direction across it at each."""
    q = along(line, gap)
    t = np.roll(q, -1, 0) - np.roll(q, 1, 0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    n = np.stack([-t[:, 1], t[:, 0]], 1)
    s = (t * 0.55 + n) / np.linalg.norm(t * 0.55 + n, axis=1, keepdims=True)
    return zip(q, s)


def star(p):
    p.cell(circle(50, 50, 30), INK)
    p.beads([tuple(np.array([50 + 26 * math.cos(a), 50 + 26 * math.sin(a)])) for a in np.arange(48) * math.pi / 24], 0.55)
    p.cell(circle(50, 50, 22.5), PETROL, under=ripples(50, 50, 3.4, 16, 0.18))

    def points(turn, long, waist, light, dark):
        for k in range(4):
            a = math.radians(turn + 90 * k)
            at = lambda r, b: (50 + r * math.sin(b), 50 - r * math.cos(b))
            tip, l, r = at(long, a), at(waist, a - math.pi / 4), at(waist, a + math.pi / 4)
            p.cell([np.array([(50, 50), l, tip])], light)
            p.cell([np.array([(50, 50), r, tip])], dark)
            # the dark side is hatched, the way an engraver shades it
            p.line(*[np.array([np.array((50, 50)) + (np.array(tip) - 50) * s, np.array(r) + (np.array(tip) - r) * s]) for s in np.linspace(0.12, 0.86, int(long / 4))], w=0.42)

    points(45, 36, 12, DUSK, PETROL)
    points(0, 46.5, 12.5, IVORY, SAFFRON)
    p.cell(circle(50, 50, 5.4), MADDER)
    p.beads([(50, 50)], 2.4)


def moon(p):
    p.cell(circle(50, 50, 45.5), PETROL)
    # the days of a moon, round the edge
    p.beads([(50 + 42.2 * math.cos(a), 50 + 42.2 * math.sin(a)) for a in np.arange(56) * math.pi / 28], 0.62)
    p.cell(circle(50, 50, 38.8), INK, under=rays(57, 45, 150) * 0.5)
    out, bite = dots(circle(47.5, 51.5, 33)), dots(circle(60.5, 44.5, 27.5))
    c = p.cell(np.clip(out - bite, 0, 1), IVORY)
    # shaded along its inner side with fine cut lines
    for a in np.arange(78, 262, 3.1):
        r = math.radians(a)
        q = np.array([60.5 + 27.5 * math.cos(r), 44.5 + 27.5 * math.sin(r)])
        far = 7.8 * math.sin(math.radians((a - 78) / 184 * 180)) ** 0.8 * (0.72 + 0.28 * (round(a / 3.1) % 2))
        p.line(np.array([q, q + far * np.array([math.cos(r), math.sin(r)])]), w=0.42, taper=(0, 0.8), inside=c)
    # a few quiet seas
    for x, y, r in [(24.5, 60, 3.0), (31, 72.5, 2.1), (22.5, 47, 1.7), (43, 79, 1.4)]:
        p.cell(circle(x, y, r), SAND, wall=0.55)
    # stars
    for x, y, r in [(62, 36, 6.2), (72.5, 56, 3.6), (52, 54, 2.8)]:
        for turn in (0, 90):
            p.brass([np.array([(x - 0.9, y), (x, y - r), (x + 0.9, y), (x, y + r)]) if turn == 0 else np.array([(x, y - 0.9), (x + r, y), (x, y + 0.9), (x - r, y)])])
    p.beads([(58, 23), (76, 41), (62, 66), (70, 70), (49, 40), (80, 57)], 0.75)


def sun(p):
    at = lambda r, a: np.array([50 + r * math.sin(a), 50 - r * math.cos(a)])
    p.cell(circle(50, 50, 28), CLAY)
    for k in range(12):
        # flames, that sway
        a = math.radians(15 + 30 * k)
        s = np.linspace(0, 1, 40)
        sway = 0.075 * np.sin(s * 2 * math.pi) * (0.3 + s)
        w = 0.105 * (1 - s) ** 0.75
        r = 20 + 24.5 * s
        l, m, q = ([at(b, a + o) for b, o in zip(r, off)] for off in (sway - w, sway, sway + w))
        p.cell([np.array(l + q[::-1])], CLAY)
        p.line(np.array(m[5:32]), w=0.5, taper=(0, 0.6))
    for k in range(12):
        a = math.radians(30 * k)
        tip = at(46.5, a)
        p.cell([np.array([at(18, a), at(19, a - 0.2), tip])], BUTTER)
        p.cell([np.array([at(18, a), at(19, a + 0.2), tip])], SAFFRON)
    p.cell(circle(50, 50, 21.5), IVORY)
    p.beads([at(19, a) for a in np.arange(36) * math.pi / 18], 0.8)
    p.cell(circle(50, 50, 16.4), "#d98f2b", under=ripples(50, 50, 3.1, 12, 0.3) * 0.7 + rays(50, 50, 24) * 0.3)
    p.cell(circle(50, 50, 4.6), CLAY)
    p.beads([(50, 50)], 1.9)


def drop(x, y, s):
    return moved(path("M0-6C1.500-3 3.600-.4 3.600 2.200C3.600 4.400 2 6 0 6C-2 6-3.600 4.400-3.600 2.200C-3.600-.4-1.500-3 0-6Z"), x, y, 0, s)


def cloud(p):
    for x, y0, y1, s in [(20, 60, 76, 0.85), (32, 62, 88, 1.05), (44, 62, 74, 0.8), (55, 62, 90, 1.1), (67, 62, 77, 0.85), (79, 60, 85, 0.95)]:
        p.rod(np.array([(x, y0), (x, y1)]), w=1.15)
        p.cell(drop(x, y1, s), PETROL if s > 0.9 else DUSK, wall=1.0)
        p.line(arc(x, y1 + 2 * s, 1.9 * s, 100, 175, 12), w=0.5)
    lobes = [
        (72, 40, 15, DUSK), (26, 41, 14, DUSK), (47, 29, 20, MIST),
        (84, 53.5, 10.5, MIST), (16, 53.5, 10.500, MIST), (64, 48, 15, IVORY), (35, 48, 15.500, IVORY), (50, 55, 11, MIST),
    ]
    base = dots([np.array([(4, 53), (96, 53), (96, 100), (4, 100)])])
    foot = dots(path("M15 64C5 64 2 57 6 50L94 50C98 57 95 64 85 64Z"))
    keep = np.maximum(1 - base, foot)
    for x, y, r, c in lobes:
        m = p.cell(dots(circle(x, y, r)) * keep, c)
        way = 1 if x < 50 else -1
        p.line(curl(x, y + r * 0.1, r * 0.74, 150 if way > 0 else 30, 1.5, way, 0.16), w=0.66, taper=(0.25, 0.2), inside=m)
    p.brass(ribbons([np.array([(14, 63.6), (86, 63.6)])], 1.1))


def ribbons(lines, w):
    return [r for l in lines for r in ribbon(l, w)]


def plant(p):
    # stems first, then the leaves from the back to the front
    root = (50, 66)
    p.brass(path("M43 48L57 48L64 66L36 66Z"))
    leaves = [
        (50, 48, 2, 40, 19, 2, MOSS, LEAF),
        (41, 54, -49, 39, 17, -4, LEAF, SAGE), (59, 55, 50, 38, 17, 4, LEAF, SAGE),
        (40, 62, -82, 33, 15, 8, MOSS, LEAF), (60, 62, 83, 33, 15, -8, MOSS, LEAF),
        (44.5, 61, -21, 26.5, 12.5, -3, SAGE, "#b9c4a0"), (56, 61.5, 24, 24.5, 12, 3, MOSS, LEAF),
    ]
    for x, y, turn, long, wide, bend, a, b in leaves:
        p.line(smooth([root, ((x + root[0]) / 2 + (x - 50) * 0.1, (y + 64) / 2), (x, y)], closed=False), w=1.4)
        l = leaf(x, y, turn, long, wide, bend, veins=8)
        p.cell(l["left"], a)
        p.cell(l["right"], b)
        p.line(l["rib"], w=0.95, taper=(0, 0.4))
        p.line(*l["veins"], w=0.46, taper=(0, 0.7))
    pot = p.cell(path("M29 69L71 69L65.500 93C65 95 64 96 62 96L38 96C36 96 35 95 34.500 93Z"), CLAY)
    band = dots([np.array([(20, 77), (80, 77), (80, 86.500), (20, 86.500)])]) * pot
    p.cell(band, IVORY)
    zig = [(26 + 4 * k, 85.2 if k % 2 else 78.4) for k in range(13)]
    p.line(np.array(zig), w=0.7, inside=band)
    p.beads([(38 + 8 * k, 79.4) for k in range(4)], 0.62)
    p.beads([(34 + 8 * k, 84.2) for k in range(5)], 0.62)
    p.cell(path("M27 62.500L73 62.500C74.500 62.500 75 63.500 74.700 65L74 69.500C73.800 70.500 73 71 72 71L28 71C27 71 26.200 70.500 26 69.500L25.300 65C25 63.500 25.500 62.500 27 62.500Z"), "#c67a52")


def mug(p):
    for pts, c in [([(35, 38), (30, 31), (35, 24), (38, 17), (33, 9), (34, 4.5)], MIST), ([(50, 38), (55, 30), (50, 22), (47, 15), (52, 8), (50, 3.5)], IVORY)]:
        m = p.cell(ribbon(smooth(pts, closed=False), 5.4, (0.5, 0.75)), c, wall=0.95)
    # the handle, with the wall showing through it
    grip = dots(path("M66 46C80 42 92 49 92 61C92 73 80 81 65 80L66 73C76 74 84.500 69 84.500 61C84.500 53.500 77 50.500 66 53Z"))
    p.cell(grip, PETROL)
    p.line(smooth([(68, 49.4), (79, 48.4), (87.6, 54.5), (88.3, 63), (82, 72.500), (72, 76.500)], closed=False), w=0.5, taper=(0.4, 0.4))
    body = p.cell(path("M15 40C15 60 16 74 20 84C22 90 26 94 33 94.500L51 94.500C58 94 62 90 64 84C68 74 69 60 69 40Z"), "#b77a55")
    # dipped in glaze, which ran a little before it set
    dip = p.cell(dots(path("M0 0L100 0L100 72C90 74 73 70 68 71C64 72 62.500 77 59.500 77C56.500 77 56.500 71.500 52 71.500C47.500 71.500 47.500 82 44 82C40.500 82 40.500 73 36 73C31.500 73 32 77.500 28.500 77.500C25 77.500 24 72 19 72C10 72 6 74 0 72Z")) * body, PETROL)
    p.line(*[smooth([(16 + a, y), (30, y + 2.8), (42, y + 3.4), (54, y + 2.8), (68 - a, y)], closed=False) for a, y in [(0, 49), (0.3, 51.2)]], w=0.5, inside=dip)
    r = np.random.default_rng(4)
    p.beads([(x, y) for x, y in zip(r.uniform(19, 65, 26), 56 + 13 * r.random(26) ** 1.2)], 0.42)
    p.line(*[smooth([(18 + a, y), (31, y + 2.2), (42, y + 2.6), (53, y + 2.2), (66 - a, y)], closed=False) for a, y in [(1.5, 85.5)]], w=0.5, inside=body)
    p.cell(circle(42, 40, 27, 6.6), IVORY)
    p.cell(circle(42, 40.6, 23, 4.5), CLAY, under=ripples(42, 34, 2.4))


def cat(p):
    p.cell(ribbon(smooth([(70, 90), (83, 90.5), (92, 83), (92.5, 72), (87, 63.5), (89, 55)], closed=False), 9, (0, 0.6)), SOOT)
    p.cell(path("M31 40C25 52 25 62 26.500 72C27 80 26 86 22.500 90C21 93 23 95 27 95L72 95C82 95 87 87 85 77C82.500 62 73 53 62 46C57 43 53 40 50 37Z"), SOOT)
    p.cell(path("M31 45C27.500 54 28 64 33 72C39 66 45.500 56 46.500 45Z"), IVORY)
    # fur, struck in short lines down the chest
    p.line(*[np.array([(x, y), (x + dx, y + 3.4)]) for x, y, dx in [(33, 55, 0.3), (36.5, 58, 0), (40, 55, -0.4), (34, 61.5, 0.2), (37.5, 63.5, -0.2)]], w=0.45, taper=(0, 0.8))
    p.cell(path("M22 91.500C22 88.500 25 87.500 28.500 87.500C32.500 87.500 35.500 89 35.500 92C35.500 94.500 33 95 28.500 95C24 95 22 94.500 22 91.500Z"), IVORY)
    p.cell(path("M37.500 91.500C37.500 88.500 40.500 87.500 44 87.500C48 87.500 51 89 51 92C51 94.500 48.500 95 44 95C39.500 95 37.500 94.500 37.500 91.500Z"), IVORY)
    p.line(*[np.array([(x, 91.5), (x, 94)]) for x in (26.5, 30.5, 42, 46)], w=0.5)
    p.line(smooth([(36, 74), (36.5, 81), (36, 88)], closed=False), w=0.6, taper=(0.7, 0))
    p.line(smooth([(52, 93), (50.5, 85), (54, 76), (62, 71), (71, 72.5)], closed=False), w=0.75, taper=(0.1, 0.6))
    p.line(smooth([(60, 50), (69, 57), (76, 67), (79.500, 78)], closed=False), w=0.55, taper=(0.6, 0.6))
    p.cell(path("M27 40C33 46 46 46 52 40L53.500 45C46 51.500 33 51.500 26.500 45.500Z"), MADDER)
    head = p.cell(path("M22 6.500C27 9 31.500 12.500 34 16C37 15.200 41.500 15.200 44.500 16C47 12.500 51.500 9 56.500 6.500C58.500 13 59 20 58.500 27C58 38 50 45.500 39.200 45.500C28.500 45.500 20.500 38 20 27C19.500 20 20 13 22 6.500Z"), SOOT)
    p.cell(path("M24.300 11.500C27.500 13.500 29.800 15.500 31 17.500C28 19 25.500 21 24 23.500C23.500 19 23.700 15 24.300 11.500Z"), ROSE, wall=0.7)
    p.cell(path("M54.200 11.500C51 13.500 48.700 15.500 47.500 17.500C50.500 19 53 21 54.500 23.500C55 19 54.800 15 54.200 11.500Z"), ROSE, wall=0.7)
    p.cell(path("M39.200 24C41 30 44.500 33.500 47 36.500C48 40.500 43.500 43 39.200 43C35 43 30.500 40.500 31.500 36.500C34 33.500 37.500 30 39.200 24Z"), IVORY, wall=0.8)
    for s in (-1, 1):
        eye = moved(path("M-4.800 1.200C-2.500-2.800 2-3.200 4.800-1.600C3.200 2.400-1.800 3.200-4.800 1.200Z"), 39.2 + s * 9.3, 27.6, 0, 0.98, flip=s < 0)
        p.cell(eye, SAFFRON, wall=0.8)
        p.cell(circle(39.2 + s * 9.2, 27.3, 0.75, 2.0), SOOT, wall=0)
        p.line(*[np.array([(39.2 + s * 6.5, 37.4 + k * 0.7), (39.2 + s * 17.5, 35 + k * 2.4)]) for k in (0, 1, 2)], w=0.42, taper=(0, 0.7), inside=head)
        p.line(smooth([(39.2, 38.3), (39.2 + s * 2, 40.2), (39.2 + s * 4.2, 39.3)], closed=False), w=0.5)
    p.cell(path("M36.900 34.500C38.500 34 40 34 41.500 34.500C41.300 36 40 37.300 39.200 37.600C38.400 37.300 37.100 36 36.900 34.500Z"), ROSE, wall=0.6)
    p.beads([(39.2, 51)], 2.3)


def petal(turn, s, x, y):
    one = "M0 0C-7-4-14-14-12.500-23C-11.500-29-5-31.500-2-29.500C-.8-28.700-.4-28.500.3-28.500C1-28.500 1.700-28.800 3-29.600C6.500-31.500 12-28.500 12.800-22.500C14-14 7-4 0 0Z"
    veins = [np.array([(0, -5), (k * 1.1, -13), (k * 2.9, -20.5 - 3.5 * math.cos(k * 0.5))]) for k in (-2.6, -1.3, 0, 1.3, 2.6)]
    return moved(path(one), x, y, turn, s), moved([smooth(v, closed=False) for v in veins], x, y, turn, s)


def flower(p):
    stem = smooth([(50, 40), (52, 58), (51, 74), (45, 96)], closed=False)
    p.cell(ribbon(stem, 2.6), LEAF, wall=1.0)
    for x, y, turn, long, wide, bend, a, b in [(50.5, 78, 58, 38, 14, 9, MOSS, LEAF), (49, 85, -62, 35, 13, -8, LEAF, SAGE)]:
        l = leaf(x, y, turn, long, wide, bend, veins=8)
        p.cell(l["left"], a)
        p.cell(l["right"], b)
        p.line(l["rib"], w=0.9, taper=(0, 0.4))
        p.line(*l["veins"], w=0.46, taper=(0, 0.7))
    x, y = 50, 35.5
    for k in range(6):
        s, v = petal(60 * k + 30, 1.05, x, y)
        p.cell(s, ROSE)
        p.line(*v, w=0.5, taper=(0, 0.6))
    for k in range(6):
        s, v = petal(60 * k + 3, 0.84, x, y)
        p.cell(s, BLUSH if k % 2 else "#dcab9d")
        p.line(*v, w=0.46, taper=(0, 0.6))
    p.cell(circle(x, y, 9.4), IVORY)
    ring = [(x + r * math.cos(a), y + r * math.sin(a)) for r, n in [(7.6, 22), (5.9, 16)] for a in np.arange(n) * 2 * math.pi / n]
    p.line(*[np.array([(x + 4 * math.cos(a), y + 4 * math.sin(a)), (x + 7.4 * math.cos(a), y + 7.4 * math.sin(a))]) for a in np.arange(22) * 2 * math.pi / 22], w=0.3)
    p.beads(ring[:22], 0.6)
    p.cell(circle(x, y, 4.7), INK)
    p.beads([(x + 2.6 * math.cos(a), y + 2.6 * math.sin(a)) for a in np.arange(8) * math.pi / 4] + [(x, y)], 0.55)


def lamp(p):
    p.brass(ribbons([np.array([(50, 40), (50, 56)])], 3.2))
    # the chain one pulls
    p.beads([(74, 45 + 1.9 * k) for k in range(8)], 0.95)
    p.cell(drop(74, 64.5, 0.72), MADDER, wall=0.9)
    p.brass(circle(50, 54.5, 5.2, 1.7))
    vase = p.cell(path("M45 55.500L55 55.500C55 60 70 63 70 75C70 84 62 89.500 57 91L43 91C38 89.500 30 84 30 75C30 63 45 60 45 55.500Z"), PETROL)
    # a branch painted round the vase
    branch = smooth([(34, 84), (42, 78), (50, 77.5), (58, 72), (65, 71.5)], closed=False)
    p.line(branch, w=0.75, taper=(0.2, 0.3), inside=vase)
    for i, turn, s in [(6, -60, 8), (10, 160, 8), (15, -20, 9), (20, 130, 8.5), (25, -10, 8.5), (30, 120, 8), (35, 20, 7)]:
        l = leaf(*branch[i], turn, s, 3.8, veins=0)
        p.cell(l["whole"], MIST if i % 2 else SAGE, wall=0.65)
        p.line(l["rib"][:28], w=0.4)
    p.brass(circle(50, 92.3, 11.5, 1.9))
    p.cell(path("M35 93L65 93C66.500 93 67 94 67 95.200C67 96.300 66 97 65 97L35 97C34 97 33 96.300 33 95.200C33 94 33.500 93 35 93Z"), SOOT, wall=0.9)
    m = p.cell(path("M32 7C44 5 56 5 68 7C72 20 78 32 86.500 43.500C64 48.500 36 48.500 13.500 43.500C22 32 28 20 32 7Z"), BUTTER)
    n = 17
    for k in range(n):
        a, b = k / n * 2 - 1, (k + 1) / n * 2 - 1
        f = lambda u, v: (50 + math.sin(u * 1.45) / math.sin(1.45) * np.interp(v, [0, 0.35, 0.7, 1], [18.3, 23.2, 30, 36.8]), 6 + v * 38 + (1 - u * u) * (3.2 * v - 1.4 * (1 - v)))
        s = np.linspace(0, 1, 16)
        pleat = [np.array([f(a, v) for v in s] + [f(b, v) for v in s[::-1]])]
        p.cell(dots(pleat) * m, (BUTTER, "#f0dcae", "#e3bd74")[k % 3], wall=0.6)
    top = np.array([f(u, 0.045) for u in np.linspace(-1, 1, 40)])
    low = np.array([f(u, 0.945) for u in np.linspace(-1, 1, 60)])
    p.cell(dots(ribbon(top, 3.4)) * m, MADDER, wall=0.8)
    p.cell(dots(ribbon(low, 4.6)) * m, MADDER, wall=0.9)
    p.beads(along(low, 3.0, closed=False)[1:-1], 0.7)
    p.beads(along(top, 2.8, closed=False)[1:-1], 0.5)
    p.beads([(50, 4.6)], 1.7)


def book(p):
    quad = lambda *q: [np.array(q, float)]
    # the ribbon that keeps the place
    p.cell(path("M34 84L41 84L41 97.500L37.500 94L34 97.500Z"), MADDER, wall=0.9)
    # the back board, then the pages between, then the front
    p.cell(path("M24 14L84 14C85.500 14 86 14.500 86 16L86 90C86 91.500 85.500 92 84 92L24 92Z"), MOSS)
    p.cell(quad((20, 85), (76, 85), (83, 90), (27, 90)), IVORY, wall=0.7)
    p.cell(quad((76, 11), (83, 16.5), (83, 90), (76, 85)), SAND, wall=0.7)
    p.line(*[np.array([(76 + k * 1.75, 11 + k * 1.4 + 1), (76 + k * 1.75, 85 + k * 1.25)]) for k in (1, 2, 3)], w=0.42)
    p.line(*[np.array([(20 + k * 1.75, 85 + k * 1.25), (76 + k * 1.75, 85 + k * 1.25)]) for k in (1, 2, 3)], w=0.42)
    p.cell(path("M17 5L75 5C77 5 78 6 78 8L78 83C78 85 77 86 75 86L17 86C15 86 14 85 14 83L14 8C14 6 15 5 17 5Z"), "#33543f")
    p.cell(quad((14, 4), (22.500, 4), (22.500, 87), (14, 87)), MOSS)
    for y in (13, 16, 32, 35, 55, 58, 75, 78):
        p.line(np.array([(14, y), (22.5, y)]), w=0.6)
    # gilt: two frames, corners, and in the middle a moon over a sprig
    frame = lambda x0, y0, x1, y1: np.array([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], float)
    p.line(frame(26, 9, 74, 82), w=0.85)
    p.line(frame(28.4, 11.4, 71.6, 79.6), w=0.42)
    for fx, fy in [(28.4, 11.4), (71.6, 11.4), (28.4, 79.6), (71.6, 79.6)]:
        sx, sy = (1 if fx < 50 else -1), (1 if fy < 50 else -1)
        p.line(*[arc(fx, fy, r, *((0, 90) if (sx, sy) == (1, 1) else (90, 180) if (sx, sy) == (-1, 1) else (270, 360) if (sx, sy) == (1, -1) else (180, 270)), 20) for r in (5, 7.4)], w=0.5)
        p.beads([(fx + sx * 2.6, fy + sy * 2.6)], 0.95)
    oval = p.cell(circle(50, 45.5, 15.8, 25), INK, wall=1.0)
    p.line(circle(50, 45.5, 14, 23.2)[0], w=0.42)
    p.brass(np.clip(dots(circle(50, 32.5, 6.2)) - dots(circle(52.8, 31, 5.2)), 0, 1))
    for q, r in [((58.5, 38.5), 0.75), ((41.5, 29), 0.6), ((55.5, 25), 0.5), ((60, 47), 0.5)]:
        p.beads([q], r)
    stem = smooth([(50, 65.5), (50.4, 57), (50, 46)], closed=False)
    p.line(stem, w=0.8, taper=(0, 0.4))
    for k, y in enumerate((62, 57.5, 53, 49)):
        for s in (-1, 1):
            l = leaf(50.2, y, s * 52, 8.6 - k * 1.1, 3.4 - k * 0.3, veins=0)
            p.brass(l["whole"])
    l = leaf(50, 47.5, 0, 6, 2.6, veins=0)
    p.brass(l["whole"])


def note(p):
    lean = -10.5 / 42
    # the stems, then the beam, which is a little row of keys
    for x, y0, y1 in [(37.5, 22, 76), (83.5, 11, 65)]:
        p.cell([np.array([(x - 4.4, y0), (x, y0), (x, y1), (x - 4.4, y1)], float)], PLUM)
    at = lambda u, v: (33.1 + u * 50.4, 20.5 + u * 50.4 * lean + v * 17)
    band = lambda u0, u1, v0, v1: [np.array([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)])]
    p.cell(band(0, 1, -0.02, 1), PLUM)
    keys = 11
    for k in range(keys):
        p.cell(band(0.03 + 0.94 * k / keys, 0.03 + 0.94 * (k + 1) / keys, 0.17, 0.86), IVORY, wall=0.55)
    for k in range(keys - 1):
        if k % 7 not in (2, 6):
            u = 0.03 + 0.94 * (k + 1) / keys
            p.cell(band(u - 0.024, u + 0.024, 0.17, 0.58), SOOT, wall=0.45)
    for x, y in [(21, 79), (67, 68)]:
        p.cell(circle(x, y, 17.2, 13, 22), PLUM)
        p.cell(circle(x, y, 13.6, 9.6, 22), "#74405f", under=ripples(x - 3, y + 2, 1.5) * 0.45 + rays(x - 3, y + 2, 26) * 0.55)
        p.beads([(x - 3, y + 2)], 1.3)


def candle(p):
    # what it lights: a disc of clear enamel over struck rays
    p.cell(circle(46, 30, 26.5), "#e2ad4a", under=rays(46, 28, 60) * 0.75 + ripples(46, 28, 4.4) * 0.25)
    p.line(circle(46, 30, 24.2)[0], w=0.45)
    # the dish, and a ring to carry it by
    ring = np.clip(dots(circle(84.5, 80, 11.5)) - dots(circle(84.5, 80, 6.2)), 0, 1)
    p.cell(ring, PETROL)
    p.cell(path("M9 78C12 88 21 94 31 95.500L58 95.500C68 94 76.500 88 79.500 78Z"), PETROL)
    p.line(smooth([(16, 84.500), (30, 89.500), (44, 91), (59, 89.500), (73, 84.500)], closed=False), w=0.6, taper=(0.3, 0.3))
    p.line(smooth([(22, 90), (33, 93), (44, 93.8), (56, 93), (67, 90)], closed=False), w=0.45, taper=(0.3, 0.3))
    p.cell(circle(44.2, 78, 35.6, 5.4), "#3b6d79")
    p.cell(circle(46, 77.6, 17, 3.4), SOOT)
    body = p.cell(path("M34.500 45C34.500 42 57.500 42 57.500 45L57.500 77C57.500 80 34.500 80 34.500 77Z"), IVORY)
    p.cell(dots([np.array([(50.500, 40), (60, 40), (60, 82), (50.500, 82)], float)]) * body, SAND, wall=0.55)
    p.line(*[np.array([(x, a), (x, b)]) for x, a, b in [(53, 52, 74), (55.2, 49, 77)]], w=0.42, taper=(0.5, 0.5))
    # wax that ran down
    p.cell(path("M33 45.500C33 41.500 38 40.500 46 40.500C54 40.500 59 41.500 59 45.500C59 50 57 49 56 52C55 55.500 52.500 55.500 52 51.500C51.600 49 50 49 49 51.500C48 55 48.500 64 45.500 64C42.500 64 43.500 55 42 52.500C41 50.500 39.500 51 39 54C38.300 57.500 35.500 57 35 53C34.600 49.500 33 49.500 33 45.500Z"), "#f6f0e2")
    p.brass(ribbons([smooth([(46, 43), (46.4, 39), (45.6, 35)], closed=False)], 1.5))
    p.cell(path("M46 10C48.500 17 55.500 22 55.500 30.500C55.500 36 51.500 39.500 46 39.500C40.500 39.500 36.500 36 36.500 30.500C36.500 24 44 19 46 10Z"), CLAY)
    p.cell(path("M46.300 18.500C47.500 23.500 52 26.500 52 32C52 36 49.500 38.200 46 38.200C42.500 38.200 40 36 40 32C40 27.500 45 24 46.300 18.500Z"), SAFFRON, wall=0.8)
    p.cell(path("M46.200 27C47 30 49 31.500 49 34.300C49 36.500 47.700 37.600 46 37.600C44.300 37.600 43 36.500 43 34.300C43 31.800 45.500 30 46.200 27Z"), IVORY, wall=0.7)


def rainbow(p):
    cx, cy = 50, 73
    bands = [(44, MADDER), (37.4, CLAY), (30.8, SAFFRON), (24.2, SAGE), (17.6, PETROL)]
    up = lambda r, foot=79: [np.vstack([arc(cx, cy, r, 180, 360, 120), [(cx + r, foot), (cx - r, foot)]])]
    for r, c in bands:
        p.cell(up(r), c)
    p.cell(up(11, 86.5), INK)
    p.beads([(52.5, 65.5), (46, 69.5), (50.5, 75)], 0.7)
    turn = lambda r, n, off=0.0: [(cx + r * math.cos(a), cy + r * math.sin(a)) for a in math.pi + (np.arange(n) + 0.5 + off) * math.pi / n]
    # each band has a small pattern of its own
    p.beads(turn(40.7, 40), 0.55)
    p.line(*[np.array([(cx + (34.1 + d) * math.cos(a), cy + (34.1 + d) * math.sin(a)) for a, d in zip(np.linspace(math.pi, 2 * math.pi, 73), [1.3, -1.3] * 37)])], w=0.5)
    p.line(*[arc(cx, cy, 27.5, 180 + k * 10 + 2, 180 + k * 10 + 8, 8) for k in range(18)], w=0.62)
    for k, (x, y) in enumerate(turn(20.9, 13)):
        a = math.pi + (k + 0.5) * math.pi / 13
        p.line(*[np.array([(x, y), (x + 1.5 * math.cos(a + s * 2.3), y + 1.5 * math.sin(a + s * 2.3))]) for s in (-1, 1)], w=0.5)
    p.line(arc(cx, cy, 14.3, 180, 360, 60), w=0.5)
    for flip in (False, True):
        f = lambda x: 100 - x if flip else x
        for x, y, r, c in [(13, 77, 8.5, MIST), (35.5, 80, 8, MIST), (24, 74.5, 10.5, IVORY)]:
            keep = (Y < 86.8).astype(np.float32)
            m = p.cell(dots(circle(f(x), y, r)) * keep, c)
            way = -1 if flip else 1
            p.line(curl(f(x), y + r * 0.05, r * 0.7, 200 if way > 0 else -20, 1.45, way, 0.18), w=0.6, taper=(0.25, 0.2), inside=m)


def plane(p):
    P = lambda *q: [np.array(q, float)]
    nose, left, fold, keel, mid, right = (95, 9), (4, 40), (35, 57), (42, 86), (49, 66), (76, 88)
    p.rod(smooth([(41, 82), (30, 88), (18, 88), (13, 80), (19, 74), (25, 80), (20, 91), (6, 95)], closed=False), w=1.3, taper=(0, 0.35))
    p.cell(P(nose, fold, keel, mid), DUSK)
    shade = p.cell(P(nose, fold, keel), PETROL)
    p.line(*[np.array([np.array(nose) + (np.array(fold) - nose) * s, np.array(nose) + (np.array(keel) - nose) * s]) for s in np.linspace(0.42, 0.97, 13)], w=0.42, inside=shade)
    far = p.cell(P(nose, mid, right), MIST)
    near = p.cell(P(nose, left, fold), IVORY)
    # the striped edge of an airmail letter, along both wings

    def stripes(a, b, inward, n, m):
        a, b, inward = (np.array(v, float) for v in (a, b, inward))
        d = b - a
        for k in range(2, n):
            s0, s1 = (k + 0.0) / n, (k + 0.55) / n
            lean = d / n * 0.55
            q = P(a + d * s0 + lean, a + d * s1 + lean, a + d * s1 + inward - lean, a + d * s0 + inward - lean)
            p.cell(dots(q) * m, MADDER if k % 2 else PETROL, wall=0.6)

    d = np.array(left, float) - nose
    n1 = np.array([d[1], -d[0]]) / np.linalg.norm(d)
    stripes(np.array(nose) - n1 * 2, np.array(left) - n1 * 2, n1 * 7.6, 15, near)
    line = lambda a, b, off, m: p.line(np.array([np.array(a) + off, np.array(b) + off]), w=0.6, inside=m)
    line(nose, left, n1 * 5.6, near)
    e = np.array(right, float) - nose
    n2 = np.array([-e[1], e[0]]) / np.linalg.norm(e)
    stripes(np.array(nose) - n2 * 2, np.array(right) - n2 * 2, n2 * 7.0, 13, far)
    line(nose, right, n2 * 5.0, far)
    p.line(np.array([nose, (22, 49.5)]), w=0.5, taper=(0, 0.2), inside=near)


def kernel(p, x, y, r, c, seed):
    """One popped corn: round puffs of every size that burst out of each other."""
    g = np.random.default_rng(seed + 40)
    n = int(g.integers(4, 6))
    turn = g.uniform(0, 360)
    puffs = [(x, y, r * 0.6)]
    for k in g.permutation(n):
        a, q = math.radians(turn + 360 / n * k + g.uniform(-14, 14)), r * g.uniform(0.38, 0.6)
        puffs.append((x + (r * 1.04 - q) * math.cos(a), y + (r * 1.04 - q) * math.sin(a), q))
    whole = p.cell(dots([q for a in puffs for q in circle(*a)]), c)
    # each lies partly over the one before it
    for a, b, q in puffs[1:]:
        p.cell(dots(circle(a, b, q * 0.98)) * whole, c, wall=0.62)
        w = math.degrees(math.atan2(b - y, a - x)) + g.uniform(-40, 40)
        p.line(arc(a, b, q * 0.58, w - 45, w + 50, 16), w=0.44, taper=(0.4, 0.4))
    p.metal = np.maximum(p.metal, edge(WALL / 2 - np.abs(depth(whole))))


def popcorn(p):
    pile = [
        (50, 13, 9.5), (35, 19, 10), (65, 18.5, 9), (24.5, 32, 9), (76, 31, 9.5), (51, 27, 10.5),
        (37, 34, 9.5), (64, 34, 10.5), (50, 42, 9), (28, 44, 8.5), (73, 44, 8.5),
    ]
    p.cell(path("M24 34L76 34L76 54L24 54Z"), SAFFRON)
    for k, (x, y, r) in enumerate(pile):
        kernel(p, x, y, r, (IVORY, BUTTER, "#f4e3b8")[k % 3], k)
    box = p.cell(path("M20 45C24 49 28 49 31.400 46C35 50 39 50 42.500 46.500C46 50.500 54 50.500 57.500 46.500C61 50 65 50 68.600 46C72 49 76 49 80 45L72 95L28 95Z"), IVORY)
    n = 9
    for k in range(0, n):
        a, b = k / n, (k + 1) / n
        if k % 2 == 0:
            p.cell(dots([np.array([(19 + 62 * a, 40), (19 + 62 * b, 40), (28 + 44 * b, 97), (28 + 44 * a, 97)])]) * box, MADDER, wall=0.75)
    p.cell(circle(50, 71.5, 13.5, 11), INK, wall=1.1)
    p.line(circle(50, 71.5, 11.6, 9.2)[0], w=0.45)
    spikes = [(50 + r * math.sin(a), 71.5 - r * math.cos(a)) for a, r in zip(np.arange(16) * math.pi / 8, [6.6, 1.7, 3.6, 1.7] * 4)]
    p.brass([np.array(spikes)])
    p.beads([(41.2, 71.5), (58.8, 71.5)], 0.7)


DRAWINGS = {f.__name__: f for f in (heart, star, moon, sun, cloud, plant, mug, cat, flower, lamp, book, note, candle, rainbow, plane, popcorn)}
