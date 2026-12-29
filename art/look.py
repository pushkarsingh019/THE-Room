# A look at the furniture, large and in different light, on one sheet: for judging it while it is being made.
#   bash art/blender.sh art/look.py -- <assets> <out.png> "mug who=a" "mug who=b" … [views=near,room] [lights=day,side,lamp]
#        [px=700] [samples=96] [stage=plain|room] [zoom=1]
# Each kind is a row; each view in each light a column. The views: "room" is exactly what is seen of it from where we sit,
# where it stands on the first day; "near" is from close by, "back" from behind, "top" from above; "az,el" (30:12) is from
# any other side. "spin=90" after a kind turns it (what stands by the wall shows its back with spin=180, for there the
# "back" view looks out of the wall). zoom=2 looks at the middle of it from half as wide. "all" is every kind there is.
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.environ.setdefault("ROOM_WORN", "1")
from rigs import *  # noqa: E402,F403 (and lights, craft)

import things  # noqa: E402
from bpy_extras.object_utils import world_to_camera_view  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 2 :]
OUT = os.path.abspath(argv[0])
opts = dict(a.split("=", 1) for a in argv[1:] if "=" in a.split(" ")[0])
rows = [a for a in argv[1:] if "=" not in a.split(" ")[0]]
if rows == ["all"]:
    rows = [k + (" who=" + "ab"[i % 2]) for i, k in enumerate(things.BUILD) if k != "sample"]
VIEWS = opts.get("views", "near,room").split(",")
IN = opts.get("lights", "day,side,lamp").split(",")
PX, SAMPLES, ZOOM = int(opts.get("px", 700)), int(opts.get("samples", 96)), float(opts.get("zoom", 1))

# ---- the stage: a table top and a wall in the room's own colours, or the room itself
if opts.get("stage") == "room":
    from shell import shell
    from sofa import sofa
    from table import table

    shell()
    sofa()
    table()
else:
    wall = surfaced("wall", "painted_plaster_wall", 0.45, AS_MADE["paint"], 0.55, 0.002, 0.85)
    oak = surfaced("oak", "oak_veneer_05", 1.2, AS_MADE["wood"], 0.9, 0.0004, 0.4, rot=math.pi / 2)
    add("wall", [(-4, 0, 0), (4, 0, 0), (4, 0, 3), (-4, 0, 3)], [(0, 1, 2, 3)], wall)
    box("board", -1.1, 1.1, -2.42, -0.5, TABLE_Z - 0.04, TABLE_Z, oak, 0.003)
    if any(r.split()[0] in ("cushion", "cushion-b", "blanket") for r in rows):
        cloth = surfaced("cloth", "rough_linen", 3, AS_MADE["cloth"], 0.5, 0.001, 0.95)
        box("seat", -2, 2, -0.8, -0.1, 0.4, things.HEIGHT["sofa"], cloth, 0.05)
        box("back", -2, 2, -0.12, -0.01, 0.4, 0.9, cloth, 0.05)

cam = bpy.data.cameras.new("near")
near = bpy.data.objects.new("near", cam)
scene.collection.objects.link(near)
sitting = eye_()
clear(SAMPLES)
PLACES = {k: (on, u, v) for k, on, u, v, _ in things.OWN}


def meshes(e):
    return [o for o in [e, *e.children_recursive] if o.type == "MESH"]


def frame(e, view):
    """Point the camera at a piece, so that it fills the picture."""
    lo, hi = bounds(meshes(e))
    mid = Vector((lo + hi) / 2)
    r = scene.render
    r.resolution_percentage = 100
    r.use_border = r.use_crop_to_border = False
    if view == "room":
        scene.camera = sitting
        W_ = VIEW[1] - VIEW[0]
        r.resolution_x, r.resolution_y = 2800, 1800
        pts = [world_to_camera_view(scene, sitting, Vector((x, y, z))) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]
        x0, x1, y0, y1 = min(p.x for p in pts), max(p.x for p in pts), min(p.y for p in pts), max(p.y for p in pts)
        half = max((x1 - x0) * W_, (y1 - y0) * 1800) * 0.62 / ZOOM
        k = PX / (2 * half)
        r.resolution_x, r.resolution_y = round(2800 * k), round(1800 * k)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x = cx - half / 2800, cx + half / 2800
        r.border_min_y, r.border_max_y = cy - half / 1800, cy + half / 1800
        return
    az, el = {"near": (-24, 17), "right": (32, 14), "front": (0, 12), "back": (150, 20), "top": (0, 80), "low": (-12, 3)}.get(view) or map(float, view.split(":"))
    size = float(np.linalg.norm(hi - lo))
    cam.lens = 70
    cam.sensor_width = 36
    cam.clip_start = 0.01
    dist = size * 0.56 / math.tan(cam.angle / 2) / ZOOM ** 0.5
    if ZOOM > 1:
        cam.lens *= ZOOM ** 0.5
    a, b = math.radians(az), math.radians(el)
    near.location = mid + Vector((math.sin(a) * math.cos(b), -math.cos(a) * math.cos(b), math.sin(b))) * dist
    near.rotation_euler = (mid - near.location).to_track_quat("-Z", "Y").to_euler()
    r.resolution_x = r.resolution_y = PX
    scene.camera = near


def number(x):
    try:
        return float(x) if "." in x else int(x)
    except ValueError:
        return x


sheet_ = []
for row in rows:
    kind, *how = row.split()
    how = dict(h.split("=", 1) for h in how)
    at = how.pop("at", None)
    on, u, v = PLACES.get(kind) or things.PLACES.get(kind, ("table", 0.35, 0.8))
    if at:
        u, v = map(float, at.split(","))
    size, spin, who = float(how.pop("size", 1)), float(how.pop("spin", 0)), how.pop("who", None if kind == "blanket" else "a") or None  # (a blanket is oat, until somebody gives it a colour)
    try:
        # whatever else is said goes to the kind itself: a way to try several of something at once ("mug belly=0.04")
        e = things.stand(kind, on, u, v, size, who=who, **{k: number(x) for k, x in how.items()})
    except Exception:  # one that is broken does not keep the others from being seen
        traceback.print_exc()
        continue
    e.rotation_euler = (0, 0, math.radians(spin))
    bpy.context.view_layer.update()
    lo, hi = bounds(meshes(e))
    dg = bpy.context.evaluated_depsgraph_get()
    tris = sum(len(p.vertices) - 2 for o in meshes(e) for p in o.evaluated_get(dg).data.polygons)
    print("MADE", row, "size", [round(float(x), 3) for x in hi - lo], "foot", [round(float(x), 3) for x in (lo[0] - u, lo[1] + v if on != "wall" else lo[1], lo[2] - (things.HEIGHT.get(on, 0) or v))], "triangles", tris, flush=True)
    line = []
    for rig in IN:
        # a lamp is looked at by its own light, and with the eye a little less open
        lit, exposure = light(rig, [(e.matrix_world @ Vector(things.BULB[kind]), 1.0)] if kind in things.BULB else None)
        if rig == "lamp" and kind in things.BULB:
            exposure *= 0.6
        for view in VIEWS:
            frame(e, view)
            p = tone(picture(OUT) * exposure)
            full = np.zeros((PX, PX, 3), dtype=np.float32)
            h, w = min(PX, p.shape[0]), min(PX, p.shape[1])
            full[:h, :w] = p[:h, :w]
            line.append(full)
        for o in lit:
            bpy.data.objects.remove(o)
    sheet_.append(np.concatenate(line, 1))
    for o in [e, *e.children_recursive]:
        bpy.data.objects.remove(o)
keep(np.concatenate(sheet_[::-1], 0), OUT)
