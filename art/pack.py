# Turns the renders of the empty room (art/empty.py) into the one file the browser mixes, src/client/lifelike/room/empty.room,
# and the two sizes of what its walls and its table look like close up (fine.room for a computer, small.room for a phone).
#   python3 art/pack.py <work folder> [<output folder>]        (needs numpy and Pillow)
# How such a file is laid out is told in art/pieces.py; src/client/lifelike/gl/file.ts reads it.
import io
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "../src/client/lifelike/room")
FLOOR = 0.05
NEAR, FAR = 0.2, 3.4  # metres in front of the eye that the distance picture covers
says = json.load(open(os.path.join(WORK, "empty.json")))
LIGHTS = says["lights"]
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)
load = lambda n: np.load(os.path.join(WORK, n + ".npy")).astype(np.float32)


def size(a, w, h=None):
    h = h or round(a.shape[0] * w / a.shape[1])
    if a.ndim == 2:
        return np.asarray(Image.fromarray(a).resize((w, h), Image.LANCZOS if w < a.shape[1] else Image.BICUBIC))
    return np.stack([size(a[..., i], w, h) for i in range(a.shape[2])], -1)


def webp(a, **kw):
    f = io.BytesIO()
    a = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, -1)
    Image.fromarray(a).save(f, "WEBP", method=6, **kw)
    return f.getvalue()


def write(name, head, blobs):
    at = 0
    head["blobs"] = {}
    for k, b in blobs.items():
        head["blobs"][k] = [at, len(b)]
        at += len(b)
    j = json.dumps(head, separators=(",", ":")).encode()
    with open(os.path.join(OUT, name + ".room"), "wb") as f:
        f.write(b"room" + struct.pack("<I", len(j)) + j + b"".join(blobs.values()))
    print(f"{name}.room {(8 + len(j) + at) // 1024} KB: " + ", ".join(f"{k} {len(b) // 1024}" for k, b in blobs.items()))


def boxes(a, w):
    """Shrunk, or not, by plain averages: anything sharper overshoots beside what is bright, and a colour made of that is red."""
    h = round(a.shape[0] * w / a.shape[1])
    if a.ndim == 2:
        return np.asarray(Image.fromarray(a.astype(np.float32)).resize((w, h), Image.BOX))
    return np.stack([boxes(a[..., i], w) for i in range(a.shape[2])], -1)


def tint_of(l, w):
    """What colour a light has fallen in, half as strong. What is dark counts for less, but does not take the colour of what is bright beside it."""
    y = np.maximum(l @ LUM, 0)
    much = np.sqrt(y) + 1e-4
    t = np.clip(l / np.maximum(y, 1e-5)[..., None], 0, 2)
    t = boxes(t * much[..., None], w) / boxes(much, w)[..., None]
    return np.clip(t / np.maximum(t @ LUM, 1e-4)[..., None] * 0.5, 0, 1)


def lights(of, tops):
    """How bright, in grey, and what colour, small: colour changes slowly, and packed small it would come out in blotches."""
    out = {}
    tints = []
    for n in LIGHTS:
        l = load(f"{of}-{n}")
        y = l @ LUM
        top = float(max(np.percentile(y, 99.8), 1e-3))
        tops[n] = round(top, 4)
        out[f"{of}-{n}"] = webp(np.clip(y / top, 0, 1) ** (1 / 2.2), quality=88)
        tints.append(tint_of(l, 128 if of == "wall" else 64))
    out[f"{of}-tints"] = webp(np.concatenate(tints), lossless=True)
    return out


blobs, meta = {}, {}
# ---- the wall
tops = {}
blobs.update(lights("wall", tops))
nor = size(load("wall-normal"), 1600)
blobs["wall-normal"] = webp(nor * 0.5 + 0.5, quality=86)
# Distance in two bytes, one coarse and one fine, kept exactly. Where an edge runs through a spot it is that of the side which
# has more of it, and the third byte says how much the other side has: the browser lights both and mixes them, or every edge
# would be a staircase in the light of a lamp.
d = load("wall-dist")
w = 1600
h = round(d.shape[0] * w / d.shape[1])
at = lambda n, of: ((np.arange(n * 5) + 0.5) / (n * 5) * of).astype(int)
many = d[at(h, d.shape[0])][:, at(w, d.shape[1])].reshape(h, 5, w, 5).transpose(0, 2, 1, 3).reshape(h, w, 25)
lo, hi = many.min(-1), many.max(-1)
far = many > ((lo + hi) / 2)[..., None]
share = far.mean(-1)
edge = hi - lo > 0.05
mean = lambda m: (many * m).sum(-1) / np.maximum(m.sum(-1), 1)
d = np.where(edge, np.where(share > 0.5, mean(far), mean(~far)), many[..., 12])
q = (np.clip((d - NEAR) / (FAR - NEAR), 0, 1) * 65535).astype(np.uint32)
f = io.BytesIO()
other = np.where(edge, np.minimum(share, 1 - share) * 510, 0).round()
Image.fromarray(np.stack([q >> 8, q & 255, other], -1).astype(np.uint8)).save(f, "WEBP", lossless=True, method=6)
blobs["wall-dist"] = f.getvalue()
m, sky = load("wall-mask"), load("wall-sky")
blobs["wall-mask"] = webp(size(np.stack([m[..., 0], m[..., 1], np.maximum(sky[..., 0], sky[..., 1])], -1), 2048), quality=84)
# ---- the table
ttops = {}
blobs.update(lights("table", ttops))

for n in LIGHTS:
    w, t = load("wall-" + n), load("table-" + n)
    h, wd, _ = w.shape
    # the averages let the browser set its exposure
    meta[n] = {
        "wallTop": tops[n], "tableTop": ttops[n],
        "wall": round(float(w[int(h * 0.40) : int(h * 0.62), int(wd * 0.32) : int(wd * 0.68)].mean()), 4),
        "table": round(float(t[: int(t.shape[0] * 0.6), int(t.shape[1] * 0.2) : int(t.shape[1] * 0.8)].mean()), 4),
    }

# ---- all round
rounds = []
for n in LIGHTS:
    r = load("round-" + n)
    top = float(max(np.percentile(r, 99.6), 1e-3))
    meta[n]["roundTop"] = round(top, 4)
    rounds.append(np.clip(r / top, 0, 1) ** (1 / 2.2))
blobs["round"] = webp(np.concatenate(rounds), quality=84)

# ---- what a lamp's light does after it has landed. The lamp was lit by Blender's own scale: put it on ours, by what of
# it lands straight on the table, which the browser knows from what art/bake.py found.
sends = load("sends")
top = says["top"]
s = load("straight-table")
scales = []
for i, (v, u) in enumerate((v, u) for v in says["bounce"]["table"][1] for u in says["bounce"]["table"][0]):
    h, w = s.shape[1:3]
    X = top[0] + (np.arange(w) + 0.5) / w * (top[1] - top[0]) - u
    Y = top[3] - (np.arange(h) + 0.5) / h * (top[3] - top[2]) + v
    r2 = X[None] ** 2 + Y[:, None] ** 2 + says["bulbUp"] ** 2
    ang = np.arccos(says["bulbUp"] / np.sqrt(r2))
    ours = np.interp(ang, np.linspace(0, np.pi, len(sends)), sends) / r2 * says["bulbUp"] / np.sqrt(r2)
    there = s[i] @ LUM
    ok = (ang > 0.35) & (ang < 0.75) & (there > 0)
    scales.append(float(np.sum(ours[ok]) / np.sum(there[ok])) if ok.any() else np.nan)
print("lamp scales", np.round(scales, 4))
k = float(np.nanmedian(scales))
many = len(scales)
# and count each as a lamp that gives 1 in all: src/client/lifelike/paint.ts knows how much a lamp gives
total = lambda g: float(np.sum(g * np.sin(np.linspace(0, np.pi, len(g)))) / len(g))
BY = np.array([k / total(sends)] * many + [1 / total(np.full(129, 14 / (4 * np.pi**2)))] * (len(says["bounce"]["wall"][0]) * len(says["bounce"]["wall"][1])), np.float32)

# ---- from each place a piece can stand in
asks, asked = [], {}
for of in says["ask"]:
    a = load("ask-" + of)  # place, light, row, column, colour
    a = a.reshape(*a.shape[:2], 8, 2, 16, 2, 3).mean((3, 5))
    a[:, len(LIGHTS) :] *= BY[None, :, None, None, None]
    asked[of] = a.shape[0]
    asks.append(a.reshape(-1, 8, 16, 3))
a = np.concatenate(asks)
y = a @ LUM
most = np.maximum(y.max((1, 2)), 1e-5)
tint = a.sum((1, 2)) / np.maximum(y.sum((1, 2)), 1e-6)[:, None]
grey = np.clip(y / most[:, None, None], 0, 1) ** 0.5
rows = 40  # tiles across
pad = (-len(grey)) % rows
grey = np.concatenate([grey, np.zeros((pad, 8, 16))])
sheet = grey.reshape(-1, rows, 8, 16).transpose(0, 2, 1, 3).reshape(-1, rows * 16)
blobs["ask"] = webp(sheet, quality=92)
blobs["ask-scale"] = np.concatenate([most[:, None], tint], 1).astype("<f4").tobytes()
lamps = a.shape[0] // sum(asked.values()) - len(LIGHTS)

walls = len(says["bounce"]["wall"][0]) * len(says["bounce"]["wall"][1])
for of in ("wall", "table"):
    b = load("bounce-" + of)
    b *= BY[:, None, None, None]
    t = float(np.percentile(b, 99.8))
    meta.setdefault("bounce", {})[of] = {"top": round(t, 4), "size": [b.shape[2], b.shape[1]]}
    blobs["bounce-" + of] = webp(np.concatenate(list(np.clip(b / t, 0, 1) ** (1 / 2.2))), quality=90)

write("empty", {
    "near": NEAR, "far": FAR, "names": LIGHTS, "lights": {n: meta[n] for n in LIGHTS}, "bounce": {**meta["bounce"], "many": many + walls, "at": says["bounce"]},
    "ask": {of: {"us": v[0], "vs": v[1], "zs": v[2], "places": asked[of]} for of, v in says["ask"].items()}, "askTiles": rows, "lamps": lamps,
    "top": top, "middle": says["middle"], "wallLight": [load("wall-" + LIGHTS[0]).shape[1], load("wall-" + LIGHTS[0]).shape[0]], "tableLight": [load("table-" + LIGHTS[0]).shape[1], load("table-" + LIGHTS[0]).shape[0]],
}, blobs)

# ---- what it is all made of, sharp and less sharp
alb = np.maximum(load("wall-albedo"), FLOOR) ** (1 / 2.2)
h, w, _ = alb.shape
# (nobody ever sees what is under the middle of the table)
x0, x1, y0 = int(w * (60 + 600) / 2800), int(w * (1540 + 600) / 2800), int(h * (880 + 500) / 1800)
alb[y0:, x0:x1] = alb[y0 : y0 + 2, x0:x1].mean((0, 1))
tab = np.maximum(load("table-albedo"), 0.01) ** (1 / 2.2)
tn = load("table-normal")
tn = np.concatenate([tn[..., 0] * 2.0 + 0.5, tn[..., 1] * 2.0 + 0.5, load("table-rough")])  # (its relief is slight: four times as fine)
for name, wide, across, q in (("fine", w, tab.shape[1], 80), ("small", min(2048, w), min(1536, tab.shape[1]), 78)):
    n = min(across, 2048)
    write(name, {}, {
        "wall": webp(size(alb, wide) if wide != w else alb, quality=q + 2),
        "table": webp(size(tab, across) if across != tab.shape[1] else tab, quality=q),
        "table-normal": webp(np.concatenate([size(x, n) for x in np.split(tn, 3)]), quality=q),
    })

# ---- a small piece of each, to choose another colour by: as grey as it goes, so that the browser can lay any colour on it
day = sum(load("wall-" + n) for n in ("sideA", "fill"))
day = size(day, w, h) if day.shape[:2] != (h, w) else day
bit = lambda a, x, y, wide: a[int(h * (y + 500) / 1800) : int(h * (y + wide * 0.88 + 500) / 1800), int(w * (x + 600) / 2800) : int(w * (x + wide + 600) / 2800)]
wall = np.maximum(load("wall-albedo"), 0)
plaster, linen = bit(wall, 700, 180, 150), bit(wall * day, 690, 668, 130)
oak = np.maximum(load("table-albedo"), 0)
th, tw, _ = oak.shape
oak = oak[int(th * 0.3) : int(th * 0.3) + int(tw * 0.2 * 0.88), int(tw * 0.42) : int(tw * 0.62)]
for name, a, much in (("paint", plaster, 1.5), ("cloth", linen, 1.0), ("wood", oak, 1.0)):
    y = np.maximum(a @ LUM, 1e-4) ** (1 / 2.2)
    y = np.clip(0.88 * (1 + (y / y.mean() - 1) * much), 0, 1)
    Image.fromarray((size(y.astype(np.float32), 204, 180).clip(0, 1) * 255).astype(np.uint8)).convert("RGB").save(os.path.join(OUT, f"swatch-{name}.webp"), quality=84, method=6)
