# The empty room, as the browser needs it. It paints the furniture itself, so nothing is in these pictures but the room.
#
#   python3 art/watched.py <log> art/empty.py -- <assets> <work folder> [preview|full] [only,these,parts] [light=only,these]
#
# The parts, each a file of numbers in the work folder for art/pack.py:
#   (wall-made and table-made: only what they are made of, and not the light)
#   wall    everything but the table, from where we sit: what it is made of, and how each light falls on it. The table is
#           there, throwing its light and its shadow; only the camera does not see it, so that what is behind its edge is
#           known when an eye moves.
#   table   the table from straight above: what it is made of, and how each light falls on it, without its shine. The
#           shine depends on where one looks from, so the browser adds that.
#   round   what there is to be seen all round from the middle of the table, for each light: for reflections in a glaze
#   ask     the same, tiny, from many places on the table, the sofa and the wall: how the light falls on a piece there
#   bounce  what a lamp's light does after it has landed, for a lamp in each of a few places. (Where it lands first, the
#           browser works out itself, for a lamp stands anywhere and things throw shadows in it.)
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lights import *  # noqa: E402,F403 (and craft)
from shell import shell  # noqa: E402
from sofa import sofa  # noqa: E402
import table as board  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 2 :]
WORK = os.path.abspath(argv[0])
FULL = "full" in argv[1:]
ONLY = next((set(a.split(",")) for a in argv[1:] if a not in ("full", "preview", "cpu") and "=" not in a), None)
# (all the lights at full size are an hour's work, and others wait for their turn: some at a time)
SOME = next((set(a[6:].split(",")) for a in argv[1:] if a.startswith("light=")), None)
os.makedirs(WORK, exist_ok=True)

shell()
sofa()
board.table()
OAK = [o for o in bpy.data.objects if o.name.startswith("board")]
TABLE = OAK + [o for o in bpy.data.objects if o.name.startswith("leg")]
ROOM = {k: v for k, v in LIGHTS.items() if k != "lamp"}  # (a lamp is furniture)

# what of the table is in its picture: past its edges by a little, and as far toward us as anybody can see
TOP = (-board.HALF - 0.004, board.HALF + 0.004, -1.95, board.FAR + 0.004)
MIDDLE = (0.0, -0.95, TABLE_Z + 0.2)  # where `round` is seen from
# where `ask` asks: across, out from the wall, up from the floor
ASK = {
    "table": ([-1.0, -0.6, -0.2, 0.2, 0.6, 1.0], [0.56, 0.85, 1.2], [TABLE_Z + 0.07, TABLE_Z + 0.32]),
    "sofa": ([-1.1, -0.55, 0.0, 0.55, 1.1], [0.24], [0.78]),
    "wall": ([-1.15, -0.4, 0.4, 1.15], [0.07], [1.25, 1.95]),
}
# where `bounce` has a lamp: on the table, across and out from the wall, and one on the wall, across and up
BOUNCE = {"table": ([-0.95, -0.48, 0.0, 0.48, 0.95], [0.62, 1.1]), "wall": ([-0.95, 0.0, 0.95], [1.75])}
BULB_UP, BULB_OUT = 0.285, 0.12


# ---------------------------------------------------------------- rendering
vl = passes()
# how rough the table is from place to place: hands have polished some of it
vl.aovs.add().name = "rough"
for m in {s.material for o in TABLE for s in o.material_slots if s.material}:
    r = next(n for n in m.node_tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled").inputs["Roughness"]
    a = mask(m.node_tree, (r.default_value,) * 3, "rough")
    if r.is_linked:
        m.node_tree.links.new(r.links[0].from_socket, a.inputs["Color"])
vl.use_pass_diffuse_indirect = vl.use_pass_diffuse_direct = True
scene.view_settings.view_transform = "Raw"
s = scene.render.image_settings
if hasattr(s, "media_type"):
    s.media_type = "MULTI_LAYER_IMAGE"
s.file_format = "OPEN_EXR_MULTILAYER"
s.color_depth = "32"
s.exr_codec = "ZIP"
scene.render.film_transparent = False
scene.render.resolution_percentage = 100
scene.render.use_persistent_data = True
honest()
if "cpu" in argv[1:]:
    scene.cycles.device = "CPU"


def render(w, h, samples, clean, wants):
    import OpenImageIO as oiio

    r, c = scene.render, scene.cycles
    r.resolution_x, r.resolution_y = w, h
    c.samples, c.use_denoising = samples, clean
    if clean:
        c.denoiser, c.denoising_input_passes, c.denoising_prefilter = "OPENIMAGEDENOISE", "RGB_ALBEDO_NORMAL", "ACCURATE"
    r.filepath = os.path.join(WORK, "now.exr")
    bpy.ops.render.render(write_still=True)
    got = {}
    for i in range(oiio.ImageBuf(r.filepath).nsubimages):
        b = oiio.ImageBuf(r.filepath, i, 0)
        q = b.spec()
        got[q.get_string_attribute("name").split(".", 1)[-1]] = b.get_pixels(oiio.FLOAT).reshape(q.height, q.width, q.nchannels)[..., :3]
    os.remove(r.filepath)
    return [got[w] for w in wants]


def keep(name, a, kind=np.float16):
    np.save(os.path.join(WORK, name + ".npy"), np.asarray(a, kind))
    print("DONE", name, np.asarray(a).shape, flush=True)


def want(part):
    return not ONLY or part in ONLY


def made(part):
    """Whether what a part is made of is wanted. (With only some of the lights, it was there before.)"""
    return want(part + "-made") or (want(part) and not SOME)


def some():
    assert set(SOME or ()) <= set(ROOM), f"there is no light called {', '.join(set(SOME) - set(ROOM))}"
    return [(n, make) for n, make in ROOM.items() if not SOME or n in SOME]


def taken(objs):
    for o in objs:
        bpy.data.objects.remove(o)


def camera(kind, at, face):
    cam = bpy.data.cameras.new("c")
    o = bpy.data.objects.new("c", cam)
    scene.collection.objects.link(o)
    cam.type = kind
    o.location, o.rotation_euler = at, face
    cam.clip_start = 0.01
    scene.camera = o
    return cam


def panorama(at):
    c = camera("PANO", at, (math.pi / 2, 0, 0))
    c.panorama_type = "EQUIRECTANGULAR"
    return c


def seen(lit, yes=True):
    for o in lit:
        o.visible_camera = yes


FLOOR = 0.05  # nothing is treated as darker than this, so a light divided by its surface stays sane
ratio = lambda lit, a: lit / np.maximum(a, FLOOR)

# ---------------------------------------------------------------- the wall
if want("wall") or want("wall-made"):
    eye_()
    for o in TABLE:
        o.visible_camera = False
    w = 4096 if FULL else 1400
    wide = 1600 if FULL else 800
    tall = lambda w: round(w * (VIEW[3] - VIEW[2]) / (VIEW[1] - VIEW[0]))
    if made("wall"):
        alb, nor, pos, m, sky = render(w, tall(w), 160 if FULL else 32, False, ["Diffuse Color", "Normal", "Position", "mask", "sky"])
        for n, a in (("albedo", alb), ("normal", nor), ("dist", pos[..., 1] + D), ("mask", m), ("sky", sky)):
            keep("wall-" + n, a)
    if want("wall"):
        for name, make in some():
            lit = make()
            got, a = render(wide, tall(wide), 640 if FULL else 160, True, ["Combined", "Diffuse Color"])
            keep("wall-" + name, ratio(got, a))
            taken(lit)
    for o in TABLE:
        o.visible_camera = True

# ---------------------------------------------------------------- the table
if want("table") or want("table-made"):
    c = camera("ORTHO", ((TOP[0] + TOP[1]) / 2, (TOP[2] + TOP[3]) / 2, TABLE_Z + 0.5), (0, 0, 0))
    c.sensor_fit = "HORIZONTAL"
    c.ortho_scale = TOP[1] - TOP[0]
    tall = lambda w: round(w * (TOP[3] - TOP[2]) / (TOP[1] - TOP[0]))
    w = 4096 if FULL else 1200
    if made("table"):
        alb, nor, m, dull = render(w, tall(w), 96 if FULL else 24, False, ["Diffuse Color", "Normal", "mask", "rough"])
        for n, a in (("albedo", alb), ("normal", nor), ("mask", m), ("rough", dull[..., 0])):
            keep("table-" + n, a)
    if want("table"):
        shiny = {}
        for o in OAK:
            p = o.data.materials[0].node_tree.nodes["Principled BSDF"]
            shiny[p] = p.inputs["Specular IOR Level"].default_value
            p.inputs["Specular IOR Level"].default_value = 0
        w = 1024 if FULL else 512
        for name, make in some():
            lit = make()
            got, a = render(w, tall(w), 640 if FULL else 160, True, ["Combined", "Diffuse Color"])
            keep("table-" + name, ratio(got, a))
            taken(lit)
        for p, v in shiny.items():
            p.inputs["Specular IOR Level"].default_value = v

# ---------------------------------------------------------------- all round the table
if want("round"):
    panorama(MIDDLE)
    for name, make in some():
        lit = make()
        seen(lit)
        keep("round-" + name, render(512, 256, 512 if FULL else 128, True, ["Combined"])[0])
        taken(lit)


# ---------------------------------------------------------------- how light falls on what stands there
def places(where, of):
    """Every place of a grid, as x, y, z in Blender's metres."""
    if where == "bounce":
        us, vs = BOUNCE[of]
        return [(u, -v, TABLE_Z + BULB_UP) if of == "table" else (u, -BULB_OUT, v) for v in vs for u in us]
    us, vs, zs = ASK[of]
    return [(u, -v, z) for z in zs for v in vs for u in us]


def group(name, objs):
    if name not in vl.lightgroups:
        vl.lightgroups.add(name=name)
    for o in objs:
        o.lightgroup = name


def profile():
    """How a table lamp sends its light, for Blender: what art/bake.py found out about it."""
    path = os.path.expanduser(os.environ.get("LAMP_SENDS", "~/.cache/room-art/furniture/work/lamp/mesh.npz"))
    if not os.path.exists(path):
        path = path.replace("/work/", "/preview/")
    g = np.load(path)["sends"]
    np.save(os.path.join(WORK, "sends.npy"), g)  # (art/pack.py has to weigh it against the same lamp)
    a = np.linspace(0, 180, len(g))
    return "IESNA:LM-63-1995\nTILT=NONE\n1 1000 1 %d 1 1 2 0 0 0\n1 1 0\n%s\n0\n%s\n" % (len(g), " ".join(f"{x:.3f}" for x in a), " ".join(f"{x * 1000:.4f}" for x in g))


def bulbs():
    """One lamp in every place of BOUNCE, each a group of its own."""
    text = bpy.data.texts.new("sends")
    text.write(profile())
    out = {}
    for of in BOUNCE:
        for i, at in enumerate(places("bounce", of)):
            l = bpy.data.lights.new("lamp", "POINT")
            l.energy, l.shadow_soft_size = 14, 0.03
            if of == "table":
                l.use_nodes = True
                nt = l.node_tree
                n = nt.nodes.new("ShaderNodeTexIES")
                n.mode, n.ies = "INTERNAL", text
                n.inputs["Strength"].default_value = 1
                e = next(x for x in nt.nodes if x.bl_idname == "ShaderNodeEmission")
                nt.links.new(n.outputs[0], e.inputs["Strength"])
            o = bpy.data.objects.new("lamp", l)
            o.location = at
            o.visible_camera = False
            scene.collection.objects.link(o)
            out[f"{of}{i}"] = [o]
    return out


if want("ask") or want("bounce"):
    lamps = bulbs()
    for name, objs in lamps.items():
        group(name, objs)
    names = list(ROOM) + list(lamps)
    if want("ask"):
        lit = {n: make() for n, make in ROOM.items()}
        for n, objs in lit.items():
            seen(objs)
            group(n, objs)
        for of in ASK:
            rows = []
            for at in places("ask", of):
                c = panorama(at)
                rows.append(np.stack(render(32, 16, 8192 if FULL else 2048, False, [f"Combined_{n}" for n in names])))
            keep("ask-" + of, np.stack(rows))  # place, light, row, column, colour
        for objs in lit.values():
            taken(objs)
    if want("bounce"):
        # one at a time: what comes straight from the lamp has to be told apart from what comes round
        for objs in lamps.values():
            for o in objs:
                o.hide_render = True
        for of, size in (("wall", (160, round(160 * 1800 / 2800))), ("table", (96, 63))):
            if of == "wall":
                eye_()
                for o in TABLE:
                    o.visible_camera = False
            else:
                c = camera("ORTHO", ((TOP[0] + TOP[1]) / 2, (TOP[2] + TOP[3]) / 2, TABLE_Z + 0.5), (0, 0, 0))
                c.sensor_fit = "HORIZONTAL"
                c.ortho_scale = TOP[1] - TOP[0]
                for o in TABLE:
                    o.visible_camera = True
            rows, straight = [], []
            for objs in lamps.values():
                objs[0].hide_render = False
                d, i = render(*size, 2048 if FULL else 512, False, ["Diffuse Direct", "Diffuse Indirect"])
                objs[0].hide_render = True
                rows.append(i)
                straight.append(d)
            keep("bounce-" + of, np.stack(rows))
            keep("straight-" + of, np.stack(straight))

json.dump(
    {"top": TOP, "middle": MIDDLE, "ask": ASK, "bounce": BOUNCE, "bulbUp": BULB_UP, "bulbOut": BULB_OUT, "lights": list(ROOM), "full": FULL},
    open(os.path.join(WORK, "empty.json"), "w"),
)
print("EMPTY ROOM DONE", flush=True)
