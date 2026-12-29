# The lifelike room, built and lit in Blender (Cycles).
#
#   bash art/blender.sh art/room.py -- <assets folder> <output folder> [preview|full] [only,these,lights]
#
# The browser does not render the room in 3D. It gets:
#   - what the room is made of (albedo, surface direction, distance), once
#   - how each light in it falls, one picture per light, all in white
# and mixes the lights live, each at the colour and strength of that moment (see src/client/lifelike/). Light simply
# adds up, so any mixture of them is as true as the renders are. art/pack.py turns the output into what is shipped.
#
# Everything on the wall is placed in room units (1600 x 1000, see src/shared/doc.ts). The camera is in art/craft.py and
# in src/shared/camera.ts, which must agree. The room itself is in shell.py, sofa.py and table.py; the furniture in
# things.py, and the lights in lights.py.
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lights import *  # noqa: E402,F403 (and craft)
from shell import shell  # noqa: E402
from sofa import sofa  # noqa: E402
from table import table  # noqa: E402

shell()
sofa()
table()

# ---- what stands in it --------------------------------------------------------------------------------------
# ROOM_BARE=1 leaves it out, as the browser wants it: it paints the furniture itself, wherever it stands.
if not os.environ.get("ROOM_BARE"):
    import things

    things.furnish()

eye = eye_()

# ---- rendering --------------------------------------------------------------------------------------------
if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :]
    OUT = os.path.abspath(argv[1])
    FULL = len(argv) > 2 and argv[2] == "full"
    ONLY = set(argv[3].split(",")) if len(argv) > 3 and argv[3] else None
    os.makedirs(OUT, exist_ok=True)

    passes()
    scene.view_settings.view_transform = "Raw"
    s = scene.render.image_settings
    if hasattr(s, "media_type"):
        s.media_type = "MULTI_LAYER_IMAGE"
    s.file_format = "OPEN_EXR_MULTILAYER"
    s.color_depth = "32"
    s.exr_codec = "ZIP"
    scene.render.film_transparent = False
    honest()


    def render(name, width, samples, denoise):
        scene.render.resolution_x = width
        scene.render.resolution_y = round(width * (VIEW[3] - VIEW[2]) / (VIEW[1] - VIEW[0]))
        scene.render.resolution_percentage = 100
        scene.cycles.samples = samples
        scene.cycles.use_denoising = denoise
        if denoise:
            scene.cycles.denoiser = "OPENIMAGEDENOISE"
            scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
            scene.cycles.denoising_prefilter = "ACCURATE"
        scene.render.filepath = os.path.join(OUT, name + ".exr")
        bpy.ops.render.render(write_still=True)
        print("DONE", name, flush=True)


    wide = 1600 if FULL else 800
    if not ONLY or "made" in ONLY:
        render("made", 4096 if FULL else 1400, 160 if FULL else 32, False)
    for name, make in LIGHTS.items():
        if ONLY and name not in ONLY:
            continue
        lit = make()
        render(name, wide, 640 if FULL else 192, True)
        for o in lit:
            bpy.data.objects.remove(o)
    if os.environ.get("ROOM_BLEND"):
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "room.blend"))
