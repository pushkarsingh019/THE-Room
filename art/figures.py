# Two stand-in people for looking at the room: nobody real. From Blender's human base meshes (CC0).
import math, sys, bpy, bmesh, mathutils
who, out = sys.argv[sys.argv.index("--")+1:][:2]
F = who == "ana"
name = "GEO-body_female_realistic" if F else "GEO-body_male_realistic"
src = bpy.data.objects[name]
mw = src.matrix_world.copy()
sc = bpy.data.scenes.new("s"); bpy.context.window.scene = sc
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 64; sc.cycles.use_denoising = True
cx = sum((mw @ v.co).x for v in src.data.vertices)/len(src.data.vertices)
eyez = 1.535 if F else 1.575
def mat(n, col, rough=.6, sss=0, bump=0, scale=60):
    m = bpy.data.materials.new(n); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*col,1); b.inputs["Roughness"].default_value = rough; b.inputs["Subsurface Weight"].default_value = sss
    b.inputs["Subsurface Radius"].default_value = (.012,.004,.002); b.inputs["Subsurface Scale"].default_value = 1
    if bump:
        nt = m.node_tree; t = nt.nodes.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = scale; t.inputs["Detail"].default_value = 6
        k = nt.nodes.new("ShaderNodeBump"); k.inputs["Distance"].default_value = bump; nt.links.new(t.outputs[0], k.inputs["Height"]); nt.links.new(k.outputs[0], b.inputs["Normal"])
    return m
def take(keep, grow, m, smooth=0, noise=None):
    me = src.data.copy(); me.transform(mw); bm = bmesh.new(); bm.from_mesh(me)
    for v in bm.verts: v.co.x -= cx
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(v.co)], context="VERTS"); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("part", me); sc.collection.objects.link(o); me.materials.clear(); me.materials.append(m); me.shade_smooth()
    if smooth: k = o.modifiers.new("s","SMOOTH"); k.iterations = smooth; k.factor = .6
    if grow: k = o.modifiers.new("d","DISPLACE"); k.strength = grow; k.mid_level = 0
    if noise:
        t = bpy.data.textures.new("n","CLOUDS"); t.noise_scale = noise[1]; k = o.modifiers.new("n","DISPLACE"); k.texture = t; k.strength = noise[0]
    k = o.modifiers.new("v","SUBSURF"); k.levels = k.render_levels = 1
    return o
skin = mat("skin", (.58,.34,.24) if F else (.40,.225,.145), .48, .25, .0004, 220)
hair = mat("hair", (.030,.014,.009) if F else (.012,.010,.010), .62, 0, .0025, 160)
wool = mat("wool", (.42,.13,.075) if F else (.060,.125,.155), .95, 0, .004, 190)
collar = eyez - (.215 if F else .235)
take(lambda c: c.z > eyez - .24 and abs(c.x) < .11, 0, skin)
take(lambda c: .6 < c.z < eyez - .118 and (c.z < eyez - .185 or math.hypot(c.x, c.y - .012) > .066), .016, wool, 6, (.006,.06))
def scalp(c):
    z, y = c.z - eyez, c.y
    if z < -.13 or abs(c.x) > .16 or (abs(c.x) > .070 and z < .035 and y < .035): return False
    line = .052 + max(0,(abs(c.x)-.03))*(-.55)   # the hairline, lower at the temples
    return (z > line + max(0, y+.07)*-1.15) and not (y < -.035 and z < line)
take(scalp, .015 if F else .011, hair, 5, (.010,.025))
def sphere(shape, m, rough=None):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=64, v_segments=32, radius=1); me = bpy.data.meshes.new("s"); bm.to_mesh(me); bm.free()
    for v in me.vertices: v.co = shape(*v.co)
    o = bpy.data.objects.new("s", me); sc.collection.objects.link(o); me.materials.append(m); me.shade_smooth(); return o
if F:  # hair down to the shoulders
    def fall(x,y,z):
        w = 1.0 if z > 0 else 1 + .16*(-z)
        return (x*.096*w, .038 + y*.075, eyez - .075 + z*.20)
    o = sphere(fall, hair); t = bpy.data.textures.new("h","CLOUDS"); t.noise_scale=.035; k=o.modifiers.new("d","DISPLACE"); k.texture=t; k.strength=.020
white, iris, pupil = mat("eye", (.8,.78,.75), .12), mat("iris", (.055,.028,.014), .06), mat("pupil", (.002,.002,.002), .05)
for s in ("L","R"):
    e = bpy.data.objects[f"{name}.eye.{s}"]; me = e.data.copy(); me.transform(e.matrix_world)
    for v in me.vertices: v.co.x -= cx
    o = bpy.data.objects.new("eye", me); sc.collection.objects.link(o); me.materials.clear()
    for m in (white, iris, pupil): me.materials.append(m)
    c = sum((v.co for v in me.vertices), mathutils.Vector())/len(me.vertices); r = max((v.co-c).length for v in me.vertices)
    for f in me.polygons:
        d = (f.center - c)/r; a = math.hypot(d.x, d.z)
        f.material_index = 2 if d.y < 0 and a < .24 else 1 if d.y < 0 and a < .52 else 0
    me.shade_smooth()
def box(at, size, col):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); me = bpy.data.meshes.new("b"); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("b", me); o.location = at; o.scale = size; me.materials.append(mat("b", col, .8)); sc.collection.objects.link(o)
box((0,2.2,1.5),(6,.1,4),(.55,.47,.38) if F else (.20,.25,.33)); box((-1.0,1.95,1.62),(1.0,.3,.04),(.35,.2,.1))
for i,c in enumerate([(.5,.1,.08),(.1,.25,.3),(.6,.5,.3),(.12,.12,.15),(.4,.3,.1),(.2,.35,.2)]): box((-1.38+i*.13,1.95,1.80),(.07+.02*(i%3),.2,.26+.05*(i%2)),c)
box((1.05,1.9,1.55),(.55,.05,.75),(.7,.68,.62))
cam = bpy.data.cameras.new("c"); cam.lens = 34; cam.dof.use_dof = True; cam.dof.focus_distance = .78; cam.dof.aperture_fstop = 2.6
co = bpy.data.objects.new("c", cam); co.location = (0,-.88,eyez); co.rotation_euler = (math.radians(88),0,0); cam.shift_y = -.075; sc.collection.objects.link(co); sc.camera = co
def light(at, size, w, col):
    l = bpy.data.lights.new("l","AREA"); l.size = size; l.energy = w; l.color = col; o = bpy.data.objects.new("l", l); o.location = at
    o.rotation_euler = (mathutils.Vector((0,0,eyez-.1))-mathutils.Vector(at)).to_track_quat("-Z","Y").to_euler(); sc.collection.objects.link(o)
light((-.9 if F else .9,-1.1,2.1),.9,26,(1,.93,.86)); light((1.2 if F else -1.2,-.8,1.6),1.2,7,(.85,.92,1)); light((0,1.4,2.6),1.5,30,(1,.9,.78))
sc.world = bpy.data.worlds.new("w"); sc.world.use_nodes = True; bg = sc.world.node_tree.nodes["Background"]; bg.inputs[0].default_value=(.5,.5,.55,1); bg.inputs[1].default_value=.35
sc.render.resolution_x, sc.render.resolution_y = 1344, 756; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"
sc.render.filepath = out; sc.render.image_settings.file_format = "PNG"; bpy.ops.render.render(write_still=True, scene=sc.name); print("FIG", who)
