# Mixes the rendered lights into one picture, to look at a room before packing it.
#   blender -b -noaudio -P art/mix.py -- <renders> <out.png> "sideA=1,.9,.8,1.2;lamp=1,.6,.3,1" ["sideA=…" <out2.png> …]
# Each light is r,g,b,strength.
import os
import sys

import numpy as np
import OpenImageIO as oiio

a = sys.argv[sys.argv.index("--") + 1 :]
src = a[0]


def load(name, want):
    b = oiio.ImageBuf(os.path.join(src, name + ".exr"))
    s = b.spec()
    px = b.get_pixels(oiio.FLOAT).reshape(s.height, s.width, s.nchannels)
    idx = []
    for ch in "RGB" if want != "Normal" and want != "Position" else "XYZ":
        idx.append(next(i for i, c in enumerate(s.channelnames) if c.endswith(f"{want}.{ch}")))
    return px[..., idx]


def tone(x):
    # a soft shoulder, the same curve as the browser's
    x = np.maximum(x, 0)
    y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
    return np.clip(y, 0, 1) ** (1 / 2.2)


cache = {}
for out, recipe in zip(a[1::2], a[2::2]):
    total = 0
    for part in recipe.split(";"):
        name, v = part.split("=")
        r, g, b, k = map(float, v.split(","))
        if name not in cache:
            cache[name] = load(name, "Combined")
        total = total + cache[name] * np.array([r, g, b]) * k
    img = np.ascontiguousarray(tone(total), dtype=np.float32)
    buf = oiio.ImageBuf(oiio.ImageSpec(img.shape[1], img.shape[0], 3, "uint8"))
    buf.set_pixels(buf.roi, img)
    buf.write(out)
    print("MIXED", out, {n: [round(float(np.percentile(c, p)), 3) for p in (50, 99)] for n, c in cache.items()})
