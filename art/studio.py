# Where the small things on the wall are photographed: pins, stickers, lamps, the candle, what lies in the drawer.
# Import it first (`from studio import *`); it empties the file and sets the renderer up.
#
# Everything is measured in room units (560 to a metre, see src/shared/camera.ts): x to the right, y up, z out of the wall
# toward us, and the wall itself is z = 0. The camera looks straight at it. The light is that of a room with tall windows
# (a real one, so that brass and glass have something to reflect), stronger from above, soft, and white: the room's own
# light is laid over the pictures in the browser, in its own colour.
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

CACHE = os.path.expanduser(os.environ.get("ROOM_ART", "~/.cache/room-art"))
ROOM_LIGHT = os.path.join(CACHE, "wall", "studio", "lebombo_1k.hdr")  # from Poly Haven (CC0)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
_p = bpy.context.preferences.addons["cycles"].preferences
_p.compute_device_type = "METAL"
_p.get_devices()
for _d in _p.devices:
    _d.use = _d.type == "METAL"
scene.cycles.device = "GPU"
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.cycles.max_bounces = 16
scene.cycles.transmission_bounces = 12
scene.cycles.sample_clamp_indirect = 6
scene.render.film_transparent = True
# keeps the colours of things as they are, and only rolls off the brightest glints
scene.view_settings.view_transform = "Khronos PBR Neutral"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "16"


def light(room=1.0, above=1.0, turn=0.0):
    """The room round it (seen in shiny things), and a wide soft light above and in front."""
    w = bpy.data.worlds.new("room")
    scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes["Background"]
    bg.inputs[1].default_value = room
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(ROOM_LIGHT, check_existing=True)
    # only how bright it is: a coloured room would colour the things twice
    grey = nt.nodes.new("ShaderNodeRGBToBW")
    m = nt.nodes.new("ShaderNodeMapping")
    c = nt.nodes.new("ShaderNodeTexCoord")
    # (This way the room hangs upside down: its sunlit floor is above. That is on purpose. Tried the right way up, brass and
    # glass were lit from below, and everything lay flatter.)
    m.inputs["Rotation"].default_value = (math.radians(-90), 0, turn)
    nt.links.new(c.outputs["Generated"], m.inputs[0])
    nt.links.new(m.outputs[0], env.inputs[0])
    nt.links.new(env.outputs[0], grey.inputs[0])
    nt.links.new(grey.outputs[0], bg.inputs[0])
    l = bpy.data.lights.new("above", "AREA")
    l.shape = "RECTANGLE"
    l.size, l.size_y = 1500, 700
    l.energy = 2.0e7 * above  # white paper comes out just short of white
    o = bpy.data.objects.new("above", l)
    o.location = (-160, 900, 620)
    scene.collection.objects.link(o)
    aim(o, (0, 0, 0))
    return o


def aim(o, at):
    o.rotation_euler = (Vector(at) - Vector(o.location)).to_track_quat("-Z", "Y").to_euler()


def look(x0, y0, x1, y1, scale, samples=256):
    """Frame a rectangle of the wall. `scale` is how many pixels a room unit gets."""
    cam = bpy.data.cameras.new("eye")
    cam.type = "ORTHO"
    w, h = x1 - x0, y1 - y0
    cam.ortho_scale = max(w, h)
    cam.clip_end = 5000
    o = bpy.data.objects.new("eye", cam)
    o.location = ((x0 + x1) / 2, (y0 + y1) / 2, 1500)
    scene.collection.objects.link(o)
    scene.camera = o
    scene.render.resolution_x, scene.render.resolution_y = round(w * scale), round(h * scale)
    scene.cycles.samples = samples
    return o


def shoot(path):
    """Take the picture. Anything with an edge keeps it: the background is clear."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    scene.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)
    print("SHOT", path, flush=True)


# ---- what things are made of --------------------------------------------------------------------------------


def stuff(name, colour=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, spec=0.5, **more):
    """A material. `more` sets any other input of the Principled shader by its name, with _ for spaces."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Specular IOR Level"].default_value = spec
    for k, v in more.items():
        b.inputs[k.replace("_", " ")].default_value = v
    return m


def worn(m, scale=0.4, rough=0.12, bump=0.03, detail=6.0):
    """Nothing real is perfectly even: vary how rough a surface is, and how flat."""
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    base = b.inputs["Roughness"].default_value
    c = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    r = nt.nodes.new("ShaderNodeMapRange")
    r.inputs["To Min"].default_value = max(0.02, base - rough)
    r.inputs["To Max"].default_value = min(1.0, base + rough)
    k = nt.nodes.new("ShaderNodeBump")
    k.inputs["Strength"].default_value = 1.0
    k.inputs["Distance"].default_value = bump
    nt.links.new(c.outputs["Object"], n.inputs["Vector"])
    nt.links.new(n.outputs[0], r.inputs["Value"])
    nt.links.new(r.outputs[0], b.inputs["Roughness"])
    nt.links.new(n.outputs[0], k.inputs["Height"])
    nt.links.new(k.outputs[0], b.inputs["Normal"])
    return m


BRASS = (0.78, 0.53, 0.23)


def brass(rough=0.24):
    return worn(stuff("brass", BRASS, rough, 1.0), 0.6, 0.08, 0.02)


# ---- shapes -------------------------------------------------------------------------------------------------


def mesh(name, verts, faces, m, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    if m:
        me.materials.append(m)
    if smooth:
        me.shade_smooth()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def turned(name, profile, m, steps=128):
    """Turn a profile, (distance from the axis, height out of the wall), round an axis that points at us."""
    n = len(profile)
    v = [(r * math.cos(a), r * math.sin(a), z) for a in (2 * math.pi * i / steps for i in range(steps)) for r, z in profile]
    f = [(i * n + k, ((i + 1) % steps) * n + k, ((i + 1) % steps) * n + k + 1, i * n + k + 1) for i in range(steps) for k in range(n - 1)]
    return mesh(name, v, f, m)


def catcher(size=2000):
    """The wall behind, which only shows the shadow that falls on it."""
    o = mesh("wall", [(-size, -size, 0), (size, -size, 0), (size, size, 0), (-size, size, 0)], [(0, 1, 2, 3)], stuff("wall", (0.7, 0.7, 0.7), 0.9), False)
    o.is_shadow_catcher = True
    return o
