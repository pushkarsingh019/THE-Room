# Materials written the way one would say them, instead of node by node:
#
#   m = Mat("glaze", WEARS)
#   speck = m.noise(m.at(), 900)
#   m.out(base=m.mix(speck, (0.6, 0.6, 0.6), (0.4, 0.4, 0.4)), rough=0.1 + 0.2 * speck, height=(speck, 0.0002))
#   mug.data.materials.append(m.mat)
#
# Whatever comes out of one line (an S) can go into the next, and takes part in sums: + - * / ** with numbers, with colours
# (r, g, b) and with one another.
from craft import *  # noqa: F403


class S:
    """The outcome of a node: a number, a colour or a direction that differs from place to place."""

    def __init__(self, m, socket):
        self.m, self.socket = m, socket

    @property
    def many(self):
        return self.socket.type in ("RGBA", "VECTOR")

    def _with(self, op, other, swap=False):
        a, b = (other, self) if swap else (self, other)
        return self.m.sum(op, a, b)

    def __add__(self, o): return self._with("ADD", o)
    def __radd__(self, o): return self._with("ADD", o, True)
    def __sub__(self, o): return self._with("SUBTRACT", o)
    def __rsub__(self, o): return self._with("SUBTRACT", o, True)
    def __mul__(self, o): return self._with("MULTIPLY", o)
    def __rmul__(self, o): return self._with("MULTIPLY", o, True)
    def __truediv__(self, o): return self._with("DIVIDE", o)
    def __rtruediv__(self, o): return self._with("DIVIDE", o, True)
    def __pow__(self, o): return self.m.sum("POWER", self, o)

    def part(self, i):
        """One of the three numbers of a colour or a direction."""
        n = self.m.new("ShaderNodeSeparateXYZ")
        self.m.put(n.inputs[0], self)
        return S(self.m, n.outputs[i])


class Mat:
    def __init__(self, name, is_=None):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.b = self.nt.nodes["Principled BSDF"]
        if is_:
            self.aov = mask(self.nt, is_)

    # ---- the plumbing
    def new(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def put(self, socket, value):
        if value is None:
            return
        if isinstance(value, S):
            self.nt.links.new(value.socket, socket)
        elif isinstance(value, (tuple, list)):
            socket.default_value = (*value, 1) if socket.type == "RGBA" and len(value) == 3 else tuple(value)
        elif socket.type == "RGBA":
            socket.default_value = (value, value, value, 1)
        elif socket.type == "VECTOR":
            socket.default_value = (value, value, value)
        else:
            socket.default_value = value

    def sum(self, op, a, b=None, c=None, clamp=False):
        many = any((isinstance(x, S) and x.many) or isinstance(x, (tuple, list)) for x in (a, b, c))
        if many and op == "POWER":
            n = self.new("ShaderNodeGamma")
            self.put(n.inputs[0], a)
            self.put(n.inputs[1], b)
            return S(self, n.outputs[0])
        n = self.new("ShaderNodeVectorMath" if many else "ShaderNodeMath", operation=op)
        if not many:
            n.use_clamp = clamp
        for i, x in enumerate((a, b, c)):
            self.put(n.inputs[i], x) if x is not None else None
        return S(self, n.outputs["Value"] if op in ("DOT_PRODUCT", "LENGTH", "DISTANCE") else n.outputs[0])

    def only(self, where, is_):
        """Mark it as `is_` (see THE MASKS in craft.py), but only where `where` is 1."""
        self.put(mask(self.nt, is_).inputs["Color"], self.mix(where, (0, 0, 0), is_))

    # ---- where
    def at(self, coords="Object", scale=1.0, turn=(0, 0, 0), move=(0, 0, 0), of=None):
        """A place on the thing: "Object" in metres from its origin, "UV", "Generated" 0..1 across it, "Normal"."""
        if isinstance(scale, (int, float)):
            scale = (scale,) * 3
        if of is None:
            of = S(self, self.new("ShaderNodeTexCoord").outputs[coords])
        n = self.new("ShaderNodeMapping")
        self.put(n.inputs[0], of)
        n.inputs["Scale"].default_value = scale
        n.inputs["Rotation"].default_value = turn
        n.inputs["Location"].default_value = move
        return S(self, n.outputs[0])

    def facing(self):
        """The way the surface looks, in the room: part(2) is 1 on top of things."""
        return S(self, self.new("ShaderNodeNewGeometry").outputs["Normal"])

    def chance(self):
        """A number of its own for each separate piece of a mesh (a leaf, a book)."""
        return S(self, self.new("ShaderNodeNewGeometry").outputs["Random Per Island"])

    def corner(self, dist=0.02, inside=False):
        """0 in the open … 1 where things meet and dust and shade gather. With `inside`, 1 at outer edges instead."""
        n = self.new("ShaderNodeAmbientOcclusion", inside=inside, samples=8)
        n.inputs["Distance"].default_value = dist
        return 1.0 - S(self, n.outputs["AO"])

    def edge(self, radius=0.002):
        """1 along the edges of a thing, where hands and years have worn it; 0 on its flats."""
        b = self.new("ShaderNodeBevel", samples=8)
        b.inputs["Radius"].default_value = radius
        d = self.sum("DOT_PRODUCT", S(self, b.outputs[0]), self.facing())
        return self.step(d, 0.995, 0.86)

    # ---- patterns
    def noise(self, at=None, scale=5.0, detail=4.0, rough=0.5, bend=0.0, colour=False, kind="FBM"):
        n = self.new("ShaderNodeTexNoise", noise_type=kind)
        self.put(n.inputs["Vector"], at or self.at())
        self.put(n.inputs["Scale"], scale)
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        n.inputs["Distortion"].default_value = bend
        return S(self, n.outputs[1 if colour else 0])

    def cells(self, at=None, scale=5.0, feature="F1", random=1.0, colour=False):
        """Voronoi cells: how far to the nearest middle ("F1") or edge ("DISTANCE_TO_EDGE"), or a colour for each."""
        n = self.new("ShaderNodeTexVoronoi", feature=feature)
        self.put(n.inputs["Vector"], at or self.at())
        self.put(n.inputs["Scale"], scale)
        n.inputs["Randomness"].default_value = random
        return S(self, n.outputs["Color" if colour else "Distance"])

    def wave(self, at=None, scale=5.0, bend=0.0, detail=2.0, kind="BANDS", way="X", profile="SIN"):
        n = self.new("ShaderNodeTexWave", wave_type=kind, wave_profile=profile)
        setattr(n, "bands_direction" if kind == "BANDS" else "rings_direction", way)
        self.put(n.inputs["Vector"], at or self.at())
        n.inputs["Scale"].default_value = scale
        n.inputs["Distortion"].default_value = bend
        n.inputs["Detail"].default_value = detail
        return S(self, n.outputs["Fac"])

    def scan(self, name, kind="Diffuse", at=None, box=True):
        """A picture out of the assets: a scanned surface by its name, or a file by its path from the assets folder."""
        path = os.path.join(ASSETS, name if "." in os.path.basename(name) else os.path.join(name, kind + ".jpg"))
        img = bpy.data.images.load(path, check_existing=True)
        if kind != "Diffuse":
            img.colorspace_settings.name = "Non-Color"
        n = self.new("ShaderNodeTexImage", image=img)
        if box:
            n.projection = "BOX"
            n.projection_blend = 0.2
        self.put(n.inputs[0], at or self.at())
        s = S(self, n.outputs[0])
        s.image = img
        return s

    # ---- shaping numbers and colours
    def grey(self, s):
        n = self.new("ShaderNodeRGBToBW")
        self.put(n.inputs[0], s)
        return S(self, n.outputs[0])

    def step(self, s, lo, hi, a=0.0, b=1.0):
        """Smoothly from `a` where s is lo to `b` where it is hi."""
        n = self.new("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        self.put(n.inputs["Value"], s)
        for k, v in zip(("From Min", "From Max", "To Min", "To Max"), (lo, hi, a, b)):
            self.put(n.inputs[k], v)
        return S(self, n.outputs[0])

    def ramp(self, s, *stops):
        """Through a row of colours or numbers: ramp(s, (0, dark), (0.4, mid), (1, light))."""
        n = self.new("ShaderNodeValToRGB")
        self.put(n.inputs[0], s)
        e = n.color_ramp.elements
        while len(e) < len(stops):
            e.new(0.5)
        plain = all(isinstance(c, (int, float)) for _, c in stops)
        for x, (p, c) in zip(e, stops):
            x.position = p
            x.color = (c, c, c, 1) if isinstance(c, (int, float)) else (*c, 1)
        return self.grey(S(self, n.outputs[0])) if plain else S(self, n.outputs[0])

    def mix(self, how_much, a, b, kind="MIX"):
        """`a` where how_much is 0, `b` where it is 1 (colours; numbers do as well)."""
        n = self.new("ShaderNodeMix", data_type="RGBA", blend_type=kind)
        n.clamp_factor = True
        self.put(n.inputs[0], how_much)
        self.put(n.inputs[6], a)
        self.put(n.inputs[7], b)
        return S(self, n.outputs[2])

    def shift(self, s, hue=0.5, sat=1.0, val=1.0):
        n = self.new("ShaderNodeHueSaturation")
        for k, v in (("Hue", hue), ("Saturation", sat), ("Value", val), ("Color", s)):
            self.put(n.inputs[k], v)
        return S(self, n.outputs[0])

    def toned(self, s, tint, keep=1.0):
        """A scan pulled to a colour of ours: `keep` is how much of its own light and dark stays."""
        return tint * (self.grey(s) * (keep / middle(s.image)) + (1.0 - keep))

    # ---- the surface
    def bump(self, height, deep, on=None):
        """`height` 0..1 stands `deep` metres out of the surface."""
        n = self.new("ShaderNodeBump")
        n.inputs["Strength"].default_value = 1.0
        self.put(n.inputs["Distance"], deep)
        self.put(n.inputs["Height"], height)
        if on:
            self.put(n.inputs["Normal"], on)
        return S(self, n.outputs[0])

    def normal_map(self, s, strength=1.0):
        n = self.new("ShaderNodeNormalMap")
        n.inputs[0].default_value = strength
        self.put(n.inputs[1], s)
        return S(self, n.outputs[0])

    def out(self, base=None, rough=None, height=None, normal=None, **more):
        """Finish. `height` is (a number 0..1, metres) or a list of those; `more` are the principled shader's own inputs:
        metal, spec, sheen, sheen_rough, coat, coat_rough, glass, ior, alpha, flesh (light going in and coming out again,
        with flesh_deep metres), streak (anisotropic), streak_turn, glow."""
        names = {
            "metal": "Metallic", "spec": "Specular IOR Level", "sheen": "Sheen Weight", "sheen_rough": "Sheen Roughness", "sheen_tint": "Sheen Tint",
            "coat": "Coat Weight", "coat_rough": "Coat Roughness", "coat_ior": "Coat IOR", "glass": "Transmission Weight", "ior": "IOR", "alpha": "Alpha",
            "flesh": "Subsurface Weight", "flesh_deep": "Subsurface Scale", "flesh_tint": "Subsurface Radius", "streak": "Anisotropic", "streak_turn": "Anisotropic Rotation",
            "tangent": "Tangent", "glow": "Emission Strength", "glow_tint": "Emission Color", "coat_normal": "Coat Normal",
        }
        self.put(self.b.inputs["Base Color"], base)
        self.put(self.b.inputs["Roughness"], rough)
        for k, v in more.items():
            self.put(self.b.inputs[names[k]], v)
        if height:
            for h, deep in height if isinstance(height, list) else [height]:
                normal = self.bump(h, deep, normal)
        self.put(self.b.inputs["Normal"], normal)
        return self.mat

    def through(self, tint, share=0.4, over=None):
        """Let light through from behind, as a leaf or a shade does: `share` of it, in this colour."""
        t = self.new("ShaderNodeBsdfTranslucent")
        self.put(t.inputs[0], tint)
        x = self.new("ShaderNodeMixShader")
        self.put(x.inputs[0], share)
        self.nt.links.new(self.b.outputs[0], x.inputs[1])
        self.nt.links.new(t.outputs[0], x.inputs[2])
        self.nt.links.new(x.outputs[0], self.nt.nodes["Material Output"].inputs[0])
        return self.mat
