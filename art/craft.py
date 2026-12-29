# What the room and everything in it is made with in Blender: the camera, the materials and the shapes.
# Import this first (`from craft import *`): it empties the file and sets the renderer up. The assets folder is the first
# argument after `--`, whichever script is being run.
#
# THE MASKS. Besides its colour, every surface says what it is, in passes of their own (see mask, sky and cover below;
# `passes()` asks the renderer for them). Every one is 0 or 1, and no two are ever 1 in the same place, so along an edge
# they share out the pixel between them.
#
#   mask    in the room        red = paint, the plaster of the walls and the ceiling
#                              green = cloth, the sofa
#                              blue = wood, the table
#           in a piece         red = the part that takes a colour: its person's, or one of its own. It is made in a grey
#                                    of 0.6, to be multiplied by that colour (divide by 0.6 first)
#                              green = the part that shines when the piece is lit: a shade, a bulb, a flame
#   sky     in the room        red = what is outside the left window, green = outside the right one
#   cover   in a piece         where the cover of the album goes, on the record's label and on the sleeve:
#                              red, green = how far across and how far down the cover (0..1), blue = 1
#
# AS_MADE is the colour each of the room's three is on the average, in linear light. Another colour is laid on by
# multiplying what is there by (that colour / AS_MADE).
import math
import os
import sys

import bpy
import numpy as np

ASSETS = os.path.abspath(sys.argv[sys.argv.index("--") + 1])
AS_MADE = {"paint": (0.70, 0.655, 0.585), "cloth": (0.36, 0.385, 0.345), "wood": (0.36, 0.222, 0.122)}
PAINT, CLOTH, WOOD = (1, 0, 0), (0, 1, 0), (0, 0, 1)
WEARS, SHINES = (1, 0, 0), (0, 1, 0)

# ---- the camera, shared with the browser (src/shared/camera.ts) ------------------------------------------------------------------
UNITS = 560.0  # room units in a metre, on the wall
EYE_Y = 430.0  # the height of the eye, in room units from the top
EYE_Z = 1.274  # the same height, in metres from the floor
D = 2.6  # metres from the eye to the wall
TABLE_Z = 0.74  # the height of the table, in metres
VIEW = (-600.0, 2200.0, -500.0, 1300.0)  # what the pictures cover, in room units: left, right, top, bottom


def X(u):
    return (u - 800.0) / UNITS


def Z(v):
    return EYE_Z - (v - EYE_Y) / UNITS


# ---- a clean file -----------------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "METAL"
scene.cycles.device = "GPU"
scene.world = bpy.data.worlds.new("dark")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.0


# ---- materials --------------------------------------------------------------------------------------------
def tex(nt, name, kind, scale, rot=0.0, offset=(0, 0, 0), noncolor=False, coords="Object"):
    img = bpy.data.images.load(os.path.join(ASSETS, name, f"{kind}.jpg"), check_existing=True)
    if noncolor:
        img.colorspace_settings.name = "Non-Color"
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = img
    n.projection = "BOX"
    n.projection_blend = 0.2
    c = nt.nodes.new("ShaderNodeTexCoord")
    m = nt.nodes.new("ShaderNodeMapping")
    m.inputs["Scale"].default_value = (scale, scale, scale)
    m.inputs["Rotation"].default_value = (0, 0, rot)
    m.inputs["Location"].default_value = offset
    nt.links.new(c.outputs[coords], m.inputs[0])
    nt.links.new(m.outputs[0], n.inputs[0])
    return n


def passes(layer=None):
    """Ask for everything the browser needs to know about a surface besides how it is lit."""
    vl = layer or scene.view_layers[0]
    for name in ("mask", "sky", "cover"):
        if name not in vl.aovs:
            a = vl.aovs.add()
            a.name = name
            a.type = "COLOR"
    vl.use_pass_diffuse_color = vl.use_pass_normal = vl.use_pass_position = vl.use_pass_combined = True
    return vl


def mask(nt, rgb, name="mask"):
    """Say what a surface is (see THE MASKS above)."""
    a = nt.nodes.new("ShaderNodeOutputAOV")
    a.aov_name = name
    a.inputs["Color"].default_value = (*rgb, 1)
    return a


def cover(nt, uv="UVMap"):
    """The cover of the album goes here: its corners are the corners of the mesh's UV map."""
    a = mask(nt, (0, 0, 1), "cover")
    n = nt.nodes.new("ShaderNodeUVMap")
    n.uv_map = uv
    x = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(n.outputs[0], x.inputs[0])
    down = nt.nodes.new("ShaderNodeMath")
    down.operation = "SUBTRACT"
    down.inputs[0].default_value = 1.0
    nt.links.new(x.outputs[1], down.inputs[1])
    c = nt.nodes.new("ShaderNodeCombineXYZ")
    c.inputs[2].default_value = 1.0
    nt.links.new(x.outputs[0], c.inputs[0])
    nt.links.new(down.outputs[0], c.inputs[1])
    nt.links.new(c.outputs[0], a.inputs["Color"])
    return a


# How the parts that take a colour are made: grey, for the browser to colour, or (ROOM_WORN=1, for looking at) in the
# colours of the two stand-in people.
WORN = {"a": (0.62, 0.085, 0.075), "b": (0.075, 0.19, 0.50)} if os.environ.get("ROOM_WORN") else {}


def worn(who, otherwise=(0.6, 0.6, 0.6)):
    return WORN.get(who, otherwise)


def material(name, base=(0.8, 0.8, 0.8), rough=0.6, spec=0.5, m=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*base, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = spec
    if m:
        mask(mat.node_tree, m)
    return mat, b, mat.node_tree


def middle(img):
    """How bright a scan is on the average, in linear light."""
    if "middle" not in img:
        px = np.empty(len(img.pixels), dtype=np.float32)
        img.pixels.foreach_get(px)
        img["middle"] = float(np.mean(px.reshape(-1, 4)[::97, :3] ** 2.2))
    return img["middle"]


def surfaced(name, src, scale, tint, keep, bump, rough=None, rot=0.0, offset=(0, 0, 0), m=None, spec=0.4):
    """A scanned surface, pulled toward a colour of our own: `keep` is how much of the scan's own variation stays."""
    mat, b, nt = material(name, m=m, spec=spec)
    t = tex(nt, src, "Diffuse", scale, rot, offset)
    grey = nt.nodes.new("ShaderNodeRGBToBW")
    nt.links.new(t.outputs[0], grey.inputs[0])
    # the scan's brightness around its own middle, as a multiplier on our colour
    var = nt.nodes.new("ShaderNodeMapRange")
    var.clamp = False
    mid = middle(t.image)
    var.inputs["From Min"].default_value = 0.0
    var.inputs["From Max"].default_value = mid
    var.inputs["To Min"].default_value = 1 - keep
    var.inputs["To Max"].default_value = 1.0
    nt.links.new(grey.outputs[0], var.inputs["Value"])
    mul = nt.nodes.new("ShaderNodeVectorMath")
    mul.operation = "SCALE"
    mul.inputs[0].default_value = tint
    nt.links.new(var.outputs[0], mul.inputs["Scale"])
    nt.links.new(mul.outputs[0], b.inputs["Base Color"])
    if bump:
        h = tex(nt, src, "Displacement", scale, rot, offset, True)
        bn = nt.nodes.new("ShaderNodeBump")
        bn.inputs["Strength"].default_value = 1.0
        bn.inputs["Distance"].default_value = bump
        nt.links.new(h.outputs[0], bn.inputs["Height"])
        nt.links.new(bn.outputs[0], b.inputs["Normal"])
    if rough is None:
        r = tex(nt, src, "Rough", scale, rot, offset, True)
        nt.links.new(r.outputs[0], b.inputs["Roughness"])
    else:
        b.inputs["Roughness"].default_value = rough
    return mat


# ---- shapes -----------------------------------------------------------------------------------------------
def add(mesh_name, verts, faces, mat, smooth=False):
    me = bpy.data.meshes.new(mesh_name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(mesh_name, me)
    scene.collection.objects.link(o)
    if mat:
        me.materials.append(mat)
    if smooth:
        me.shade_smooth()
    return o


def box(name, x0, x1, y0, y1, z0, z1, mat, bevel=0.0):
    c = [((x0 + x1) / 2), ((y0 + y1) / 2), ((z0 + z1) / 2)]
    hx, hy, hz = (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2
    v = [(sx * hx, sy * hy, sz * hz) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    o = add(name, v, f, mat)
    o.location = c
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL")
        b.width = bevel
        b.segments = 4
        o.data.shade_smooth()
    return o


def lathe(name, profile, mat, steps=96):
    """Turn a profile (radius, height) round an upright axis."""
    v, f = [], []
    n = len(profile)
    for i in range(steps):
        a = 2 * math.pi * i / steps
        v += [(r * math.cos(a), r * math.sin(a), h) for r, h in profile]
    for i in range(steps):
        j = (i + 1) % steps
        f += [(i * n + k, j * n + k, j * n + k + 1, i * n + k + 1) for k in range(n - 1)]
    o = add(name, v, f, mat, True)
    return o


def bring(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSETS, name, f"{name}.gltf"))
    return [o for o in bpy.data.objects if o not in before]


def bounds(objs):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ v.co for o in objs if o.type == "MESH" for v in o.data.vertices]
    a = np.array([tuple(p) for p in pts])
    return a.min(0), a.max(0)


def place(objs, at, height=None, turn=0.0, tilt=0.0):
    """Stand a set of imported meshes at a point, at a given height, turned about the upright axis."""
    lo, hi = bounds(objs)
    k = height / (hi[2] - lo[2]) if height else 1.0
    e = bpy.data.objects.new("at", None)
    scene.collection.objects.link(e)
    mid = bpy.data.objects.new("mid", None)
    scene.collection.objects.link(mid)
    mid.parent = e
    mid.location = (-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2])
    for o in objs:
        if o.parent is None:
            o.parent = mid
    e.location = at
    e.scale = (k, k, k)
    e.rotation_euler = (tilt, 0, turn)
    return e


# ---- looking at it ------------------------------------------------------------------------------------------
def eye_():
    """The camera everything is seen from (src/shared/camera.ts)."""
    cam = bpy.data.cameras.new("eye")
    o = bpy.data.objects.new("eye", cam)
    scene.collection.objects.link(o)
    scene.camera = o
    o.location = (X((VIEW[0] + VIEW[1]) / 2), -D, EYE_Z)
    o.rotation_euler = (math.pi / 2, 0, 0)
    cam.sensor_fit = "HORIZONTAL"
    cam.sensor_width = 36
    cam.lens = 36 * D / ((VIEW[1] - VIEW[0]) / UNITS)
    cam.shift_y = (EYE_Y - (VIEW[2] + VIEW[3]) / 2) / (VIEW[1] - VIEW[0])
    cam.clip_start = 0.05
    return o


def honest():
    """How light is followed about the room."""
    c = scene.cycles
    c.use_adaptive_sampling = False
    c.max_bounces = 12
    c.diffuse_bounces = 6
    c.transparent_max_bounces = 32
    c.caustics_reflective = c.caustics_refractive = False
    c.sample_clamp_indirect = 4
