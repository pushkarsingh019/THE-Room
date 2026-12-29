# The window each person has on the wall, and the candle that stands in it: a small painted casement as a joiner makes them,
# what its old glass reflects, a wax candle in a brass chamberstick, its flame, and the light it throws round itself.
#   bash art/blender.sh art/window.py -- <work> [frame,candle,light,glass] [quick]     takes the photographs
#   python3 art/window.py <work> <pictures>             turns them into what the browser shows (numpy, scipy and Pillow)
#
# The browser stretches the frame to any size by its nine parts: the corners stay as they are, and between them one
# stretch of wood is drawn out to fit (wall/window.css). What is brushed or worn into it comes round again after REPEAT
# units exactly, so it could be repeated as well.
import math
import os
import sys

import numpy as np

SIDE, TOP, FOOT = 28, 28, 40  # how far the frame reaches out round the glass (FRAME in lifelike/run.ts)
IN = 36  # a corner's part of the picture also covers this much of the glass, for the shade that falls on it
REPEAT = 256
W, H = 2 * (SIDE + IN) + REPEAT, TOP + FOOT + 2 * IN + REPEAT
SCALE = 3  # pixels to a room unit
CANDLE = (28 + 58, 29.5, 5)  # where it stands on the sill, from the frame's lower left corner
LEAN = math.radians(8.5)  # we look down on the sill by a little
BOX = (-36, -8, 30, 72)  # what the picture of the candle covers, round the place it stands on
GLOW = (-90, -80, 290, 250)  # what the picture of its light covers, from the frame's lower left corner


# ---------------------------------------------------------------------------------- the photographs


def photograph():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import bpy
    import studio as S
    from mathutils import Matrix

    args = sys.argv[sys.argv.index("--") + 1 :]
    work = os.path.abspath(args[0])
    quick = "quick" in args
    wants = args[1].split(",") if len(args) > 1 and args[1] != "quick" else ["frame", "candle", "light", "glass"]
    rng = np.random.default_rng(7)

    # ---- paint -------------------------------------------------------------------------------------

    class Nodes:
        """Writes a material down in the order it is thought of."""

        def __init__(self, m):
            self.t = m.node_tree
            self.b = self.t.nodes["Principled BSDF"]

        def add(self, kind, out=0, **k):
            n = self.t.nodes.new("ShaderNode" + kind)
            for name, v in k.items():
                if name in ("operation", "noise_dimensions", "samples", "data_type", "blend_type", "interpolation_type"):
                    setattr(n, name, v)
                    continue
                to = n.inputs[int(name[1:])] if name[0] == "i" and name[1:].isdigit() else n.inputs[name.replace("_", " ")]
                if isinstance(v, bpy.types.NodeSocket):
                    self.t.links.new(v, to)
                else:
                    to.default_value = v
            return n.outputs[out]

        def math(self, op, a, b=0.0, c=0.0):
            return self.add("Math", operation=op, i0=a, i1=b, i2=c)

        def step(self, lo, hi, v):
            return self.add("MapRange", interpolation_type="SMOOTHSTEP", Value=v, From_Min=lo, From_Max=hi)

        def blend(self, a, b, f):
            n = self.t.nodes.new("ShaderNodeMix")
            n.data_type = "RGBA"
            for i, v in ((0, f), (6, a), (7, b)):
                if isinstance(v, bpy.types.NodeSocket):
                    self.t.links.new(v, n.inputs[i])
                else:
                    n.inputs[i].default_value = v if i == 0 else (*v, 1)
            return n.outputs[2]

    def painted(along):
        """Oil paint put on with a brush, along the wood. `along` is 0 for what runs across and 1 for what stands up."""
        m = S.stuff("paint" + str(along), (0.8, 0.775, 0.725), 0.4, 0, 0.45)
        n = Nodes(m)
        geo = n.t.nodes.new("ShaderNodeNewGeometry")
        xyz = n.t.nodes.new("ShaderNodeSeparateXYZ")
        n.t.links.new(geo.outputs["Position"], xyz.inputs[0])
        # the length of the wood is wound round a circle, so that after REPEAT units it is back where it began
        turn = n.math("MULTIPLY", xyz.outputs[along], 2 * math.pi / REPEAT)
        r = REPEAT / 2 / math.pi
        across = n.math("MULTIPLY_ADD", xyz.outputs[2], 0.8, xyz.outputs[1 - along])
        each = n.add("ObjectInfo", 5)  # no two pieces of wood were brushed alike
        each = n.math("MULTIPLY", each, 90)

        def noise(s, t, detail=3.0):
            """How it varies: `s` along the wood and `t` across it, in turns to a unit."""
            v = n.add("CombineXYZ", i0=n.math("MULTIPLY", n.math("COSINE", turn), r * s), i1=n.math("MULTIPLY", n.math("SINE", turn), r * s), i2=n.math("MULTIPLY", across, t))
            return n.add("TexNoise", noise_dimensions="4D", Vector=v, W=each, Scale=1.0, Detail=detail)

        bristles = noise(0.022, 1.5, 4)
        strokes = noise(0.03, 0.34, 2)
        # a brush runs dry and is dipped again: the marks come and go
        wet = n.step(0.35, 0.68, noise(0.05, 0.12, 1))
        lumps = noise(0.16, 0.16, 3)
        h = n.math("MULTIPLY", bristles, n.math("MULTIPLY_ADD", wet, 0.8, 0.3))
        h = n.math("ADD", h, n.math("MULTIPLY_ADD", strokes, 0.9, n.math("MULTIPLY", lumps, 0.5)))
        bump = n.t.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 1
        bump.inputs["Distance"].default_value = 0.32
        n.t.links.new(h, bump.inputs["Height"])
        # where hands and cloths have rubbed the edges for years, the paint is thin
        edges = ((0.9, 0.7), (11.8, 0.6), (24.5, 0.6), (W - 0.9, 0.7), (W - 11.8, 0.6), (W - 24.5, 0.6)) if along else ((FOOT - 14.1, 1.5), (H - 4.5, 0.8), (H - 16.4, 0.9))
        edge = 0.0
        for at, wide in edges:
            edge = n.math("MAXIMUM", edge, n.step(wide, wide * 0.3, n.math("ABSOLUTE", n.math("SUBTRACT", xyz.outputs[1 - along], at))))
        spots = noise(0.07, 0.35, 5)
        thin = n.math("MULTIPLY", edge, n.step(0.4, 0.62, spots))
        gone = n.step(1.05, 1.09, n.math("MULTIPLY_ADD", noise(0.55, 0.9, 6), 1.0, n.math("MULTIPLY", n.math("MULTIPLY", edge, n.step(0.5, 0.62, spots)), 0.5)))
        # and dust stays in the corners
        near = n.add("AmbientOcclusion", 1, samples=8, Distance=5.0)
        dust = n.math("MULTIPLY", n.step(0.75, 0.2, near), n.math("MULTIPLY_ADD", lumps, 0.7, 0.25))
        colour = n.blend((0.82, 0.798, 0.75), (0.775, 0.742, 0.675), n.step(0.3, 0.72, noise(0.02, 0.07, 3)))
        colour = n.blend(colour, (0.7, 0.655, 0.56), n.math("MULTIPLY", thin, 0.6))
        colour = n.blend(colour, (0.47, 0.385, 0.28), dust)
        colour = n.blend(colour, (0.5, 0.41, 0.3), gone)
        n.t.links.new(colour, n.b.inputs["Base Color"])
        n.t.links.new(n.add("MapRange", Value=n.math("ADD", bristles, wet), From_Min=0.4, From_Max=1.4, To_Min=0.5, To_Max=0.3), n.b.inputs["Roughness"])
        n.t.links.new(bump.outputs[0], n.b.inputs["Normal"])
        return m

    # ---- wood --------------------------------------------------------------------------------------

    def rounded(points):
        """A profile whose corners (a, z, radius) are eased, as a plane and years of hands leave them."""
        out = []
        for i, p in enumerate(points):
            rad = p[2] if len(p) > 2 else 0
            if not rad or i in (0, len(points) - 1):
                out.append(p[:2])
                continue
            c, a, b = np.array(p[:2], float), np.array(points[i - 1][:2], float), np.array(points[i + 1][:2], float)
            da, db = np.linalg.norm(a - c), np.linalg.norm(b - c)
            a, b = c + (a - c) / da * min(rad, da * 0.49), c + (b - c) / db * min(rad, db * 0.49)
            out += [tuple((1 - t) ** 2 * a + 2 * t * (1 - t) * c + t * t * b) for t in np.linspace(0, 1, 7)]
        return out

    def arc(cx, cz, rx, rz, a0, a1, n=9):
        return [(cx + rx * math.cos(math.radians(a)), cz + rz * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n)]

    def wood(name, profile, place, b0, b1, m):
        """Draw a profile out along a piece of wood. `place` puts (across, height, along) into the picture."""
        k = max(2, round((b1 - b0) / 4))
        # no plank is dead straight: a trace of a bend, which also comes round again after REPEAT
        ph = rng.uniform(0, 6.3, (2, 4))
        bend = lambda b, i: sum(math.sin((j + 1) * b * 2 * math.pi / REPEAT + ph[i, j]) / (j + 1) for j in range(4))
        v = []
        for i in range(k + 1):
            b = b0 + (b1 - b0) * i / k
            da, dz = 0.13 * bend(b, 0), 0.16 * bend(b, 1)
            v += [place(a + da, z + dz, b) for a, z in profile]
        n = len(profile)
        f = [(i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1) for i in range(k) for j in range(n - 1)]
        o = S.mesh(name, v, f, m)
        o.data.set_sharp_from_angle(angle=math.radians(40))
        # every side of it faces out of the wall
        if sum(p.normal.z * p.area for p in o.data.polygons) < 0:
            o.data.flip_normals()
        return o

    left = lambda a, z, b: (a, b, z)
    right = lambda a, z, b: (W - a, b, z)
    top = lambda a, z, b: (b, H - a, z)
    foot = lambda a, z, b: (b, FOOT - a, z)

    def casement(up, over):
        """The frame round a glass that is set back into the wall by 20 units (3.5 cm)."""
        # the edge where wood meets plaster is a dark crack, seen from here
        dark = S.stuff("crack", (0.34, 0.28, 0.22), 0.9)
        for x0, y0, x1, y1 in ((-9, -9, 9, H + 9), (W - 9, -9, W + 9, H + 9), (-9, H - 9, W + 9, H + 9), (-9, -9, W + 9, 9)):
            S.mesh("crack", [(x0, y0, -0.5), (x1, y0, -0.5), (x1, y1, -0.5), (x0, y1, -0.5)], [(0, 1, 2, 3)], dark, False)
        casing = rounded([(0.35, -2), (0.35, 10, 1.5), (11.9, 10.3, 0.5), (12.2, 8.3, 0.2), (12.8, 8.3)]) + arc(14.7, 8.5, 1.8, 1.9, 180, 0) + [(16.6, 6.4), (18.5, -15), (18.6, -18), (19.1, -18)]
        sash = rounded([(19.1, -18), (19.15, -13.9, 0.5), (24.4, -14, 0.35), (24.7, -14.9, 0.1)]) + arc(24.7, -20.4, 3.3, 5.2, 88, 6)
        for side, name in ((left, "left"), (right, "right")):
            wood(name + " casing", casing, side, 27, H - 16.3, up)
            wood(name + " jamb", [(16.6, 6.4), (18.5, -15)], side, H - 18, H, up)
            wood(name + " stile", sash, side, 25, H, up)
        head = rounded([(-0.4, -2), (-0.4, 15.6, 1.5), (4.6, 16, 1.2), (5.4, 12.6, 0.6), (6.6, 12, 0.3), (16.3, 11.8, 1), (16.7, 8, 0.3), (18.4, -15)]) + [(18.6, -18), (19.1, -18)]
        wood("head", head, top, 0, W, over)
        rail = [(a, z - 0.14) for a, z in sash]
        wood("top rail", rail, top, 21, W - 21, over)
        # below the glass: the bottom rail, the sill that slopes a little toward us, and the board under it
        ovolo = [(28 - a, z) for a, z in reversed(sash) if a >= 24.4]
        wood("bottom rail", [(a, z - 0.14) for a, z in ovolo + rounded([(3.6, -14), (7.6, -13.9, 0.5), (7.9, -18)])], foot, 21, W - 21, over)
        sill = rounded([(7.4, -18), (8, -14.6, 0.5), (13.4, 26.5, 1.1), (15, 29.6, 1.6), (24.4, 29.8, 3), (27.6, 26, 1.2), (28.2, 9)])
        wood("sill", sill, foot, 0, W, over)
        board = rounded([(26, 9.4), (35.2, 9.6, 0.4), (35.5, 8, 0.2), (36.1, 8)]) + arc(37.9, 7.8, 1.8, 1.8, 180, 20) + [(40.4, 7), (40.6, -2)]
        wood("board", board, foot, 0, W, over)

    # ---- the candle --------------------------------------------------------------------------------

    def lathe(name, profile, m, steps=160):
        """Turned round an axis that stands up."""
        o = S.turned(name, profile, m, steps)
        for v in o.data.vertices:
            x, y, z = v.co
            v.co = (x, z, -y)
        o.data.update()
        return o

    def wax():
        """A candle that has burned for an evening: a soft rim, higher on one side, a pool, and two runs down its side."""
        m = S.worn(S.stuff("wax", (0.93, 0.862, 0.72), 0.42, 0, 0.42), 0.5, 0.1, 0.06, 3)
        b = m.node_tree.nodes["Principled BSDF"]
        b.subsurface_method = "RANDOM_WALK"
        b.inputs["Subsurface Weight"].default_value = 1
        b.inputs["Subsurface Radius"].default_value = (1.0, 0.58, 0.3)
        b.inputs["Subsurface Scale"].default_value = 8.5
        steps, runs = 220, [(math.pi / 2 + 0.62, 33.0, 0.17, 1.05), (math.pi / 2 - 0.95, 46.5, 0.15, 0.85), (-1.2, 40.0, 0.2, 1.0)]
        rows = 96
        v = []
        for i in range(steps):
            t = 2 * math.pi * i / steps
            away = lambda c: (t - c + math.pi) % (2 * math.pi) - math.pi
            lip = 57.6 + 0.9 * math.sin(t + 0.5) + 0.45 * math.sin(2 * t + 2) + 0.18 * math.sin(5 * t + 1) - sum(1.5 * math.exp(-((away(c) / 0.36) ** 2)) for c, *_ in runs)
            ring = []
            for j in range(rows):
                y = 7 + (lip - 1.3 - 7) * j / (rows - 1)
                r = 6.95 - 0.01 * (y - 7) + 0.05 * math.sin(3 * t + y * 0.21) + 0.04 * math.sin(7 * t - y * 0.34)
                for c, end, wide, thick in runs:
                    d = y - end
                    # it thins out as it runs, and stops in a drop
                    s = 1 / (1 + math.exp(-(d - 0.6) * 2.4))
                    drop = math.exp(-(((d - 2.2) / 2.1) ** 2))
                    w = wide * (1 + 0.45 * drop + 0.08 * math.sin(y * 0.9))
                    r += (thick * (0.62 + 0.012 * d) * s + 0.75 * drop) * math.exp(-((away(c) / w) ** 2))
                ring.append((r, y))
            r = ring[-1][0]
            pool = 55.2
            ring += [(r - 0.12, lip - 0.75), (r - 0.4, lip - 0.28), (r - 0.85, lip), (r - 1.35, lip - 0.12), (r - 1.8, lip - 0.55), (r - 2.15, max(pool + 0.35, lip - 1.3)), (r - 2.5, pool + 0.05), (3.0, pool - 0.05), (1.4, pool), (0.7, pool + 0.35), (0.02, pool + 0.6)]
            v += [(q * math.cos(t), y, q * math.sin(t)) for q, y in ring]
        n = rows + 11
        f = [(i * n + k, i * n + k + 1, ((i + 1) % steps) * n + k + 1, ((i + 1) % steps) * n + k) for i in range(steps) for k in range(n - 1)]
        return S.mesh("wax", v, f, m)

    def candle(power, seen=True):
        """The candle at the origin, standing on y = 0. The flame is drawn afterwards; here it only gives light."""
        gold = S.worn(S.stuff("old brass", (0.6, 0.41, 0.185), 0.3, 1.0), 0.22, 0.13, 0.03, 8)
        dish = [(0.01, 0.5), (12.5, 0.5), (13.4, 0.1), (14.6, 0.1), (15.6, 0.9), (19.6, 1.9), (22.2, 4.4), (22.9, 5.6), (23.3, 5.9), (23.6, 5.7), (23.5, 6.3), (22.9, 6.6), (22.3, 6.2), (21.2, 4.4), (18.8, 2.9), (13, 2.2), (8.2, 2.3)]
        stem = [(8.2, 2.3), (6.6, 2.9), (5.7, 4), (5.5, 5.2), (6.2, 6.1), (7.6, 6.6), (8.3, 7.4), (8.2, 8.2), (7.6, 8.7), (7.45, 9.4), (7.5, 14.5), (7.9, 15.6), (9.2, 16.3), (9.7, 16.8), (9.6, 17.3), (9.0, 17.5), (8.2, 17.1), (7.5, 16.2), (7.4, 10)]
        parts = [lathe("dish", dish, gold), lathe("stem", stem, gold), wax()]
        # the ring you carry it by
        v, k, q = [], 72, 20
        for i in range(k):
            a = 2 * math.pi * i / k
            for j in range(q):
                b = 2 * math.pi * j / q
                r = 5.6 + 0.95 * math.cos(b)
                v.append((-26.6 + r * math.cos(a), 6.6 + r * math.sin(a), 1.5 * math.sin(b)))
        parts.append(S.mesh("ring", v, [(i * q + j, i * q + (j + 1) % q, (i + 1) % k * q + (j + 1) % q, (i + 1) % k * q + j) for i in range(k) for j in range(q)], gold))
        # the wick leans, and its tip glows
        path = [(0, 54.6), (0.05, 57), (0.2, 59.2), (0.7, 61.1), (1.5, 62.4)]
        v = [(x + 0.55 * math.cos(a), y, 0.55 * math.sin(a)) for x, y in path for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)] + [(1.75, 62.7, 0)]
        f = [(i * 12 + j, i * 12 + (j + 1) % 12, (i + 1) * 12 + (j + 1) % 12, (i + 1) * 12 + j) for i in range(4) for j in range(12)] + [(48 + j, 48 + (j + 1) % 12, 60) for j in range(12)]
        parts.append(S.mesh("wick", v, f, S.stuff("char", (0.02, 0.016, 0.013), 0.9)))
        ember = S.stuff("ember", (0.1, 0.02, 0), 0.9, Emission_Color=(1, 0.13, 0.01, 1), Emission_Strength=0.9)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, location=(1.62, 62.5, 0))
        parts.append(bpy.context.object)
        parts[-1].data.materials.append(ember)
        # the flame, as a light
        fire = S.stuff("fire", (0, 0, 0), 1, Emission_Color=(1, 0.62, 0.29, 1), Emission_Strength=power)
        parts.append(lathe("flame", [(0.02, 60), (2.6, 61.5), (3.5, 65), (3.3, 69), (2.3, 75), (1, 81), (0.02, 85)], fire, 32))
        parts[-1].visible_camera = False
        lean = Matrix.Rotation(LEAN, 4, "X")
        for o in parts:
            o.matrix_world = lean @ o.matrix_world
            o.visible_camera = o.visible_camera and seen
        return parts

    def clear():
        for o in list(bpy.data.objects):
            bpy.data.objects.remove(o)

    def white(room, above):
        """The studio's light, but from a window so wide that every stretch of wood gets the same."""
        l = S.light(room, above)
        l.data.energy *= 4
        l.data.size *= 4
        l.location = (W / 2 - 160, 900 + H / 2, 620)

    # ---- one after another -------------------------------------------------------------------------

    low = 48 if quick else 0

    if "frame" in wants:
        clear()
        white(0.8, 0.74)
        casement(painted(1), painted(0))
        # (only the shade that falls on it shows; window.css draws the same again, so that it fits a window of any size)
        shade = S.mesh("shade on the glass", [(24, 36, -20.3), (W - 24, 36, -20.3), (W - 24, H - 24, -20.3), (24, H - 24, -20.3)], [(0, 1, 2, 3)], S.stuff("pane", (0.6, 0.6, 0.6), 0.9), False)
        shade.is_shadow_catcher = True
        S.look(0, 0, W, H, 2 if quick else SCALE, low or 320)
        S.shoot(os.path.join(work, "frame.png"))

    if "candle" in wants:
        for name, room, power in (("candle-day", 0.8, 6), ("candle-night", 0.16, 48)):
            clear()
            S.light(room, room)
            candle(power)
            # what it stands on, for the little shadow where it touches
            m = S.mesh("sill", [(-60, 0, -20), (60, 0, -20), (60, 0, 25), (-60, 0, 25)], [(0, 3, 2, 1)], S.stuff("sill", (0.75, 0.73, 0.68), 0.6), False)
            m.matrix_world = Matrix.Rotation(LEAN, 4, "X")
            m.is_shadow_catcher = True
            S.look(*BOX, 4 if quick else 7, low or 400)
            S.shoot(os.path.join(work, name + ".png"))

    if "light" in wants:
        clear()
        S.scene.world = bpy.data.worlds.new("dark")
        S.scene.world.use_nodes = True
        S.scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0
        casement(painted(1), painted(0))
        plaster = S.stuff("plaster", (0.7, 0.7, 0.7), 0.9)
        for x0, y0, x1, y1 in ((-400, -400, 0, 800), (0, -400, 800, 0)):
            S.mesh("wall", [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], [(0, 1, 2, 3)], plaster, False)
        S.mesh("night", [(20, 30, -20.4), (W, 30, -20.4), (W, H, -20.4), (20, H, -20.4)], [(0, 1, 2, 3)], S.stuff("night", (0, 0, 0), 0.9, 0, 0), False)
        for o in candle(60, seen=False):
            o.matrix_world = Matrix.Translation(CANDLE) @ o.matrix_world
        S.scene.cycles.sample_clamp_indirect = 0
        S.look(*GLOW, 1 if quick else 2, low or 256)
        S.scene.render.image_settings.file_format = "OPEN_EXR"
        S.shoot(os.path.join(work, "light.exr"))
        S.scene.render.image_settings.file_format = "PNG"
        import OpenImageIO as oiio

        np.save(os.path.join(work, "light.npy"), oiio.ImageBuf(os.path.join(work, "light.exr")).get_pixels(oiio.FLOAT))

    if "glass" in wants:
        # Old glass is not flat: it was drawn or blown, and what it reflects swims a little. Behind us is a room with
        # curtains at a tall window, a door, and a few lamps on the wall (the studio's), which is all that is seen in it.
        for name, turn in (("day", 54), ("night", 96)):
            clear()
            S.light(1, 0)
            nt = S.scene.world.node_tree
            grey = next(n for n in nt.nodes if n.type == "RGBTOBW")
            nt.links.new(grey.inputs[0].links[0].from_socket, nt.nodes["Background"].inputs[0])
            next(n for n in nt.nodes if n.type == "MAPPING").inputs["Rotation"].default_value = (math.radians(90), 0, math.radians(turn))
            m = S.stuff("glass", (1, 1, 1), 0.012, 1)
            n = Nodes(m)
            xyz = n.add("TexCoord", 3)
            swim = n.add("TexNoise", Vector=n.add("Mapping", Vector=xyz, Scale=(1, 0.45, 1)), Scale=0.011, Detail=2)
            bump = n.t.nodes.new("ShaderNodeBump")
            bump.inputs["Distance"].default_value = 1.7
            n.t.links.new(swim, bump.inputs["Height"])
            n.t.links.new(bump.outputs[0], n.b.inputs["Normal"])
            S.mesh("glass", [(-260, -195, 0), (260, -195, 0), (260, 195, 0), (-260, 195, 0)], [(0, 1, 2, 3)], m, False)
            cam = S.look(-200, -150, 200, 150, 1.6, low or 128)
            cam.data.type = "PERSP"
            cam.location = (0, 0, 420)
            cam.data.angle = 2 * math.atan(200 / 420)
            cam.data.shift_y = 0.11 if name == "night" else 0  # to have its lamps well inside the picture
            S.scene.render.image_settings.file_format = "OPEN_EXR"
            S.shoot(os.path.join(work, f"glass-{name}.exr"))
            S.scene.render.image_settings.file_format = "PNG"
            import OpenImageIO as oiio

            np.save(os.path.join(work, f"glass-{name}.npy"), oiio.ImageBuf(os.path.join(work, f"glass-{name}.exr")).get_pixels(oiio.FLOAT))


# ---------------------------------------------------------------------------------- the pictures


def smooth(lo, hi, v):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def level(a, first, last, scale):
    """Even out the light along the wood (the first axis), so that one stretch of it can follow another without a step."""
    half = round(12 * scale)
    at = lambda c: np.maximum(a[max(0, c - half) : c + half].mean(0), 1e-3)
    # the same stretch of wood is in both places, so what differs between them is only the light
    one, two = at(first), at(last)
    want = np.sqrt(one * two)
    x = np.arange(a.shape[0], dtype=float).reshape(-1, *[1] * (a.ndim - 1))
    t = np.clip((x - first) / (last - first), 0, 1)
    near = np.where(x < first, smooth(0, IN * scale, x - first + IN * scale), np.where(x > last, 1 - smooth(0, IN * scale, x - last), 1))
    return a * (1 + (want / one * (1 - t) + want / two * t - 1) * near)


def fire(w=24, h=38, s=7):
    """A candle's flame, worked out the way one burns, looking through it from the side: hot soot that glows, brightest
    above the middle; round the wick a dark cone where nothing burns yet; and a thin blue foot where the air comes in."""
    from scipy.interpolate import PchipInterpolator
    from scipy.ndimage import gaussian_filter

    up = (np.arange(h * s, 0, -1) - 0.5) / s - 5  # above the place on the wick where it begins
    t = up / 27
    r = PchipInterpolator([-0.075, -0.05, 0, 0.06, 0.14, 0.24, 0.36, 0.5, 0.64, 0.78, 0.9, 0.97, 1], [0, 0.3, 0.62, 0.82, 0.96, 1, 0.93, 0.78, 0.58, 0.35, 0.15, 0.05, 0])
    wide = np.where((t < -0.075) | (t > 1), 0, 3.5 * r(np.clip(t, -0.075, 1)))[:, None]
    c = np.clip(t, 0, 1)
    axis = 0.35 * c**2.2 + 0.2 * np.sin(c * 4.2 + 3) * c
    x = ((np.arange(w * s) + 0.5) / s - w / 2)[None] - axis[:, None]
    t = t[:, None]
    soot, blue, haze = (np.zeros(x.shape) for _ in range(3))
    for z in np.linspace(-4, 4, 61):
        q = np.sqrt(x**2 + z**2) / np.maximum(wide, 1e-3)
        body = 1 - smooth(0.8, 1.06, q)
        hollow = 1 - 0.97 * (1 - smooth(0.3, 0.95, q)) * (1 - smooth(0.14, 0.46, t))
        soot += body * hollow * smooth(-0.01, 0.36, t) * (1 - 0.55 * smooth(0.72, 1, t)) * 8 / 61
        blue += np.exp(-(((q - 0.93) / 0.1) ** 2)) * (1 - smooth(0.02, 0.26, t)) * smooth(-0.075, -0.04, t) * 8 / 61
        haze += body * (1 - smooth(0.1, 0.42, t)) * smooth(-0.05, 0.05, t) * 8 / 61
    # as a camera sees it: each colour fills up by itself, so the middle is nearly white and the edges stay orange
    dark = np.exp(-1.5 * soot[..., None] * (1, 0.55, 0.165) - 0.42 * blue[..., None] * (0.05, 0.2, 0.85) - 0.13 * haze[..., None] * (0.5, 0.2, 0.05))
    seen = gaussian_filter((1 - dark) ** (1 / 2.2), (0.35 * s, 0.28 * s, 0))
    a = np.clip(seen.max(-1), 0, 1)
    return np.dstack([seen / np.maximum(a, 1e-3)[..., None], a])


def pictures():
    from PIL import Image
    from scipy.ndimage import gaussian_filter

    work, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    read = lambda n: np.asarray(Image.open(os.path.join(work, n + ".png")).convert("RGBA"), float) / 255

    def save(name, a, size=None, **kw):
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
        if size:
            im = im.resize(size, Image.LANCZOS)
        path = os.path.join(out, name + ".webp")
        im.save(path, method=6, **{"quality": 84, "alpha_quality": 80, **kw})
        print(f"{name}.webp {im.width}x{im.height} {os.path.getsize(path) / 1024:.1f} KB")

    # ---- the frame: only the wood. A seam between two of its nine parts must not show, so it reaches to its very edge
    f = read("frame")
    k = f.shape[1] / W
    y, x = (np.mgrid[: f.shape[0], : f.shape[1]] + 0.5) / k
    mid = lambda v, n: v[round((n / 2 - 40) * k) : round((n / 2 + 40) * k)].mean(0)
    print("shade under the top, every 4 units:", [round(float(v), 2) for v in mid(f[..., 3].T, W)[round((TOP + 1) * k) :: round(4 * k)][:14]])
    print("shade beside the left:", [round(float(v), 2) for v in mid(f[..., 3], H)[round((SIDE + 1) * k) :: round(4 * k)][:10]])
    wood = (x < SIDE) | (x > W - SIDE) | (y < TOP) | (y > H - FOOT)
    c = f[..., :3] * f[..., 3:] + np.array((0.3, 0.25, 0.2)) * (1 - f[..., 3:])
    # where it meets the glass there is a line of old putty and dirt
    c *= 1 - 0.42 * smooth(0.9, 0.1, np.maximum(np.maximum(SIDE - x, x - W + SIDE), np.maximum(TOP - y, y - H + FOOT)))[..., None]
    px = lambda v: round(v * k)
    c = level(c, px(TOP + IN), px(TOP + IN + REPEAT), k)
    c = level(c.swapaxes(0, 1), px(SIDE + IN), px(SIDE + IN + REPEAT), k).swapaxes(0, 1)
    save("frame", np.dstack([c, wood]), (W * SCALE, H * SCALE), quality=90)

    # ---- the candle, by day and by its own light
    for name in ("candle-day", "candle-night"):
        c = read(name)
        k = c.shape[1] / (BOX[2] - BOX[0])
        y, x = (np.mgrid[: c.shape[0], : c.shape[1]] + 0.5) / k
        x, y = x + BOX[0], BOX[3] - y
        # the shadow under it ends softly, not where the piece of sill ended that it was photographed on
        soft = 0.8 * smooth(-3.6, -2.2, y) * (1 - smooth(1.6, 2.9, y)) * (1 - smooth(23, 30, np.abs(x + 1)))
        shade = c[..., :3].max(-1) < 0.02
        c[..., 3] *= np.where(shade & (y < 3.2), soft, 1)
        if name == "candle-night":
            # The room is lit by lamps then. Its light is laid over the sill, and so over the dish, but not over what stands
            # before the glass, so the stem between the two is made to go from the one to the other.
            c[..., :3] *= np.array((1.12, 0.96, 0.8)) * (1 - 0.24 * (1 - smooth(10.5, 21, y)) * (y > 10.4))[..., None]
        save(name, c)

    # ---- its flame, in two parts that overlap: the tip bends further than the foot (window.css)
    f = fire()
    t = ((np.arange(f.shape[0], 0, -1) - 0.5) / f.shape[0] * 38 - 5)[:, None] / 27
    save("flame-foot", np.dstack([f[..., :3], f[..., 3] * (1 - smooth(0.6, 0.78, t))]))
    save("flame-tip", np.dstack([f[..., :3], f[..., 3] * smooth(0.3, 0.46, t)]))

    # ---- its light on the wood and the wall, and what the eye and the glass scatter round the flame
    l = np.load(os.path.join(work, "light.npy"))[..., :3]
    k = l.shape[1] / (GLOW[2] - GLOW[0])
    y, x = (np.mgrid[: l.shape[0], : l.shape[1]] + 0.5) / k
    end = np.minimum(np.minimum(x, GLOW[2] - GLOW[0] - x), np.minimum(y, GLOW[3] - GLOW[1] - y))
    r = np.hypot(x + GLOW[0] - CANDLE[0], GLOW[3] - y - CANDLE[1] - 71)
    # what is behind the candle is lit too, but we see the candle there
    c = Image.open(os.path.join(work, "candle-night.png")).convert("RGBA")
    c = Image.fromarray(np.asarray(c)[..., 3] * (np.asarray(c)[..., :3].max(-1) > 4)).resize((round((BOX[2] - BOX[0]) * k), round((BOX[3] - BOX[1]) * k)), Image.LANCZOS)
    behind = Image.new("L", l.shape[1::-1])
    behind.paste(c, (round((CANDLE[0] + BOX[0] - GLOW[0]) * k), round((GLOW[3] - CANDLE[1] - BOX[3]) * k)))
    free = 1 - np.asarray(behind) / 255.0
    warm = lambda r: np.array((1, 0.69, 0.36)) + np.array((0, 0.2, 0.34)) * np.exp(-r / 22)[..., None]
    save("light", np.dstack([warm(r), 0.74 * (1 - np.exp(-l.max(-1) * 11)) * smooth(0, 70, end) * free]), (570, 495), quality=70, alpha_quality=90)
    y, x = (np.mgrid[:256, :256] + 0.5) / 256 * 320 - 160
    r = np.hypot(x, y)
    a = (0.5 * np.exp(-r / 8) + 0.21 * np.exp(-r / 30) + 0.12 * np.exp(-r / 75)) * (1 - smooth(50, 158, r))
    # (a trace of grain, or so soft a light would show as rings)
    a += np.random.default_rng(1).uniform(-0.6, 0.6, a.shape) / 255 * (a > 0.003)
    save("halo", np.dstack([warm(r), a]), quality=70, alpha_quality=100)

    # ---- what the glass reflects: the bright window behind us by day, the lamps by night
    for name, tint, lo, hi in (("day", (0.93, 0.96, 1), 55, 99.5), ("night", (1, 0.6, 0.27), 35, 99.9)):
        g = np.load(os.path.join(work, f"glass-{name}.npy"))[..., :3].astype(float)
        lum = gaussian_filter(g @ (0.3, 0.6, 0.1), 2)
        p, q = np.percentile(lum, (lo, hi))
        a = np.clip((lum - p) / (q - p), 0, 1) ** 0.8
        tint = np.broadcast_to(np.array(tint), (*a.shape, 3))
        if name == "night":
            # A lamp is a hundred times brighter than the wall it hangs on. Old glass draws no edge round it: there is a
            # spark where the flame is, its shade a glow around that, and then only warmth.
            lamps = np.clip(lum / np.percentile(lum, 97) - 1, 0, None)
            spark, glow, warmth = (gaussian_filter(lamps**p, s) for p, s in ((1, 2.2), (0.5, 9), (0.5, 38)))
            spark, glow, warmth = (v / v.max() for v in (spark, glow, warmth))
            a = 0.16 * a + 0.5 * spark + 0.26 * glow + 0.2 * warmth
            tint = tint + np.array((0, 0.2, 0.3)) * spark[..., None]
        save("glass-" + name, np.dstack([tint, a]), (480, 360), quality=60, alpha_quality=88)

    # ---- the tooth of the plaster, which soft pencil only catches on: it comes round again without an edge
    n = 256
    rng = np.random.default_rng(3)
    fy, fx = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n), indexing="ij")
    f = np.hypot(fx, fy)
    band = lambda lo, hi: np.fft.ifft2(np.fft.fft2(rng.normal(size=(n, n))) * np.exp(-((f / hi) ** 2)) * (1 - np.exp(-((f / lo) ** 2)))).real
    unit = lambda v: (v - v.mean()) / v.std()
    tooth = unit(band(0.14, 0.4)) + 0.4 * unit(band(0.04, 0.11)) + 0.4 * unit(band(0.006, 0.022))
    a = 0.62 + 0.38 * smooth(-1.7, 0.5, tooth)
    save("tooth", np.dstack([np.zeros((n, n, 3)), a]), quality=50, alpha_quality=60)


if "--" in sys.argv:
    photograph()
elif __name__ == "__main__":
    pictures()
