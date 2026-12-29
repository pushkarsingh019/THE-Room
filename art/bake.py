# Turns one kind of furniture (art/things.py) into what the browser needs to draw it anywhere in the room.
#
#   bash art/blender.sh art/bake.py -- <assets> <work folder> <kind> [preview]
#
# A piece is real geometry in the browser, so that it can stand anywhere, be turned round, throw the true shadow of its
# leaves and stay sharp close up. What makes it look real is worked out here, by Cycles, once:
#   - what it is made of, as textures
#   - how it answers light from each of twelve directions (LOBES), at every corner of its mesh: its own shade, the light
#     bounced about in it, and what comes through a leaf or a shade. Light simply adds up, so the browser can put together
#     any light at all from these twelve.
#   - how it darkens what it stands on, for the same twelve
#   - for a lamp: how it glows itself, and how much light it sends each way
# art/pieces.py runs this for every kind and packs what comes out.
import hashlib
import importlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
from craft import *  # noqa: E402,F403
import things  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1 :]
WORK, KIND = os.path.abspath(argv[1]), argv[2]
QUICK = "preview" in argv[3:]
HALVES = 2 if "fine" in argv[3:] else 1  # how often what is seen close by is read twice as fine (see `halved`)
WAS = next((a.split("=", 1)[1] for a in argv[3:] if a.startswith("was=")), "")
SURFACE = next((a.split("=", 1)[1] for a in argv[3:] if a.startswith("on=")), "table")
TRIS = int(next((a.split("=", 1)[1] for a in argv[3:] if a.startswith("tris=")), 18000))
OUT = os.path.join(WORK, KIND)
os.makedirs(OUT, exist_ok=True)

# whose colour it wears: what takes a colour is then made in a grey, for the browser to lay any colour over
WHO = "a" if "who" in argv[3:] else None

MADE = "UVMap"  # the unwrapping a model came with, which its own materials read
OURS = "ours"  # and the one its textures are laid out by
# parts that move or change by themselves in the browser; everything else is one still body
MOVING = ("record", "label", "arm", "sleeve", "card", "flame")
COVERED = ("label", "sleeve")  # what carries the cover of the record that is on: grey until the browser knows which

DENSITY = int(next((a.split("=", 1)[1] for a in argv[3:] if a.startswith("dense=")), 2300))  # texture pixels in a metre of surface, where there is room for it
MOST = (0.55e6 if QUICK else 2.1e6)  # and at most this many in all

# How bright a lamp is beside the table lamp, whose bulb gives 14 (art/lights.py), and how big its bulb is.
BRIGHT = {"globe-lamp": 0.5, "sconce": 0.4}
BULB_R = {"lamp": 0.028, "globe-lamp": 0.028, "sconce": 0.02}
# A flame is a small light of its own, a little way up it: one bright bulb in the middle of three would burn them out.
FLAME_BRIGHT, FLAME_R, FLAME_UP = 0.018, 0.005, 0.012

# ---------------------------------------------------------------- the twelve directions
# one from straight out of what it stands on, four half way down, seven low; each reaching over into the next
SHARP = 5.0


def lobes():
    d = [(0.0, 0.0, 1.0)]
    for n, up, off in ((4, 48, 45), (7, 14, 0)):
        for i in range(n):
            a, e = math.radians(off + 360 * i / n), math.radians(up)
            d.append((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)))
    return np.array(d)


LOBES = lobes()


def share(dirs):
    """How much of the light from each direction belongs to each lobe. Together they are always the whole of it."""
    w = np.exp(SHARP * (dirs @ LOBES.T - 1))
    return w / w.sum(-1, keepdims=True)


# what it stands on: which way is out of it. (A cushion leans on the sofa's back, a picture hangs on the wall.)
UPRIGHT = SURFACE == "table"
# from the lobes' own frame to the piece's: lobes point out of the surface
FRAME = np.eye(3) if UPRIGHT else np.array([[1.0, 0, 0], [0, 0, -1], [0, 1, 0]])  # out is -y, "up" on the wall stays up
assert UPRIGHT or (FRAME @ (0, 0, 1))[1] == -1


# ---------------------------------------------------------------- the piece, as plain meshes
def built():
    before = set(bpy.data.objects)
    made = things.BUILD[KIND](turn=0, who=WHO)
    bpy.context.view_layer.update()
    del before
    out, seen = [], set()

    def walk(o):
        if o.name in seen:
            return
        seen.add(o.name)
        if o.type in ("MESH", "CURVE", "SURFACE", "FONT"):
            out.append(o)
        for c in o.children:
            walk(c)

    for o in made:
        walk(o)
    return out


def plain(o):
    """The object as it ends up, with everything that shapes it applied. It keeps its own space: a grain that was cut out
    of solid wood is laid out from the middle of the thing it is on."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    if not me.uv_layers:
        me.uv_layers.new(name=MADE)
    first = me.uv_layers.get(MADE) or next((u for u in me.uv_layers if u.active_render), me.uv_layers[0])
    first.active_render = True
    me.uv_layers.active = first
    first.name = MADE
    return me


def settings(thing, plain_):
    """What a node or a picture is set to, besides what goes into it."""
    said = []
    for q in thing.bl_rna.properties:
        if q.identifier in plain_ or q.type not in ("ENUM", "BOOLEAN", "INT", "FLOAT", "STRING"):
            continue
        v = getattr(thing, q.identifier)
        said.append(f"{q.identifier}={[round(float(x), 5) for x in v] if getattr(q, 'is_array', False) else sorted(v) if isinstance(v, set) else round(v, 5) if isinstance(v, float) else v}")
    return " ".join(said)


def fingerprint(objs):
    """Everything that decides how the piece looks, in one number: when it has not changed there is nothing to do."""
    h = hashlib.sha256()
    common = {q.identifier for q in bpy.types.Node.bl_rna.properties}
    for f in ("bake.py",):
        h.update(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), f), "rb").read())
    h.update(f"{SURFACE} {QUICK} {TRIS} {DENSITY} {WHO} {getattr(things, 'BULB', {}).get(KIND)}".encode())
    mats = {}
    for o in sorted(objs, key=lambda o: o.name):
        me = plain(o)
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        h.update(o.name.split(".")[0].encode() + np.round(co, 5).tobytes() + np.round(np.array(o.matrix_world), 5).tobytes())
        for u in me.uv_layers:
            h.update(u.name.encode() + np.round(loops_uv(me, u.name), 4).tobytes())
        wears = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get("material_index", wears)
        h.update(wears.tobytes() + str([m.name.split(".")[0] if m else "" for m in me.materials]).encode())
        for a in sorted(me.attributes, key=lambda a: a.name):
            field, wide = {"FLOAT": ("value", 1), "INT": ("value", 1), "FLOAT_VECTOR": ("vector", 3), "FLOAT_COLOR": ("color", 4), "BYTE_COLOR": ("color", 4)}.get(a.data_type, (None, 0))
            if field and not a.name.startswith(".") and a.name != "position":
                v = np.empty(len(a.data) * wide, np.float32)
                a.data.foreach_get(field, v)
                h.update(a.name.encode() + np.round(v, 4).tobytes())
        h.update(str([(k, round(float(o[k]), 5)) for k in ("edge", "end", "lift") if k in o]).encode())
        for m in me.materials:
            if m:
                mats[m.name] = m
    for name in sorted(mats):
        nt = mats[name].node_tree
        for n in sorted(nt.nodes, key=lambda n: n.name) if nt else []:
            h.update(f"{n.bl_idname} {settings(n, common)}".encode())
            if hasattr(n, "color_ramp"):
                h.update(str([(round(e.position, 5), [round(c, 5) for c in e.color]) for e in n.color_ramp.elements]).encode())
            for i in n.inputs:
                v = getattr(i, "default_value", None)
                h.update(str([round(float(x), 5) for x in v] if hasattr(v, "__len__") and not isinstance(v, str) else v).encode())
            if getattr(n, "image", None):
                p = bpy.path.abspath(n.image.filepath)
                h.update(f"{os.path.basename(p)} {os.path.getsize(p) if os.path.isfile(p) else 0}".encode())
                if not os.path.isfile(p) and n.image.has_data:  # (drawn by the model itself)
                    h.update(np.round(pixels(n.image), 3).tobytes())
        for l in sorted(f"{l.from_node.name}.{l.from_socket.name}>{l.to_node.name}.{l.to_socket.name}" for l in nt.links) if nt else []:
            h.update(l.encode())
    return h.hexdigest()[:16]


# ---------------------------------------------------------------- reading materials
def surface_of(mat):
    """The parts of a material that matter: its main shader, and light that comes through it (a leaf, a lamp shade)."""
    nt = mat.node_tree
    p = next((n for n in nt.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled"), None)
    t = next((n for n in nt.nodes if n.bl_idname == "ShaderNodeBsdfTranslucent"), None)
    through = 0.0
    if t:
        mx = next((l.to_node for l in nt.links if l.from_node == t and l.to_node.bl_idname in ("ShaderNodeMixShader", "ShaderNodeAddShader")), None)
        if mx and mx.bl_idname == "ShaderNodeMixShader":
            f = mx.inputs[0].default_value
            through = f if any(l.from_node == t and l.to_socket == mx.inputs[2] for l in nt.links) else 1 - f
        else:
            through = 0.4
    if p:
        through = max(through, 0.35 * p.inputs["Subsurface Weight"].default_value)
    i = marked(mat)
    return p, t, through, 1.0 if i and (i.is_linked or i.default_value[0] > 0.5) else 0.0


def marked(mat):
    """Where a material says what it is. It may say so only of some of itself: a glaze that stops short of the foot."""
    who = next((n for n in mat.node_tree.nodes if n.bl_idname == "ShaderNodeOutputAOV" and n.aov_name == "mask"), None)
    return who.inputs["Color"] if who else None


def reads_uv(mat):
    """True when it is painted on the model's own unwrapping, as a scan is, and not cut out of solid space."""
    solid = {"Object", "Generated", "Camera", "Window", "Reflection", "Normal"}
    # (what is told corner by corner or thing by thing, or worked out from the shape, is another at every leaf)
    others = {"ShaderNodeAttribute", "ShaderNodeVertexColor", "ShaderNodeObjectInfo", "ShaderNodeAmbientOcclusion", "ShaderNodeBevel"}
    images = False
    for n in mat.node_tree.nodes:
        if n.bl_idname in others or (n.bl_idname == "ShaderNodeUVMap" and n.uv_map not in ("", MADE)):
            return False
        if n.bl_idname == "ShaderNodeTexCoord" and any(l.from_socket.name in solid for l in mat.node_tree.links if l.from_node == n):
            return False
        if n.bl_idname == "ShaderNodeNewGeometry" and any(l.from_node == n and l.from_socket.name in ("Position", "Normal", "Pointiness", "Random Per Island") for l in mat.node_tree.links):
            return False
        if n.bl_idname == "ShaderNodeTexImage":
            images = True
        elif n.bl_idname.startswith("ShaderNodeTex") and n.bl_idname != "ShaderNodeTexCoord":
            return False
    return images


def middling(tex, spot, size):
    """The colour it is on the average."""
    (x, y), (w, h) = spot, size
    t = tex[y : y + h, x : x + w].reshape(-1, 4)
    t = t[t[:, 3] > 0.5]
    return [round(float(v), 4) for v in t[:, :3].mean(0)] if len(t) else [0.5, 0.5, 0.5]


def metal_of(mat, tex, spot, size):
    """How much of it is metal, on the average over its place in the texture."""
    (x, y), (w, h) = spot, size
    t = tex[y : y + h, x : x + w]
    here = t[..., 3] > 0.5
    return float(np.median(t[here][:, 0])) if here.any() else 0.0


def shines(mat):
    """The part of a lamp that is bright when it is on (green in the mask)."""
    i = marked(mat)
    return 1.0 if i and not i.is_linked and i.default_value[1] > 0.5 else 0.0


def is_plain(mat):
    """One colour and one finish all over: it needs no texture."""
    p, t, _, _ = surface_of(mat)
    asked = [p.inputs[k] for k in ("Base Color", "Roughness", "Metallic", "Normal", "Alpha")] if p else []
    return bool(p) and not any(i.is_linked for i in asked + ([t.inputs["Color"]] if t else []) + ([marked(mat)] if marked(mat) else []))


# ---------------------------------------------------------------- getting the mesh ready
def select(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def modify(o, kind, **kw):
    select(o)
    m = o.modifiers.new("m", kind)
    for k, v in kw.items():
        setattr(m, k, v)
    bpy.ops.object.modifier_apply(modifier=m.name)


def thin(o):
    """Is it a sheet (a leaf, a shade), seen from both sides, rather than something with an inside?"""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    edge = sum(1 for e in bm.edges if e.is_boundary)
    n = len(bm.edges)
    bm.free()
    return edge > 0.05 * n


def outward(o):
    """Cycles does not mind which way a surface faces; the browser does."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    was = [f.normal.copy() for f in bm.faces]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    if any(f.normal.dot(w) < 0 for f, w in zip(bm.faces, was)):
        bm.to_mesh(o.data)
    bm.free()


def face_us(o):
    """A sheet has no inside. Its front is the side that looks up, or towards the eye: the one that is seen, and wears the cover."""
    m = np.array(o.matrix_world)[:3, :3]
    way = sum((np.linalg.inv(m).T @ np.array(q.normal) * q.area for q in o.data.polygons), np.zeros(3))
    if way @ (0, -0.7, 1) < 0:
        o.data.flip_normals()


def seen_into(parts):
    """
    For each part, how much of what is seen of it is its inside. Cycles draws a surface from behind as if nothing were the
    matter, so a scan that has no back (it lay on something) looks whole in a picture, and has a hole in the browser.
    """
    v, f, whose = [], [], []
    for i, p in enumerate(parts):
        at, m = len(v), p["o"].matrix_world
        v += [m @ q.co for q in p["o"].data.vertices]
        f += [[at + k for k in q.vertices] for q in p["o"].data.polygons]
        whose += [i] * (len(f) - len(whose))
    tree = BVHTree.FromPolygons(v, f)
    a = np.array(v)
    mid, far = Vector((a.min(0) + a.max(0)) / 2), float(np.linalg.norm(np.ptp(a, axis=0)))
    seen, inside = np.zeros(len(parts)), np.zeros(len(parts))
    # from all round, for it can be turned round, and from above; what hangs on the wall only from in front
    for turn in np.linspace(-math.pi, math.pi, 16, endpoint=False) if SURFACE != "wall" else np.linspace(-1.2, 1.2, 7):
        for up in (0.1, 0.5, 0.9):
            to = Vector((-math.sin(turn) * math.cos(up), math.cos(turn) * math.cos(up), -math.sin(up)))
            x = to.cross(Vector((0, 0, 1))).normalized()
            y = x.cross(to)
            for i in np.linspace(-0.5, 0.5, 28):
                for j in np.linspace(-0.5, 0.5, 28):
                    _, n, k, _ = tree.ray_cast(mid + (x * i + y * j) * far - to * far, to)
                    if n is not None:
                        seen[whose[k]] += 1
                        inside[whose[k]] += n.dot(to) > 0
    return inside / np.maximum(seen, 1)


def gather(objs):
    """Every object as one plain mesh, with no more triangles than are worth it."""
    parts = []
    for o in objs:
        me = plain(o)
        if not len(me.polygons):
            continue
        name = o.name.split(".")[0]
        if name.startswith("sleeve ") and name != "sleeve foot":
            name = "card"
        q = bpy.data.objects.new("p-" + o.name, me)
        scene.collection.objects.link(q)
        q.matrix_world = o.matrix_world.copy()
        parts.append({
            "name": name if name in MOVING else "body", "o": q, "sheet": name != "record" and thin(q),  # (a record has a hole in it, and an inside all the same)
            "pivot": tuple(o.matrix_world.translation) if name in MOVING else (0, 0, 0),
            "says": {k: float(o[k]) for k in ("edge", "end", "lift") if k in o},
        })
    for o in objs:
        o.hide_render = True
        o.hide_set(True)
    for p in parts:
        (face_us if p["sheet"] else outward)(p["o"])
    for p, much in zip(parts, seen_into(parts)):
        if much > 0.004 and not p["sheet"]:
            print("OPEN %s: %.1f%% of it is seen from inside, so it is drawn on both sides (is something missing there?)" % (p["o"].name, much * 100), flush=True)
            p["sheet"] = True
    for p in parts:
        p["n"] = sum(len(q.vertices) - 2 for q in p["o"].data.polygons)
    # what is over the count is taken from what is small and has a great many: a handful of earth in a pot has more of
    # them than all of its leaves
    for p in parts:
        me = p["o"].data
        p["area"] = sum(q.area for q in me.polygons) * across(p["o"]) ** 2
        a = np.ptp(np.array([p["o"].matrix_world @ v.co for v in me.vertices]), axis=0)
        p["worth"] = math.sqrt((a[0] * a[1] + a[1] * a[2] + a[2] * a[0]) * p["n"])
        # (nor does the foot of a record player need more than can be seen of it)
        p["cap"] = min(p["n"], 200 + p["area"] * 1.5e5)
    most = 1e9
    while sum(min(p["cap"], most * p["worth"]) for p in parts) > TRIS:
        most *= 0.96
        if most > 1e8:
            most = TRIS / min(p["worth"] for p in parts)
    for p in parts:
        n = min(p["cap"], max(60, most * p["worth"]))
        if p["n"] > n:
            modify(p["o"], "TRIANGULATE")
            modify(p["o"], "DECIMATE", ratio=n / p["n"], use_collapse_triangulate=True)
        if p["name"] != "flame":
            split_long(p["o"], min(0.03, max(0.008, 0.06 * math.sqrt(p["area"]))), max(p["area"] / 0.7e-4, min(n * 2.4, n + 2400), 300))
        modify(p["o"], "TRIANGULATE")
        print("PART", p["o"].name, p["name"], "sheet" if p["sheet"] else "solid", p["n"], "->", len(p["o"].data.polygons), flush=True)
    return parts


def across(o):
    """How much bigger it is in the piece than in its own space."""
    return abs(o.matrix_world.determinant()) ** (1 / 3)


def split_long(o, most, enough):
    """
    The light is kept at the corners of the mesh, so there have to be enough of them, also across something flat: no
    edge longer than `most` metres, unless that would take more than `enough` triangles. What was made of squares is
    split along them (merging triangles again afterwards would pull a thin wall out of shape).
    """
    most /= across(o)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    count = lambda b: sum(len(f.verts) - 2 for f in b.faces)
    for _ in range(14):
        try_ = bm.copy()
        for _ in range(6):
            long_ = [e for e in try_.edges if e.calc_length() > most]
            if not long_ or count(try_) > enough:
                break
            bmesh.ops.subdivide_edges(try_, edges=long_, cuts=1, use_grid_fill=True)
            bmesh.ops.triangulate(try_, faces=[f for f in try_.faces if len(f.verts) > 4])
        if count(try_) <= enough:
            try_.to_mesh(o.data)
            try_.free()
            break
        try_.free()
        most *= 1.3
    bm.free()


# ---------------------------------------------------------------- one texture for all of it
def loops_uv(me, name):
    a = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers[name].data.foreach_get("uv", a)
    return a.reshape(-1, 2)


def tri_area(p):
    return 0.5 * np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=-1)


def lay_out(parts):
    """Give every material its own place in one texture, each about as sharp as the others on the piece itself."""
    mats = {}
    for p in parts:
        me = p["o"].data
        me.uv_layers.new(name=OURS)
        me.uv_layers[OURS].data.foreach_set("uv", loops_uv(me, MADE).ravel())
        for i, m in enumerate(me.materials):
            mats.setdefault(m.name, {"mat": m, "in": []})["in"].append((p, i))
    # what is not painted on its own unwrapping gets a new one, one for each material over all the parts that wear it
    for name, s in mats.items():
        s["plain"] = is_plain(s["mat"])
        s["own"] = not s["plain"] and reads_uv(s["mat"])
        if s["plain"] or s["own"]:
            continue
        for p, i in s["in"]:
            me = p["o"].data
            old = loops_uv(me, OURS).copy()
            select(p["o"])
            me.uv_layers.active = me.uv_layers[OURS]
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="DESELECT")
            p["o"].active_material_index = i
            bpy.ops.object.material_slot_select()
            bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.012, area_weight=0.4, scale_to_bounds=False)
            bpy.ops.object.mode_set(mode="OBJECT")
            idx = np.empty(len(me.polygons), np.int32)
            me.polygons.foreach_get("material_index", idx)
            new = loops_uv(me, OURS)
            keep = np.repeat(idx != i, 3)
            new[keep] = old[keep]
            me.uv_layers[OURS].data.foreach_set("uv", new.ravel())
    # how big each has to be
    for name, s in mats.items():
        real = flat = 0.0
        lo, hi = np.full(2, 9e9), np.full(2, -9e9)
        for p, i in s["in"]:
            me = p["o"].data
            idx = np.empty(len(me.polygons), np.int32)
            me.polygons.foreach_get("material_index", idx)
            mine = idx == i
            if not mine.any():
                continue
            co = np.empty(len(me.vertices) * 3, np.float32)
            me.vertices.foreach_get("co", co)
            vi = np.empty(len(me.loops), np.int32)
            me.loops.foreach_get("vertex_index", vi)
            tri = co.reshape(-1, 3)[vi].reshape(-1, 3, 3)[mine] * across(p["o"])
            uv = loops_uv(me, OURS).reshape(-1, 3, 2)[mine]
            real += tri_area(tri).sum()
            flat += tri_area(np.concatenate([uv, np.zeros((*uv.shape[:2], 1))], -1)).sum()
            lo, hi = np.minimum(lo, uv.min((0, 1))), np.maximum(hi, uv.max((0, 1)))
        s["box"] = (lo, hi)
        s["scale"] = 0 if s["plain"] else DENSITY * math.sqrt(real / max(flat, 1e-9))
    want = sum(np.prod((s["box"][1] - s["box"][0]) * s["scale"] + 12) for s in mats.values() if not s["plain"])
    k = min(1.0, math.sqrt(MOST / want)) if want else 1.0
    rects = []
    for name, s in mats.items():
        if s["plain"]:
            s["size"] = (12, 12)
        else:
            s["scale"] *= k
            s["size"] = tuple(int(math.ceil(v)) + 12 for v in (s["box"][1] - s["box"][0]) * s["scale"])
        rects.append((s["size"][1], s["size"][0], name))
    # shelves: the tallest first
    rects.sort(reverse=True)
    best = None
    for W in range(256, 4097, 64):
        x = y = shelf = 0
        spots = {}
        if max(r[1] for r in rects) > W:
            continue
        for h, w, name in rects:
            if x + w > W:
                y += shelf
                x = shelf = 0
            spots[name] = (x, y)
            x += w
            shelf = max(shelf, h)
        H = (y + shelf + 63) // 64 * 64
        # a square one is the easiest on a graphics chip
        cost = W * H * (1 + 0.08 * abs(math.log2(W / H)))
        if best is None or cost < best[0]:
            best = (cost, W, H, spots)
    _, W, H, spots = best
    print("TEXTURE", W, H, {n: (s["size"], "plain" if s["plain"] else "own" if s["own"] else "new") for n, s in mats.items()}, flush=True)
    for p in parts:
        me = p["o"].data
        me.uv_layers.new(name="atlas")
        idx = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get("material_index", idx)
        idx = np.repeat(idx, 3)
        uv = loops_uv(me, OURS)
        out = np.zeros_like(uv)
        for i, m in enumerate(me.materials):
            s = mats[m.name]
            x, y = spots[m.name]
            here = idx == i
            if s["plain"]:
                out[here] = (np.array([x, y]) + 6) / (W, H)
            else:
                out[here] = ((uv[here] - s["box"][0]) * s["scale"] + 6 + np.array([x, y])) / (W, H)
        me.uv_layers["atlas"].data.foreach_set("uv", out.ravel())
    return mats, W, H, spots


# ---------------------------------------------------------------- baking
if "cpu" in argv[3:]:  # (the graphics chip has let us down)
    scene.cycles.device = "CPU"
scene.cycles.use_denoising = False
scene.render.bake.margin = 6
scene.render.bake.margin_type = "EXTEND"
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 5
scene.cycles.transmission_bounces = 6
scene.cycles.transparent_max_bounces = 24
scene.cycles.sample_clamp_indirect = 0


def image(name, w, h, fill=(0, 0, 0, 0)):
    im = bpy.data.images.new(name, w, h, alpha=True, float_buffer=True, is_data=True)
    im.pixels.foreach_set(np.tile(np.array(fill, np.float32), w * h))
    return im


def pixels(im):
    a = np.empty(len(im.pixels), np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)


def aim(mats, im):
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.get("AIM") or nt.nodes.new("ShaderNodeTexImage")
        n.name = "AIM"
        n.image = im
        nt.nodes.active = n


def value_of(mat, what):
    """Where a material keeps one of its values. "Through" is the colour of the light that comes through it (what lets
    none through answers with its own), "Who" how much of a person's colour it takes, in red."""
    p, t, _, who = surface_of(mat)
    if what == "Who":
        return marked(mat) if who else None
    if what == "Through":
        return t.inputs["Color"] if t else p.inputs["Base Color"] if p else None
    return p.inputs[what] if p else None


def showing(mat, what):
    """Make a material simply shine with one of its own values, so that it can be read off. Returns how to undo that."""
    nt = mat.node_tree
    p, t, through, who = surface_of(mat)
    out = next(n for n in nt.nodes if n.bl_idname == "ShaderNodeOutputMaterial" and n.is_active_output)
    was = out.inputs[0].links[0].from_socket if out.inputs[0].links else None
    e = nt.nodes.new("ShaderNodeEmission")
    e.inputs[1].default_value = 1
    src = value_of(mat, what)
    if src is None:
        e.inputs[0].default_value = (0, 0, 0, 1) if what == "Who" else (0.8, 0.8, 0.8, 1)
    elif src.is_linked:
        nt.links.new(src.links[0].from_socket, e.inputs[0])
    else:
        v = src.default_value
        e.inputs[0].default_value = tuple(v) if hasattr(v, "__len__") else (v, v, v, 1)
    nt.links.new(e.outputs[0], out.inputs[0])

    def undo():
        nt.nodes.remove(e)
        if was:
            nt.links.new(was, out.inputs[0])

    return undo


def only(objs):
    for o in scene.collection.objects:
        if o.type == "MESH":
            o.hide_render = o not in objs


def pick(os_):
    bpy.ops.object.select_all(action="DESELECT")
    for o in os_:
        o.select_set(True)
    bpy.context.view_layer.objects.active = os_[0]


def bake_into(parts, mats, kind, im, samples, **kw):
    scene.cycles.samples = samples
    aim(mats, im)
    pick([p["o"] for p in parts])
    bpy.ops.object.bake(type=kind, uv_layer="atlas", use_clear=False, margin=6 << HALVES, target="IMAGE_TEXTURES", **kw)


def halved(a):
    """Half as big. Threads that are hardly wider than a pixel run in and out of step with the pixels, and a cushion then has
    waves in it like wood: so everything is read twice as fine, and what is finer than a pixel is taken out here."""
    v = np.concatenate([a[..., :3] * a[..., 3:], a[..., 3:]], -1)
    for way in (0, 1):
        v = np.moveaxis(v, way, 0)
        e = np.concatenate([v[:1], v, v[-1:]])
        v = np.moveaxis((e[:-3:2] + 3 * e[1:-2:2] + 3 * e[2:-1:2] + e[3::2]) / 8, 0, way)
    v[..., :3] /= np.maximum(v[..., 3:], 1e-6)
    return v


def textures(parts, mats, W, H, spots):
    ms = [s["mat"] for s in mats.values()]
    n = 2 if QUICK else 12
    much = 1 << HALVES

    def small(im):
        a = pixels(im)
        for _ in range(HALVES):
            a = halved(a)
        return a

    got = {}
    asked = ["Base Color", "Roughness", "Alpha", "Metallic"]
    if any(surface_of(m)[1] for m in ms):
        asked.append("Through")
    if any(surface_of(m)[3] and marked(m).is_linked for m in ms):
        asked.append("Who")
    for what in asked:
        im = image(what, W * much, H * much)
        undo = [showing(m, what) for m in ms]
        bake_into(parts, ms, "EMIT", im, n)
        for u in undo:
            u()
        got[what] = small(im)
        # what is the same all over is simply written down
        for name, s in mats.items():
            if s["plain"]:
                (x, y), (w, h) = spots[name], s["size"]
                i = value_of(s["mat"], what)
                v = i.default_value if i else 0.0
                got[what][y : y + h, x : x + w] = (*tuple(v)[:3], 1) if hasattr(v, "__len__") else (v, v, v, 1)
    im = image("normal", W * much, H * much, (0.5, 0.5, 1, 1))
    # (what lies under a see-through part of a leaf has no surface to ask: a leaf is asked as if it were whole)
    whole = []
    for m in ms:
        p, *_ = surface_of(m)
        if p and p.inputs["Alpha"].is_linked:
            l = p.inputs["Alpha"].links[0]
            whole.append((m, l.from_socket, p.inputs["Alpha"]))
            m.node_tree.links.remove(l)
            p.inputs["Alpha"].default_value = 1
    bake_into(parts, ms, "NORMAL", im, n, normal_space="TANGENT")
    for m, a, b in whole:
        m.node_tree.links.new(a, b)
    got["normal"] = small(im)
    for name, s in mats.items():
        if s["plain"]:
            (x, y), (w, h) = spots[name], s["size"]
            got["normal"][y : y + h, x : x + w] = (0.5, 0.5, 1, 1)
    return got


def matte(mats):
    """For asking about light: the same colours, but dull and without their fine relief, which the browser adds itself."""
    for s in mats.values():
        m = s["mat"]
        p, t, through, _ = surface_of(m)
        nt = m.node_tree
        if not p:
            continue
        for k, v in (("Roughness", 1.0), ("Metallic", 0.0), ("Specular IOR Level", 0.0), ("Coat Weight", 0.0), ("Sheen Weight", 0.0), ("Transmission Weight", 0.0)):
            i = p.inputs[k]
            for l in list(i.links):
                nt.links.remove(l)
            i.default_value = v
        for q in (p, t):
            if q and "Normal" in q.inputs:
                for l in list(q.inputs["Normal"].links):
                    nt.links.remove(l)


def shine(dirs_to_light):
    """Light the scene from all round: a function from directions to brightness, as a picture of the sky."""
    w, h = 256, 128
    u, v = (np.arange(w) + 0.5) / w, (np.arange(h) + 0.5) / h
    phi, th = -2 * math.pi * u + math.pi, -math.pi * v + math.pi
    d = np.stack([np.outer(np.sin(th), np.cos(phi)), np.outer(np.sin(th), np.sin(phi)), np.repeat(np.cos(th)[:, None], w, 1)], -1)
    b = dirs_to_light(d).astype(np.float32)
    im = bpy.data.images.get("around") or bpy.data.images.new("around", w, h, float_buffer=True, is_data=True)
    im.pixels.foreach_set(np.stack([b, b, b, np.ones_like(b)], -1).ravel())
    im.update()
    nt = scene.world.node_tree
    e = nt.nodes.get("around") or nt.nodes.new("ShaderNodeTexEnvironment")
    e.name = "around"
    e.image = im
    bg = nt.nodes["Background"]
    nt.links.new(e.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 1
    scene.world.cycles.sampling_method = "MANUAL"
    scene.world.cycles.sample_map_resolution = 256


def dark():
    scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0


def lobe(k):
    return lambda d: share(d @ FRAME)[..., k] * ((d @ FRAME)[..., 2] > 0)


def flat_material(name, grey):
    m = bpy.data.materials.get(name) or material(name, (grey,) * 3, 1.0, 0.0)[0]
    return m


def ground(reach, back):
    """What it stands on (and, on the sofa or the wall, what is behind it)."""
    r = reach
    if UPRIGHT:
        v = [(-r, -r, 0), (r, -r, 0), (r, r, 0), (-r, r, 0)]
    else:
        v = [(-r, back, -r), (r, back, -r), (r, back, r), (-r, back, r)]
    o = add("ground", v, [(0, 1, 2, 3)], flat_material("ground", 0.01))
    o.data.uv_layers.new(name="atlas")
    o.data.uv_layers["atlas"].data.foreach_set("uv", np.array([0, 0, 1, 0, 1, 1, 0, 1], np.float32))
    return o


class Askers:
    """Where the light is asked for: at every corner of every part, a tiny white triangle just off the surface that nothing
    else can see. (Asked at the corner itself, the answer is black as often as not: it lies in its neighbours' planes.)
    An edge that is sharp has a corner on each side of it. What lets light through is asked on both its sides, and so is a
    sheet. How much each is covered by something that lies on it, and what is beside it, is for pieces.py to make use of."""

    def __init__(self, parts):
        P, F, self.of = [], [], []
        at = 0
        tree = all_of([p["o"] for p in parts])
        for p in parts:
            o = p["o"]
            me = o.data
            mw = np.array(o.matrix_world)
            flip = np.linalg.det(mw[:3, :3]) < 0
            co = np.empty(len(me.vertices) * 3, np.float32)
            me.vertices.foreach_get("co", co)
            co = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
            vi = np.empty(len(me.loops), np.int32)
            me.loops.foreach_get("vertex_index", vi)
            no = np.empty(len(me.loops) * 3, np.float32)
            me.corner_normals.foreach_get("vector", no)
            no = no.reshape(-1, 3) @ np.linalg.inv(mw[:3, :3])
            no /= np.maximum(np.linalg.norm(no, axis=1, keepdims=True), 1e-9)
            tri = co[vi].reshape(-1, 3, 3)
            big = np.repeat(np.sqrt(np.maximum(tri_area(tri), 1e-12)), 3)
            # which way each triangle goes from its corner, and how wide it is there: a square then says the same whichever
            # way it was split, and the light does not go up and down along an edge
            unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
            on, by = unit(np.roll(tri, -1, 1) - tri).reshape(-1, 3), unit(np.roll(tri, 1, 1) - tri).reshape(-1, 3)
            wide = np.arccos(np.clip((on * by).sum(1), -1, 1)) + 1e-6
            goes = unit(on + by) * (wide * big)[:, None]
            _, first, which = np.unique(np.concatenate([vi[:, None], np.round(no * 24).astype(np.int64)], 1), axis=0, return_index=True, return_inverse=True)
            which = which.ravel()
            n = len(first)
            many = np.bincount(which, minlength=n)
            mean = lambda v: np.stack([np.bincount(which, v[:, c], n) for c in range(v.shape[1])], 1) / many[:, None]
            N = mean(no)
            N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
            N[~(np.abs(N).sum(1) > 0.5)] = (0, 0, 1)  # (a triangle with no size has no side either)
            all_ = np.bincount(which, wide, n)
            r = np.clip(np.bincount(which, big * wide, n) / all_, 0.0004, 0.02)
            c = co[vi[first]]
            # a little way in from an edge, along the surface: in from it as well would be inside anything that bulges
            into = mean(goes) * (many / all_)[:, None]
            c = c + (into - N * (into * N).sum(1, keepdims=True)) * 0.08
            s = np.cross(N, np.where(np.abs(N[:, 2:]) < 0.9, [[0, 0, 1.0]], [[1.0, 0, 0]]))
            s /= np.linalg.norm(s, axis=1, keepdims=True)
            t = np.cross(N, s)
            p["covered"] = {side: covered(tree, c, N * side, s, t, np.clip(r * 0.4, 0.0008, 0.006)) for side in ((1, -1) if p["two"] else (1,))}
            tris = which.reshape(-1, 3)
            p["beside"] = np.unique(np.concatenate([tris[:, [i, j]] for i in range(3) for j in range(3) if i != j]), axis=0)
            for side in (1, -1) if p["two"] else (1,):
                m = c + N * side * (0.0002 + 0.05 * r[:, None])
                for k in range(3):
                    w = 2 * math.pi * k / 3
                    P.append(m + (s * math.cos(w) + t * side * math.sin(w)) * (r * 0.06)[:, None])
                i = np.arange(n) + at
                F.append(np.stack([i, i + n, i + 2 * n], 1))
                self.of.append((o.name, side, at, n))
                at += 3 * n
            p["asked"] = which.astype(np.int32)
        me = bpy.data.meshes.new("askers")
        me.from_pydata(np.concatenate(P).tolist(), [], np.concatenate(F).tolist())
        me.materials.append(flat_material("asker", 0.8))
        me.color_attributes.active_color = me.color_attributes.new("light", "FLOAT_COLOR", "POINT")
        self.o = bpy.data.objects.new("askers", me)
        scene.collection.objects.link(self.o)
        unseen(self.o)

    def ask(self, samples):
        """How much light falls there, as the lights are now: 1 is what a white thing under a white sky gets."""
        g = answers(self.o, max(8, samples // 3))
        return {(q, side): g[at : at + 3 * n].reshape(3, n).mean(0) for q, side, at, n in self.of}


def all_of(objs):
    v, f = [], []
    for o in objs:
        at = len(v)
        v += [o.matrix_world @ q.co for q in o.data.vertices]
        f += [[at + k for k in q.vertices] for q in o.data.polygons]
    return BVHTree.FromPolygons(v, f)


def covered(tree, at, out, s, t, near):
    """How much of what each corner looks out on is something lying right on it, from 0 to 1: `near` is small beside the
    triangles there, so that a crease as wide as they are stays as dark as it is. One that has something straight before it
    and on some sides is not seen at all: a hem that stands a little off the cloth leaves it a way out along the cloth."""
    ways = [(1.0, 0.0, 0.0)] + [(0.62, 0.78 * math.cos(a), 0.78 * math.sin(a)) for a in np.arange(8) * math.pi / 4]
    under = np.zeros(len(at))
    for i in range(len(at)):
        p = Vector(at[i] + out[i] * 0.0002)
        met = [tree.ray_cast(p, Vector(out[i] * a + s[i] * b + t[i] * c), near[i])[0] is not None for a, b, c in ways]
        under[i] = 1 if met[0] and sum(met) >= 4 else sum(met) / len(met)
    return under


def unseen(o):
    # (not to the camera: what a camera cannot see is not baked either)
    o.visible_diffuse = o.visible_glossy = o.visible_transmission = o.visible_shadow = False


def answers(o, samples):
    pick([o])
    scene.cycles.samples = samples
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="VERTEX_COLORS")
    got = np.empty(len(o.data.vertices) * 4, np.float32)
    o.data.color_attributes["light"].data.foreach_get("color", got)
    return got.reshape(-1, 4)[:, :3].mean(1)


def lit_by(bulb, parts, much, tint=(1, 1, 1)):
    """Switch it on: its bulb, or each of its flames."""
    flames = [p["o"].matrix_world.translation + Vector((0, 0, FLAME_UP)) for p in parts if p["name"] == "flame"]
    out = []
    for at in flames or [bulb]:
        l = bpy.data.lights.new("bulb", "POINT")
        l.energy, l.color = much * (FLAME_BRIGHT if flames else BRIGHT.get(KIND, 1.0)), tint
        l.shadow_soft_size = FLAME_R if flames else BULB_R.get(KIND, 0.02)
        out.append(bpy.data.objects.new("bulb", l))
        out[-1].location = at
        scene.collection.objects.link(out[-1])
    return out


def portrait(lo, hi, bulb, parts, who):
    """
    A picture of it for the tray, and for a browser that cannot draw it: from a little above, by a window on the left.
    Beside it goes one of just the parts that take a colour, white on black, so that it can be shown in any.
    """
    # (in the tray a record and its sleeve have a cover of our own)
    grey = [(p["o"].data.materials, p["o"].data.materials[0]) for p in parts if p["name"] in COVERED]
    for p in parts:
        if p["name"] in COVERED:
            p["o"].data.materials[0] = importlib.import_module("kinds.player").covered(p["name"], True)
    mid, half = (lo + hi) / 2, float(max(hi[0] - lo[0], hi[2] - lo[2]) / 2 * 1.1 + 0.12 * (hi[1] - lo[1]))
    c = bpy.data.cameras.new("portrait")
    c.type = "ORTHO"
    c.ortho_scale = half * 2
    cam = bpy.data.objects.new("portrait", c)
    scene.collection.objects.link(cam)
    up = math.radians(14 if UPRIGHT else 3)
    cam.location = mid + np.array([0, -math.cos(up), math.sin(up)]) * 3
    cam.rotation_euler = (math.pi / 2 - up, 0, 0)
    was = scene.camera
    scene.camera = cam
    v = np.array([-0.62, -0.42, 0.66])
    v /= np.linalg.norm(v)
    shine(lambda d: 0.42 + 0.1 * d[..., 2] + 9.0 * np.exp(14 * (d @ v - 1)))
    lights = lit_by(bulb, parts, 5, (1, 0.72, 0.42)) if bulb else []
    r = scene.render
    r.resolution_x = r.resolution_y = 256 if QUICK else 480
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.filepath = os.path.join(OUT, "thumb.png")
    scene.view_settings.view_transform = "AgX"
    scene.cycles.samples = 48 if QUICK else 256
    scene.cycles.use_denoising = True
    bpy.ops.render.render(write_still=True)
    scene.cycles.use_denoising = False
    if any(who.values()):
        undo = [showing(m, "Who") for m in {sl.material for p in parts for sl in p["o"].material_slots if sl.material}]
        scene.view_settings.view_transform = "Standard"
        scene.cycles.samples = 16
        r.filepath = os.path.join(OUT, "worn.png")
        bpy.ops.render.render(write_still=True)
        scene.view_settings.view_transform = "AgX"
        for u in undo:
            u()
    for on, m in grey:
        on[0] = m
    scene.camera = was
    bpy.data.objects.remove(cam)
    for l in lights:
        bpy.data.objects.remove(l)
    return [round(float(mid[0]), 4), round(float(mid[2]), 4), round(half, 4)]


RINGS, REACH = 96, 1.6


def main():
    objs = built()
    mark = fingerprint(objs)
    if mark == WAS:
        print("SAME", KIND, mark, flush=True)
        return
    parts = gather(objs)
    for p in parts:
        p["two"] = p["sheet"] or any(surface_of(m)[2] > 0.02 for m in p["o"].data.materials if m)
    # a flame shines and is not lit; it is drawn by the browser
    lit = [p for p in parts if p["name"] != "flame"]
    lo, hi = bounds([p["o"] for p in parts])
    print("BOX", np.round(lo, 3), np.round(hi, 3), flush=True)
    mats, W, H, spots = lay_out(parts)
    ms = [s["mat"] for s in mats.values()]
    says = {m.name: surface_of(m) for m in ms}
    got = textures(parts, mats, W, H, spots)
    finish = {}
    for m in ms:
        p, t, through, who = says[m.name]
        g = lambda k: float(p.inputs[k].default_value) if p and k in p.inputs else 0.0
        finish[m.name] = {
            "through": through, "who": who, "glass": g("Transmission Weight"), "coat": g("Coat Weight"), "sheen": g("Sheen Weight"), "spec": g("Specular IOR Level"),
            "metal": metal_of(m, got["Metallic"], spots[m.name], mats[m.name]["size"]) if p else 0.0, "shines": shines(m), "colour": middling(got["Base Color"], spots[m.name], mats[m.name]["size"]),
        }
    # from here on the folder is half made: without its description nobody will take it for a finished one
    for f in [f for f in os.listdir(OUT) if f in ("meta.json", "worn.png", "thumb.png") or f.startswith("tex-")]:
        os.remove(os.path.join(OUT, f))
    for k, v in got.items():
        np.save(os.path.join(OUT, "tex-" + k.replace(" ", "").lower() + ".npy"), v.astype(np.float16))

    only([p["o"] for p in parts])
    picture = portrait(lo, hi, getattr(things, "BULB", {}).get(KIND), parts, {m: f["who"] for m, f in finish.items()})
    matte(mats)
    # (the light of a sky is even: with two and a half times as many it says the same to the eye. A bulb in a shade is not)
    n, bulbs = (96, 192) if QUICK else (240, 1280)
    size = hi - lo
    if UPRIGHT:
        reach = float(max(size[0], size[1]) / 2 + max(abs(lo[0] + hi[0]), abs(lo[1] + hi[1])) / 2 + 0.9 * size[2] + 0.02)
        back = 0.0
    else:
        reach = float(max(size[0], size[2]) / 2 + 1.2 * size[1] + 0.03)
        back = float(hi[1]) + 0.002
        if SURFACE == "wall":
            back = 0.0
    floor = ground(reach, back)
    askers = Askers(lit)
    only([p["o"] for p in lit] + [floor, askers.o])
    light = {}

    def ask(samples):
        for q, v in askers.ask(samples).items():
            light.setdefault(q, []).append(v)

    px = 96 if QUICK else 192
    gm = floor.data.materials[0]
    gp = gm.node_tree.nodes["Principled BSDF"]
    shades = []
    for k in range(len(LOBES)):
        shine(lobe(k))
        ask(n)
        # and what it stands on: with it there, and (known exactly) without
        im = image("shade", px, px)
        aim([gm], im)
        pick([floor])
        scene.cycles.samples = n
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="atlas", target="IMAGE_TEXTURES", margin=0)
        shades.append(pixels(im)[..., 0])
        print("LIGHT", k + 1, "of", len(LOBES), flush=True)  # (art/pieces.py watches that this goes on)
    # the light that comes back up from what it stands on, its own shadow on it and all
    gp.inputs["Base Color"].default_value = (0.8, 0.8, 0.8, 1)
    shine(lambda d: ((d @ FRAME)[..., 2] > 0) * 1.0)
    ask(n)
    for q in light:
        light[q][12] = (light[q][12] - sum(light[q][:12])) / 0.8
    dark()
    bulb = getattr(things, "BULB", {}).get(KIND)
    sends = under = None
    if bulb:
        gp.inputs["Base Color"].default_value = (0.36, 0.222, 0.122, 1)
        lit_by(bulb, parts, 14)
        ask(bulbs)
        print("BULB", flush=True)
        # how much it sends each way: a ball of paper round it, far off, that throws nothing back
        floor.hide_render = True
        R, up, round_ = 5.0, 128, 12
        v, f = [], []
        for i in range(up + 1):
            a = math.pi * i / up
            for j in range(round_):
                c = 2 * math.pi * (j + 0.5 * (i % 2)) / round_
                v.append((bulb[0] + R * math.sin(a) * math.cos(c), bulb[1] + R * math.sin(a) * math.sin(c), bulb[2] - R * math.cos(a)))
        for i in range(up):
            for j in range(round_):
                a, b_ = i * round_ + j, i * round_ + (j + 1) % round_
                f.append((a, a + round_, b_ + round_, b_))
        ball = add("ball", v, f, flat_material("paper", 0.8), True)
        unseen(ball)
        ball.data.color_attributes.active_color = ball.data.color_attributes.new("light", "FLOAT_COLOR", "POINT")
        got_ = []
        for _ in range(2):  # (whichever side faces in)
            got_.append(answers(ball, bulbs * 4))
            ball.data.flip_normals()
        g = max(got_, key=lambda g: g.sum())
        g = g.reshape(up + 1, round_)
        sends = g.mean(1) * R * R
        bpy.data.objects.remove(ball)
        # and close by, on what it stands on, where a shade is not a point: in rings, each a little further out
        if UPRIGHT:
            v, f = [], []
            for i in range(RINGS):
                a = REACH * (max(i, 0.02) / (RINGS - 1)) ** 2
                v += [(a * math.cos(2 * math.pi * j / 24), a * math.sin(2 * math.pi * j / 24), 0.0006) for j in range(24)]
            for i in range(RINGS - 1):
                f += [(i * 24 + j, i * 24 + 24 + j, i * 24 + 24 + (j + 1) % 24, i * 24 + (j + 1) % 24) for j in range(24)]
            disc = add("disc", v, f, flat_material("paper", 0.8))
            unseen(disc)
            disc.data.color_attributes.active_color = disc.data.color_attributes.new("light", "FLOAT_COLOR", "POINT")
            under = answers(disc, bulbs).reshape(RINGS, 24).mean(1)
            bpy.data.objects.remove(disc)

    # ---- everything out, in the piece's own metres
    out = {"tex": [W, H]}
    for i, p in enumerate(parts):
        o = p["o"]
        me = o.data
        mw = np.array(o.matrix_world)
        turned = np.linalg.inv(mw[:3, :3]).T
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        vi = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get("vertex_index", vi)
        no = np.empty(len(me.loops) * 3, np.float32)
        me.corner_normals.foreach_get("vector", no)
        no = no.reshape(-1, 3) @ turned.T
        mi = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get("material_index", mi)
        out[f"{i}.co"] = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
        out[f"{i}.vi"] = vi if np.linalg.det(mw[:3, :3]) > 0 else vi.reshape(-1, 3)[:, ::-1].ravel()
        no = no / np.maximum(np.linalg.norm(no, axis=1, keepdims=True), 1e-9)
        uv = loops_uv(me, "atlas")
        if p["name"] in COVERED:
            out[f"{i}.made"] = loops_uv(me, MADE)  # where a cover goes on it
        if np.linalg.det(mw[:3, :3]) < 0:
            no, uv = (a.reshape(-1, 3, a.shape[-1])[:, ::-1].reshape(-1, a.shape[-1]) for a in (no, uv))
            p["asked"] = p.get("asked", np.zeros(len(vi), np.int32)).reshape(-1, 3)[:, ::-1].ravel()
        out[f"{i}.no"], out[f"{i}.uv"], out[f"{i}.mi"] = no, uv, np.repeat(mi, 3)
        if p in lit:
            # as it was found, a row for each place that was asked; which of them each corner of each triangle goes by
            out[f"{i}.asked"], out[f"{i}.beside"] = p["asked"], p["beside"]
            for side, word in (1, "light"), (-1, "other"):
                if (o.name, side) in light:
                    out[f"{i}.{word}"], out[f"{i}.{word}-covered"] = np.stack(light[o.name, side], -1), p["covered"][side]
    if sends is not None:
        out["sends"] = sends
    if under is not None:
        out["under"] = under
    out["shades"] = np.stack(shades, -1)
    np.savez(os.path.join(OUT, "mesh.npz"), **out)
    meta = {
        "kind": KIND, "mark": mark, "on": SURFACE, "low": lo.tolist(), "high": hi.tolist(), "reach": reach, "back": back,
        "bulb": list(bulb) if bulb else None, "lobes": (LOBES @ FRAME.T).tolist(), "sharp": SHARP,
        "picture": picture,
        "parts": [{"name": p["name"], "sheet": p["sheet"], "pivot": p["pivot"], "says": p["says"], "finish": [finish[m.name] for m in p["o"].data.materials]} for p in parts],
    }
    json.dump(meta, open(os.path.join(OUT, "meta.json"), "w"), indent=1)
    print("BAKED", KIND, mark, flush=True)


main()
