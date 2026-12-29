# The room's lights put together as they are at some moment of the day, for looking at things: the browser does this live
# (src/client/lifelike/scene.ts); this is the same, with a few moments picked out.
from lights import *  # noqa: F403 (and craft)
from mathutils import Vector

# what is on: the room's own lights in a colour and a strength, the sun (the side it comes in on, how far it is turned, how
# steep it falls, its colour and strength), and how far the eye is open
RIGS = {
    "day": ({"sideA": (1.02, 0.96, 0.9, 1.0), "sideB": (0.95, 0.98, 1.0, 0.55), "fill": (1, 0.98, 0.95, 0.16)}, ("a", 38, 24, (1, 0.82, 0.6), 1.7), 0.56),
    "side": ({"sideA": (1.0, 0.95, 0.9, 1.2), "fill": (1, 1, 1, 0.03)}, None, 1.0),
    "other": ({"sideB": (1.0, 0.95, 0.9, 1.2), "fill": (1, 1, 1, 0.03)}, None, 1.0),
    "lamp": ({"lamp": (1, 0.6, 0.29, 1.1), "string": (1, 0.62, 0.3, 0.55), "sideA": (0.34, 0.47, 0.9, 0.09), "sideB": (0.34, 0.47, 0.9, 0.09), "fill": (1, 0.65, 0.4, 0.04)}, None, 1.9),
    # the whole room: a morning on the left while it is evening on the right, and night with the lamps on
    "morning": ({"sideA": (1.02, 0.95, 0.89, 1.0), "sideB": (1.0, 0.86, 0.72, 0.6), "fill": (1, 0.95, 0.88, 0.14)}, ("a", 41, 23, (1, 0.72, 0.45), 2.6), 0.78),
    "night": ({"lamp": (1, 0.6, 0.29, 1.15), "string": (1, 0.62, 0.3, 0.42), "sideA": (0.34, 0.47, 0.9, 0.08), "sideB": (0.4, 0.45, 0.85, 0.11), "fill": (1, 0.62, 0.36, 0.03)}, None, 1.75),
}


def light(rig, bulbs=None):
    """Put a moment's lights in the room. `bulbs` are the places where lamps are on (without it, where the first one stands).
    Returns the lights and the exposure."""
    made = []
    on, sun, exposure = RIGS[rig]
    for name, (r, g, b, k) in on.items():
        lit = LIGHTS[name]()
        if name == "lamp" and bulbs is not None:
            one = lit[0]
            for i, (at, much) in enumerate(bulbs):
                o = one if i == 0 else one.copy()
                if i:
                    o.data = one.data.copy()
                    scene.collection.objects.link(o)
                    lit.append(o)
                o.location = at
                o["much"] = much
        for o in lit:
            o.data.color = (r, g, b)
            o.data.energy *= k * o.get("much", 1.0)
            made.append(o)
    if sun:
        side, turn, fall, tint, power = sun
        l = bpy.data.lights.new("sun", "SUN")
        l.energy, l.color, l.angle = power * 1.6, tint, 0.02
        o = bpy.data.objects.new("sun", l)
        t, f = math.radians(turn), math.radians(fall)
        d = Vector((math.cos(f) * math.sin(t) * (1 if side == "a" else -1), math.cos(f) * math.cos(t), -math.sin(f)))
        o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(o)
        made.append(o)
    return made, exposure


def tone(x):
    """From light to a picture, by the browser's own curve."""
    x = np.maximum(x, 0)
    y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
    return np.clip(y, 0, 1) ** (1 / 2.2)


def clear(samples):
    """How a look is rendered: few samples, then the noise taken out."""
    honest()
    c = scene.cycles
    c.samples, c.use_denoising, c.denoiser = samples, True, "OPENIMAGEDENOISE"
    c.denoising_input_passes, c.denoising_prefilter = "RGB_ALBEDO_NORMAL", "ACCURATE"
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = "Raw"
    scene.render.image_settings.file_format = "OPEN_EXR"
    scene.render.image_settings.color_depth = "32"


def picture(out):
    """Render what the camera sees now: light, as (rows from the bottom, columns, 3)."""
    scene.render.filepath = out + ".exr"
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(out + ".exr")
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    os.remove(out + ".exr")
    return px.reshape(h, w, 4)[..., :3]


def keep(a, path):
    """Write a finished picture (rows from the bottom)."""
    out = bpy.data.images.new("out", a.shape[1], a.shape[0])
    out.pixels.foreach_set(np.concatenate([a, np.ones((*a.shape[:2], 1), dtype=np.float32)], 2).astype(np.float32).ravel())
    out.filepath_raw, out.file_format = path, "PNG"
    out.save()
    bpy.data.images.remove(out)
    print("LOOK", path, a.shape[1], "x", a.shape[0], flush=True)
