# The string of lamps along the top of the wall: a small clear bulb in its socket, unlit and lit, the twisted cloth-covered
# cable (a piece that repeats end to end), and the brass hook it hangs from.
#   bash art/blender.sh art/lamps.py -- <work> [bulbs|cable|hook ...] [scale] [samples]     takes the pictures
#   python3 art/lamps.py <work> src/client/wall/pictures/lamps                              makes what ships
# Everything here is modelled by hand; the room it reflects is a Poly Haven sky picture (CC0), see studio.py.
import math
import os
import sys

import numpy as np

LAMP = (-14, -41, 14, 6)  # the box a lamp is framed in, round the place where the cable goes through it
HOOK = (-9, -15, 9, 9)
PITCH = 11.0  # one full turn of the two strands
TURNS = 8
KINDS = 4  # no two neighbours should be the same bulb


def photograph():
    from studio import aim, brass, bpy, light, look, math, mesh, scene, shoot, stuff, turned, worn

    args = sys.argv[sys.argv.index("--") + 1 :]
    work = args[0]
    words = [a for a in args[1:] if not a.replace(".", "").isdigit()] or ["bulbs", "cable", "hook"]
    scale, samples = ([float(a) for a in args[1:] if a.replace(".", "").isdigit()] + [12, 400])[:2] if len(args) > 1 else (12, 400)
    samples = int(samples)
    rng = np.random.default_rng(7)

    # what is brighter than white has to survive until the bloom is added, so these pictures keep the light as it was
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"

    def keep(name):
        """Take the picture and leave its bare numbers in the work folder."""
        path = os.path.join(work, name + ".exr")
        shoot(path)
        i = bpy.data.images.load(path)
        w, h = i.size
        np.save(os.path.join(work, name + ".npy"), np.array(i.pixels[:], np.float32).reshape(h, w, 4)[::-1])

    def tube(name, path, r, m, around=12, closed=False):
        """A round wire along a line of points."""
        cu = bpy.data.curves.new(name, "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = r
        cu.bevel_resolution = max(1, around // 4)
        s = cu.splines.new("NURBS")
        s.points.add(len(path) - 1)
        for p, at in zip(s.points, path):
            p.co = (*at, 1)
        s.order_u = 3
        s.use_endpoint_u = not closed
        s.use_cyclic_u = closed
        s.resolution_u = 6
        cu.use_fill_caps = True
        cu.materials.append(m)
        o = bpy.data.objects.new(name, cu)
        scene.collection.objects.link(o)
        return o

    def smooth(points, n):
        """A soft line through a few points of a profile."""
        p = np.array(points, float)
        p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
        out = []
        for i in range(1, len(p) - 2):
            for t in np.linspace(0, 1, n, endpoint=False):
                a, b, c, d = p[i - 1 : i + 3]
                out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
        return [tuple(v) for v in out] + [tuple(p[-2])]

    def hung(name, profile, m, parent, steps=96):
        """Turned round an upright axis: the profile is (distance from the axis, how far down)."""
        o = turned(name, profile, m, steps)
        o.rotation_euler = (math.radians(90), 0, 0)
        o.parent = parent
        return o

    if "bulbs" in words:
        light(room=1.15, above=0.8)
        lamp = bpy.data.objects.new("lamp", None)
        lamp.location = (0, 0, 14)
        scene.collection.objects.link(lamp)
        bulb = bpy.data.objects.new("bulb", None)
        bulb.parent = lamp
        scene.collection.objects.link(bulb)

        # the socket: turned bakelite, nearly black, a little brown where the light gets into it
        bakelite = worn(stuff("bakelite", (0.022, 0.013, 0.009), 0.3, 0.0, 0.55), 0.7, 0.1, 0.02)
        hung("socket", smooth([(0.02, -2.5), (1.6, -2.3), (2.7, -1.4), (3.4, 0.2), (3.7, 2.2), (3.75, 3.4), (3.75, 7.4), (3.8, 7.6), (4.35, 7.8), (4.5, 8.3), (4.5, 9.6), (4.3, 10.2), (3.7, 10.3), (3.5, 9.9)], 5), bakelite, lamp)
        # two fine rings are cut into it
        for d in (4.6, 5.5):
            ring = hung("cut", [(3.74 + 0.16 * math.sin(a), d + 0.2 * math.cos(a)) for a in np.linspace(0, 2 * math.pi, 12)], bakelite, lamp)
        # and across the top the sleeve the cable is clamped in
        sleeve = turned("sleeve", smooth([(1.6, -4.9), (1.95, -4.8), (2.1, -4.4), (2.15, -3.8), (2.3, 0), (2.15, 3.8), (2.1, 4.4), (1.95, 4.8), (1.6, 4.9)], 4), bakelite, 64)
        sleeve.rotation_euler = (0, math.radians(90), 0)
        sleeve.parent = lamp

        cap = brass(0.26)
        hung("cap", smooth([(3.3, 9.6), (3.5, 10.4), (3.3, 10.8), (3.55, 11.2), (3.32, 11.6), (3.55, 12.0), (3.3, 12.4), (3.5, 12.8), (3.75, 13.2), (3.6, 13.6)], 5), cap, bulb)

        # the glass is blown thin, and ends in the little tip where it was melted shut
        shape = smooth([(3.35, 12.6), (3.5, 14.0), (4.5, 16.4), (6.5, 19.0), (8.2, 21.8), (8.95, 24.8), (8.8, 27.8), (7.7, 30.7), (5.7, 33.0), (3.2, 34.4), (1.35, 34.95), (0.8, 35.3), (0.66, 35.8), (0.4, 36.15), (0.02, 36.25)], 7)
        glass = stuff("glass", (0.995, 0.985, 0.965), 0.0, 0.0, 0.5, Transmission_Weight=1.0, IOR=1.5)
        blown = hung("glass", shape, glass, bulb, 160)
        inner = hung("glass inside", [(max(0.02, r - 0.22), d - 0.22 * min(1, max(0, (d - 27) / 8)) ) for r, d in shape][::-1], glass, bulb, 160)
        for g in (blown, inner):
            g.visible_shadow = False
        # nothing blown is quite round
        for g in (blown, inner):
            for v in g.data.vertices:
                a = math.atan2(v.co.y, v.co.x)
                k = 1 + 0.012 * math.sin(2 * a + v.co.z * 0.11) + 0.006 * math.sin(3 * a - v.co.z * 0.3)
                v.co.x *= k
                v.co.y *= k

        # the stem that carries the wires, and the filament strung up and down between them
        hung("stem", smooth([(1.9, 13.0), (1.2, 14.5), (0.95, 17.0), (1.0, 18.6), (0.6, 19.1), (0.02, 19.2)], 5), glass, bulb, 48).visible_shadow = False
        wire = stuff("wire", (0.5, 0.45, 0.4), 0.35, 1.0)
        dn = lambda x, d, z: (x, -d, z)
        for s in (-1, 1):
            tube("lead", [dn(0.5 * s, 14, 0), dn(0.5 * s, 18.4, 0), dn(1.1 * s, 19.2, 0), dn(2.0 * s, 20.0, 0)], 0.13, wire).parent = bulb
        tube("post", [dn(0, 18.8, 0), dn(0, 24, 0), dn(0.05, 29.4, 0)], 0.14, wire).parent = bulb
        hot = bpy.data.materials.new("hot")
        hot.use_nodes = True
        nt = hot.node_tree
        nt.nodes.clear()
        e = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(e.outputs[0], nt.nodes.new("ShaderNodeOutputMaterial").inputs[0])

        # One long thread, up and down round a cage of little hooks. Each stretch bows out a bit, none as much as the next:
        # it has hung there hot for years.
        filaments = []
        for kind in range(KINDS):
            stretches = 8
            path = []
            for i in range(stretches):
                a = 2 * math.pi * (i + 0.5) / stretches * 0.95 + rng.normal(0, 0.06)
                top, foot = 20.1 + rng.normal(0, 0.25), 29.2 + rng.normal(0, 0.3)
                bow = rng.uniform(0.25, 0.75)
                lean = rng.normal(0, 0.1)
                for t in (0, 0.12, 0.35, 0.6, 0.85, 1):
                    t = 1 - t if i % 2 else t
                    r = 2.3 + 0.75 * t + bow * math.sin(math.pi * t)
                    path.append(dn(r * math.cos(a + lean * t), top + (foot - top) * t, r * math.sin(a + lean * t)))
            f = tube("filament", path, 0.105, hot, 8)
            f.parent = bulb
            f.hide_render = True
            filaments.append(f)

        inside = bpy.data.lights.new("inside", "POINT")
        inside.shadow_soft_size = 3.0
        inside.color = (1, 0.47, 0.14)
        o = bpy.data.objects.new("inside", inside)
        o.parent = bulb
        o.location = dn(0, 24.5, 0)
        o.visible_camera = False
        o.visible_transmission = False
        o.visible_glossy = False

        # The wall is seen through the glass, straight and by way of every bend and mirror in it, and what colour it is only
        # the browser knows. So the wall gets a picture of its own: nothing shines but the wall, and what arrives here is how
        # much of it shows in every spot. In the other pictures it is black.
        plaster = bpy.data.materials.new("plaster")
        plaster.use_nodes = True
        nt = plaster.node_tree
        nt.nodes.clear()
        shine = nt.nodes.new("ShaderNodeEmission")
        nt.links.new(shine.outputs[0], nt.nodes.new("ShaderNodeOutputMaterial").inputs[0])
        behind = mesh("behind", [(-3000, -3000, 0), (3000, -3000, 0), (3000, 3000, 0), (-3000, 3000, 0)], [(0, 1, 2, 3)], plaster, False)
        behind.visible_camera = behind.visible_diffuse = behind.visible_shadow = False
        # and to its left and right something dark, as a photographer of glass would put there: clear glass is drawn by its
        # edges, and against a pale wall those are dark
        for x in (-46, 46):
            card = mesh("card", [(x, -110, -40), (x, 60, -40), (x, 60, 44), (x, -110, 44)], [(0, 1, 2, 3)], stuff("card", (0.05, 0.045, 0.04), 1.0, 0.0, 0.0), False)
            card.visible_camera = card.visible_diffuse = card.visible_shadow = False
        # The next lamps along the string light its socket. What is seen of them in its glass is far less, a small glint at
        # either side, so those are lights of their own.
        matt, clear = bpy.data.collections.new("matt"), bpy.data.collections.new("clear")
        for o in lamp.children_recursive:
            if o.type in ("MESH", "CURVE"):
                (clear if o.data.materials[0] == glass else matt).objects.link(o)
        others = []
        for x, to, energy, r in ((-33, matt, 1.1e5, 5), (33, matt, 1.1e5, 5), (-33, clear, 130, 1.8), (33, clear, 130, 1.8)):
            l = bpy.data.lights.new("next", "POINT")
            l.shadow_soft_size = r
            l.color = (1, 0.5, 0.17)
            n = bpy.data.objects.new("next", l)
            n.location = (x, -25, 16)
            n.visible_camera = n.visible_transmission = False
            n.light_linking.receiver_collection = to
            scene.collection.objects.link(n)
            others.append((l, energy))

        def neighbours(k):
            for l, energy in others:
                l.energy = energy * k

        world = scene.world.node_tree.nodes["Background"].inputs[1]
        above = bpy.data.lights["above"]
        day = (world.default_value, above.energy)
        x0, y0, x1, y1 = LAMP
        look(x0, y0, x1, y1, scale, samples)
        for kind in range(KINDS):
            for i, f in enumerate(filaments):
                f.hide_render = i != kind
            bulb.rotation_euler = (0, math.radians((0, 63, 131, 208)[kind]), 0)
            lamp.rotation_euler = (0, math.radians((0, 9, -7, 4)[kind]), 0)
            # how much of the wall shows through
            neighbours(0)
            e.inputs[1].default_value = world.default_value = above.energy = inside.energy = 0
            shine.inputs[1].default_value = 1
            keep(f"clear{kind}")
            shine.inputs[1].default_value = 0
            # by day only a thread of orange
            e.inputs[0].default_value = (1, 0.27, 0.05, 1)
            e.inputs[1].default_value = 0.42
            world.default_value, above.energy = day
            keep(f"unlit{kind}")
            # at night it is the only thing that lights itself: the room round it is dim, and what it shines on is its own socket
            e.inputs[0].default_value = (1, 0.58, 0.22, 1)
            e.inputs[1].default_value = 90
            world.default_value, above.energy = day[0] * 0.16, day[1] * 0.1
            inside.energy = 9000
            neighbours(1)
            keep(f"lit{kind}")


    def alone():
        """Put away what was photographed before."""
        for o in list(scene.collection.objects):
            bpy.data.objects.remove(o)

    if "cable" in words:
        alone()
        light(room=1.0, above=1.0)
        # Two strands wound round each other, each in a braided cotton sleeve. The braid is really there, thread by thread:
        # it is what makes it cloth and not a painted tube. Every number that goes round fits the length of the piece a
        # whole number of times, so that one end carries on where the other stops.
        long = PITCH * TURNS
        strand, off = 0.86, 0.8
        around, along = 80, int(TURNS * 130)
        threads, rows = 10, 110  # how many threads side by side round a strand, and crossings along the piece
        cloth = bpy.data.materials.new("cloth")
        cloth.use_nodes = True
        nt = cloth.node_tree
        b = nt.nodes["Principled BSDF"]
        b.inputs["Roughness"].default_value = 0.85
        b.inputs["Sheen Weight"].default_value = 0.35
        b.inputs["Sheen Roughness"].default_value = 0.4
        c = nt.nodes.new("ShaderNodeAttribute")
        c.attribute_name = "thread"
        nt.links.new(c.outputs["Color"], b.inputs["Base Color"])
        dye = rng.normal(1, 0.16, (2, 2, threads))
        for which in (0, 1):
            # a little more than the piece itself at both ends, so that nothing is seen to stop
            n = along + along // TURNS * 2 + 1
            u = (np.arange(n) - along // TURNS) / along  # 0 to 1 is the piece
            v = np.arange(around) / around
            U, V = np.meshgrid(u, v, indexing="ij")
            # two families of threads, one running each way, over and under each other
            p = U * rows + V * threads
            q = U * rows - V * threads
            over = np.sin(math.pi * p) * np.sin(math.pi * q) > 0
            ridge = np.where(over, np.abs(np.cos(math.pi * (p - 0.5))), np.abs(np.cos(math.pi * (q - 0.5))))
            crown = np.where(over, np.abs(np.sin(math.pi * q)), np.abs(np.sin(math.pi * p)))
            wobble = 0.03 * np.sin(2 * math.pi * (U * 5 + which * 0.4)) + 0.02 * np.sin(2 * math.pi * (U * 11 + V))
            r = strand * (1 + wobble) + 0.1 * (ridge**0.6 * (0.55 + 0.45 * crown)) - 0.05
            a = 2 * math.pi * (U * TURNS + which / 2)
            # the middle of the strand, and the two ways out from it, square to where it is going
            slope = 2 * math.pi * off / PITCH
            k = 1 / math.sqrt(1 + slope * slope)
            out = np.stack([np.zeros_like(a), np.cos(a), np.sin(a)], -1)
            side = np.stack([-slope * k * np.ones_like(a), -np.sin(a) * k, np.cos(a) * k], -1)
            t = 2 * math.pi * V
            at = np.stack([U * long, off * np.cos(a), off * np.sin(a)], -1) + r[..., None] * (np.cos(t)[..., None] * out + np.sin(t)[..., None] * side)
            verts = at.reshape(-1, 3)
            i, j = np.meshgrid(np.arange(n - 1), np.arange(around), indexing="ij")
            j1 = (j + 1) % around
            faces = np.stack([i * around + j, i * around + j1, (i + 1) * around + j1, (i + 1) * around + j], -1).reshape(-1, 4)
            o = mesh("strand", verts, faces.tolist(), cloth)
            # dark brown cotton with one straw-coloured thread each way, and no two threads dyed quite alike
            one, two = np.floor(p).astype(int) % threads, np.floor(q).astype(int) % threads
            shade = np.where(over, dye[which, 0][one], dye[which, 1][two])[..., None]
            fleck = np.where(over, one == 2, two == 6)[..., None]
            colour = np.where(fleck, np.array([0.34, 0.23, 0.12]), np.array([0.05, 0.033, 0.024])) * shade * (0.45 + 0.55 * ridge[..., None])
            at = o.data.color_attributes.new("thread", "FLOAT_COLOR", "POINT")
            at.data.foreach_set("color", np.concatenate([np.clip(colour, 0.004, 1), np.ones((*colour.shape[:2], 1))], -1).astype(np.float32).ravel())
        look(0, -2.4, long, 2.4, scale * 0.75, samples)
        keep("cable")

    if "hook" in words:
        alone()
        light(room=1.0, above=0.9)
        m = brass(0.22)
        # an old cup hook: a small turned rose against the plaster, and the hook that comes out of it and turns up at the end
        turned("rose", smooth([(5.6, 0.0), (5.7, 0.5), (5.3, 1.0), (4.7, 1.1), (4.45, 1.5), (4.3, 2.0), (3.4, 2.5), (2.3, 2.8), (1.7, 3.4), (1.3, 4.2), (0.9, 4.4), (0.02, 4.4)], 5), m)
        bend = [(0, 0, 3.0), (0, 0, 6.0), (0, -0.4, 8.0), (0, -3.0, 9.6), (0, -7.0, 10.6), (0, -9.8, 13.0), (0, -10.2, 16.0), (0, -8.6, 18.6), (0, -5.6, 19.6)]
        tube("bend", bend, 0.95, m, 24)
        o = turned("tip", smooth([(0.02, 1.35), (0.7, 1.15), (1.25, 0.5), (1.3, -0.2), (1.0, -0.9), (0.8, -1.5)], 5), m, 48)
        o.rotation_euler = (math.radians(-90 + 14), 0, 0)
        o.location = (0, -5.0, 19.7)
        x0, y0, x1, y1 = HOOK
        look(x0, y0, x1, y1, scale, samples)
        keep("hook")


def finish():
    from PIL import Image

    work, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    load = lambda n: np.load(os.path.join(work, n + ".npy"))
    screen = lambda x: np.where(x <= 0.0031308, 12.92 * x, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)

    def soft(a, r):
        """Blurred, one colour at a time, without rounding anything."""
        n = int(r * 3) + 1
        k = np.exp(-0.5 * (np.arange(-n, n + 1) / r) ** 2)
        k /= k.sum()
        for axis in (0, 1):
            a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, n), k, "same")[n:-n], axis, a)
        return a

    def film(x, white=1.0):
        """As a camera takes it: true up to the middle, and rolling off before it burns out."""
        knee = 0.7
        return np.where(x < knee, x, knee + (white - knee) * (1 - np.exp(-(np.maximum(x, knee) - knee) / (white - knee))))

    def clear(rgb, a):
        """From light laid over whatever is behind (as Blender gives it) to a colour and how much of it covers."""
        a = np.clip(np.maximum(a, rgb.max(-1)), 0, 1)
        c = np.clip(rgb / np.maximum(a, 1e-4)[..., None], 0, 1)
        return np.concatenate([screen(c), a[..., None]], -1)

    def save(name, a, width, **kw):
        # shrunk with its colours weighted by how much they cover, or a pale line would run round every edge
        h = round(a.shape[0] * width / a.shape[1])
        p = [Image.fromarray(x.astype(np.float32)).resize((width, h), Image.LANCZOS) for x in np.moveaxis(np.concatenate([a[..., :3] * a[..., 3:], a[..., 3:]], -1), -1, 0)]
        p = np.stack([np.asarray(x) for x in p], -1)
        c = np.concatenate([p[..., :3] / np.maximum(p[..., 3:], 1e-3), p[..., 3:]], -1)
        i = Image.fromarray((np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
        i.save(os.path.join(out, name + ".webp"), method=6, **kw)
        print(f"{name}.webp {i.width}x{i.height} {os.path.getsize(os.path.join(out, name + '.webp')) / 1024:.1f} KB")

    per = 6  # pixels to a room unit: enough for the closest look on a dense screen
    # as it is by day, lit, and turned low for a film (seen from the table, and never closely)
    for state, per_state in (("unlit", per), ("lit", per), ("low", 3.5)):
        row = []
        for kind in range(KINDS):
            a = load(f"{'unlit' if state == 'unlit' else 'lit'}{kind}")
            rgb = np.maximum(a[..., :3], 0)
            cover = a[..., 3] - load(f"clear{kind}")[..., :3].mean(-1)
            if state != "unlit":
                px = a.shape[1] / (LAMP[2] - LAMP[0])  # pixels to a unit here
                # (what lights the socket is the next lamp and the wall, and both are warm)
                rgb = rgb * np.where(rgb.max(-1, keepdims=True) < 1, np.array([1.9, 1.45, 1.0]), 1)
                hot = np.minimum(rgb, 30)
                full = 1.0
                if state == "low":
                    # a thread that is hardly warm gives far less light, and what it gives is amber
                    full = 0.3
                    rgb = np.where(rgb.max(-1, keepdims=True) > 1, hot * np.array([0.065, 0.041, 0.021]), rgb * 0.5)
                    hot = rgb * (rgb.max(-1, keepdims=True) > 0.3)
                # The bloom: the light of the thread scatters in the glass and in the eye. A sharp core and a long tail,
                # several widths added up, which is how light falls off, and not one round smudge.
                bloom = sum(k * soft(hot, r * px) for r, k in ((0.4, 0.5), (1.2, 0.5), (2.8, 0.5), (5.0, 0.45)))
                # and it goes no further than this picture does: the wide part of it is painted by the browser
                y, x = np.mgrid[0 : a.shape[0], 0 : a.shape[1]] / px
                x, y = x + LAMP[0], LAMP[3] - y
                bloom *= np.clip((14 - np.hypot(x, (y + 24) * 0.8)) / 5, 0, 1)[..., None] ** 1.5
                # The glass is full of light, and its edge, where one looks along it and not through it, is amber against
                # whatever is behind: that is what makes it a bulb and not a flame.
                glass = a[..., 3] * np.clip((-14 - y) * 2, 0, 1)
                edge = np.clip((cover * glass - 0.08) * 2.6, 0, 1) * (rgb.max(-1) < 0.6)
                cover = np.maximum(cover, 0.95 * edge)
                rgb = rgb + bloom * (1 + 0.5 * glass)[..., None] + full * (glass[..., None] * np.array([0.14, 0.078, 0.024]) + edge[..., None] * np.array([0.36, 0.15, 0.03]))
                rgb = 1 - np.exp(-1.15 * rgb)
            else:
                rgb = film(rgb)
                # seen from across the room its edge is all there is to see of clear glass, so it is drawn a little firmer
                cover = np.where(rgb.max(-1) < 0.5, np.minimum(a[..., 3], cover * 1.5), cover)
            row.append(clear(rgb, cover))
        save(state, np.concatenate(row, 1), round((LAMP[2] - LAMP[0]) * per_state * KINDS), quality=82, alpha_quality=86)
    for name, across in (("cable", PITCH * TURNS), ("hook", HOOK[2] - HOOK[0])):
        a = load(name)
        save(name, clear(film(np.maximum(a[..., :3], 0)), a[..., 3]), round(across * (per + 2)), quality=86, alpha_quality=92)


if __name__ == "__main__":
    if "--" in sys.argv:
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        photograph()
    else:
        finish()
