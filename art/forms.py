# Shapes that the things in the room are built from, beyond the plain ones in craft.py. All in metres.
import hashlib

import mathutils
from craft import *  # noqa: F403
from mathutils import Vector

KEEP = os.path.expanduser("~/.cache/room-art/kept")


def _uv(o, uvs, name="UVMap"):
    layer = o.data.uv_layers.new(name=name)
    idx = np.empty(len(o.data.loops), dtype=np.int32)
    o.data.loops.foreach_get("vertex_index", idx)
    layer.data.foreach_set("uv", np.asarray(uvs, dtype=np.float32)[idx].ravel())
    return o


def sheet(name, at, nu, nv, mat, round_=False):
    """A surface from a rule: at(u, v) -> (x, y, z), u and v from 0 to 1. `round_` closes it in u."""
    v = [at(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    uv = [(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    w = nu + 1
    f = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(nv) for i in range(nu)]
    o = _uv(add(name, v, f, mat, True), uv)
    if round_:  # the seam is shaded as if it were not there
        k = o.modifiers.new("seam", "WELD")
        k.merge_threshold = 1e-6
    return o


def turned(name, profile, mat, steps=128, wander=0.0, seed=0, fine=0.004):
    """Thrown on a wheel: a profile (radius, height) turned round an upright axis, with a UV map (round, along the
    profile). `wander` metres of unevenness, as hands leave it. `fine` is how closely the profile is followed."""
    pts = [Vector((r, h)) for r, h in profile]
    line = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, math.ceil((b - a).length / fine))
        line += [a.lerp(b, k / n) for k in range(1, n + 1)]
    run = [0.0]
    for a, b in zip(line, line[1:]):
        run.append(run[-1] + (b - a).length)

    def at(u, v):
        p = line[round(v * (len(line) - 1))]
        a = 2 * math.pi * u
        c, s = math.cos(a), math.sin(a)
        r = p.x
        if wander and r > 1e-5:
            r += wander * mathutils.noise.noise(Vector((c * 1.1, s * 1.1, p.y * 14 + seed * 7.3))) * min(1, r / 0.02)
        return (r * c, r * s, p.y + (wander * 0.5 * mathutils.noise.noise(Vector((c, s, seed * 3.1 + 50))) if wander else 0))

    o = sheet(name, at, steps, len(line) - 1, mat, True)
    for l in o.data.uv_layers[0].data:
        l.uv.y = run[round(l.uv.y * (len(line) - 1))] / run[-1]
    return o


def curve(points, closed=False, fine=12):
    """A smooth line through points (Catmull-Rom), as a list of Vectors."""
    p = [Vector(q) for q in points]
    n = len(p)
    out = []
    for i in range(n if closed else n - 1):
        a, b, c, d = (p[(i + k) % n] if closed else p[min(max(i + k, 0), n - 1)] for k in (-1, 0, 1, 2))
        for k in range(fine):
            t = k / fine
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    if not closed:
        out.append(p[-1])
    return out


def tube(name, path, radius, mat, sides=20, closed=False, flat=1.0, caps=True):
    """A rod along a path. `radius` is a number, or one for each point of the path; `flat` squashes it across."""
    p = [Vector(q) for q in path]
    n = len(p)
    r = radius if isinstance(radius, (list, tuple)) else [radius] * n
    way = [((p[(i + 1) % n] if closed or i < n - 1 else p[i]) - (p[i - 1] if closed or i else p[i])).normalized() for i in range(n)]
    side = way[0].orthogonal().normalized()
    v, uv, run = [], [], 0.0
    for i in range(n):
        side = (side - way[i] * side.dot(way[i])).normalized()
        up = way[i].cross(side)
        run += (p[i] - p[i - 1]).length if i else 0
        for j in range(sides + 1):
            a = 2 * math.pi * j / sides
            v.append(p[i] + side * (r[i] * math.cos(a)) + up * (r[i] * flat * math.sin(a)))
            uv.append((j / sides, run))
    w = sides + 1
    f = [(i * w + j, i * w + j + 1, ((i + 1) % n) * w + j + 1, ((i + 1) % n) * w + j) for i in range(n if closed else n - 1) for j in range(sides)]
    if caps and not closed:
        f += [tuple(reversed(range(sides))), tuple((n - 1) * w + j for j in range(sides))]
    o = _uv(add(name, v, f, mat, True), uv)
    o.data.set_sharp_from_angle(angle=math.radians(50))
    k = o.modifiers.new("seam", "WELD")
    k.merge_threshold = 1e-6
    return o


def slab(name, outline, z0, z1, mat, round_=0.002, segments=4):
    """A flat piece with any outline [(x, y), …] (anticlockwise), from z0 up to z1, its edges broken by `round_`."""
    n = len(outline)
    v = [(x, y, z) for z in (z0, z1) for x, y in outline]
    f = [tuple(reversed(range(n))), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    o = add(name, v, f, mat, True)
    if round_:
        b = o.modifiers.new("edge", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = round_, segments, "ANGLE", math.radians(40)
        b.harden_normals = True
    return o


def rounded(w, d, r, steps=8, x=0.0, y=0.0):
    """The outline of a rectangle w by d with round corners, for slab()."""
    out = []
    for cx, cy, a0 in ((1, -1, -90), (1, 1, 0), (-1, 1, 90), (-1, -1, 180)):
        for k in range(steps + 1):
            a = math.radians(a0 + 90 * k / steps)
            out.append((x + cx * (w / 2 - r) + r * math.cos(a), y + cy * (d / 2 - r) + r * math.sin(a)))
    return out


def ring(r, steps=96, x=0.0, y=0.0):
    return [(x + r * math.cos(2 * math.pi * i / steps), y + r * math.sin(2 * math.pi * i / steps)) for i in range(steps)]


def settled(o):
    """The object with its modifiers worked out for good."""
    bpy.context.view_layer.update()
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=bpy.context.evaluated_depsgraph_get())
    o.modifiers.clear()
    o.data = me
    return o


def uneven(o, amount, scale, seed=0, detail=3):
    """Push the surface in and out by up to `amount` metres, in lumps of about `scale` metres: nothing real is true."""
    me = o.data
    n = len(me.vertices)
    co = np.empty(n * 3, dtype=np.float32)
    me.vertices.foreach_get("co", co)
    no = np.array([tuple(x.vector) for x in me.vertex_normals], dtype=np.float32).ravel()
    co = co.reshape(-1, 3)
    d = [mathutils.noise.fractal(Vector(p) / scale + Vector((seed * 11.7, seed * 5.3, seed * 3.9)), 1.0, 2.0, detail) for p in co]
    co += no.reshape(-1, 3) * (np.array(d, dtype=np.float32) * amount)[:, None]
    me.vertices.foreach_set("co", co.ravel())
    me.update()
    return o


def together(name, objs):
    """One mesh out of several (their materials come along)."""
    for o in objs:
        settled(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = objs[0].data.name = name
    return objs[0]


def held(name, objs, at=(0, 0, 0)):
    """An empty that holds objects, for things that move as one: turn it and they turn. Their places stay as they are."""
    e = bpy.data.objects.new(name, None)
    scene.collection.objects.link(e)
    e.location = at
    for o in objs:
        if o.parent is None:
            o.parent = e
            o.location = Vector(o.location) - Vector(at)
    return e


def kept(name, make, *what):
    """For shapes that take a while to work out (cloth that has to fall): make() returns an object, whose mesh is kept and
    brought back the next time, until `what` (numbers, words: whatever it depends on) or the code of `make` changes."""
    import inspect

    key = hashlib.sha1((inspect.getsource(make) + repr(what)).encode()).hexdigest()[:12]
    path = os.path.join(KEEP, f"{name}-{key}.npz")
    if os.path.exists(path):
        z = np.load(path)
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(z["co"]))
        me.vertices.foreach_set("co", z["co"].ravel())
        me.loops.add(len(z["loop"]))
        me.loops.foreach_set("vertex_index", z["loop"])
        me.polygons.add(len(z["start"]))
        me.polygons.foreach_set("loop_start", z["start"])
        me.polygons.foreach_set("material_index", z["mat"])
        for k in z.files:
            if k.startswith("uv:"):
                me.uv_layers.new(name=k[3:]).data.foreach_set("uv", z[k])
        me.update(calc_edges=True)
        me.validate()
        me.shade_smooth()
        o = bpy.data.objects.new(name, me)
        scene.collection.objects.link(o)
        return o
    o = settled(make())
    me = o.data
    get = lambda c, k, n, t: (lambda a: (c.foreach_get(k, a), a)[1])(np.empty(n, dtype=t))
    os.makedirs(KEEP, exist_ok=True)
    np.savez_compressed(
        path,
        co=get(me.vertices, "co", len(me.vertices) * 3, np.float32).reshape(-1, 3),
        loop=get(me.loops, "vertex_index", len(me.loops), np.int32),
        start=get(me.polygons, "loop_start", len(me.polygons), np.int32),
        mat=get(me.polygons, "material_index", len(me.polygons), np.int32),
        **{"uv:" + l.name: get(l.data, "uv", len(me.loops) * 2, np.float32) for l in me.uv_layers},
    )
    return o
