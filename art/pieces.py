# Makes the furniture for the browser: every kind in art/things.py that has changed since it was last made.
#
#   python3 art/pieces.py                     everything that has changed
#   python3 art/pieces.py plant mug           only these
#   python3 art/pieces.py preview …           roughly, in a fraction of the time (for trying things out)
#   python3 art/pieces.py pack …              only pack again what was baked before
#   python3 art/pieces.py force …             also what has not changed
#
# (Needs numpy and Pillow, and Blender for baking.) One file for each kind goes to src/client/lifelike/room/pieces/, with
# a picture of it for the tray. How a file is laid out is told in `pack` below; src/client/lifelike/gl/file.ts and pieces/shape.ts read it.
import io
import json
import os
import re
import struct
import sys
import zlib

import numpy as np

from watched import blender

HERE = os.path.dirname(os.path.abspath(__file__))
KEPT = os.path.expanduser(os.environ.get("ROOM_ART", "~/.cache/room-art"))
OUT = os.path.join(HERE, "../src/client/lifelike/room/pieces")
LOBES = 12
MOST = 500 * 1024  # bytes for one piece
FINE = {"blanket"}  # woven so finely that a thread is hardly two dots wide: read finer still when baked
DENSE = {"mug": 4000, "mug-b": 4000}  # painted with a brush finer than the usual 2300 dots to a metre can show
OWN = 13  # of the numbers at a corner, which is what a lamp gives itself: hundreds of times as much under its shade as on its foot


def kinds():
    """Every kind the room knows (src/shared/pieces.ts): what it stands on first, and whether it is made to wear a person's colour."""
    known = {}
    for m in re.finditer(r'kind\(\{\s*id:\s*"([\w-]+)".*?on:\s*\[\s*"(\w+)"[^\n]*', open(os.path.join(HERE, "../src/shared/pieces.ts")).read(), re.S):
        known[m[1]] = [f"on={m[2]}", *(["who"] if "who: true" in m[0] else [])]
        if "pair: true" in m[0]:  # (made differently for each of the two: this is the second one's)
            known[m[1] + "-b"] = known[m[1]]
    return known


# ---------------------------------------------------------------- the mesh
def octahedral(n):
    """A direction in two numbers from 0 to 1."""
    n = n / np.maximum(np.abs(n).sum(1, keepdims=True), 1e-9)
    p = n[:, :2].copy()
    under = n[:, 2] < 0
    p[under] = (1 - np.abs(n[under][:, 1::-1])) * np.where(n[under][:, :2] >= 0, 1, -1)
    return p * 0.5 + 0.5


def in_order(tris, count):
    """Triangles one after the other along the surface, so that what is near in the file is near on the thing: it packs
    better, and a graphics chip likes it too."""
    edges = {}
    for i, t in enumerate(tris):
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            edges.setdefault((min(a, b), max(a, b)), []).append(i)
    left = np.ones(len(tris), bool)
    out, stack, start = [], [], 0
    while len(out) < len(tris):
        i = None
        while stack:
            j = stack.pop()
            if left[j]:
                i = j
                break
        if i is None:
            while not left[start]:
                start += 1
            i = start
        left[i] = False
        out.append(i)
        t = tris[i]
        for a, b in ((t[0], t[1]), (t[2], t[0]), (t[1], t[2])):
            for j in edges[(min(a, b), max(a, b))]:
                if left[j]:
                    stack.append(j)
    return tris[out]


def zigzag(d, bits):
    d = ((d + (1 << (bits - 1))) & ((1 << bits) - 1)) - (1 << (bits - 1))
    return ((d << 1) ^ (d >> 31)).astype(np.uint32)


class Bytes:
    """Rows of numbers, each kept as its difference from the one before, low and high bytes apart: that packs small."""

    def __init__(self):
        self.parts = []

    def add(self, a, bits):
        a = np.asarray(a).astype(np.int64)
        d = zigzag(np.diff(a, prepend=0), bits)
        self.parts.append((d & 255).astype(np.uint8).tobytes())
        if bits > 8:
            self.parts.append((d >> 8).astype(np.uint8).tobytes())

    def which(self, a):
        """Which of a row each is: one that has not come up before is 0, the last new one 1, and so on."""
        gap = np.maximum.accumulate(np.concatenate([[-1], a[:-1]])) + 1 - a
        self.parts.append((gap & 255).astype(np.uint8).tobytes())
        self.parts.append((gap >> 8).astype(np.uint8).tobytes())

    def packed(self):
        c = zlib.compressobj(9, zlib.DEFLATED, -15, 9)
        return c.compress(b"".join(self.parts)) + c.flush()


POS, NOR, UV, MIX = 14, 10, 13, 12  # bits


def few(rows, off=1.8, step=3.0):
    """
    The light at a corner is fourteen numbers, and most of what they say they say together: a corner that sees little sees
    little of every side. So a few mixtures of them say nearly all of it, in half the room, and leave out the grain that
    Blender put in. Gives what each mixture is made of, and the middle everything is counted from: as many mixtures as it
    takes to be `off` by no more than that, of 255.
    """
    a = np.concatenate(rows).astype(float)
    mid = a.mean(0)
    _, big, ways = np.linalg.svd((a - mid) if len(a) < 60000 else (a - mid)[:: len(a) // 60000 + 1], full_matrices=False)
    k = next(k for k in range(1, len(mid) + 1) if np.sqrt((((a - mid) - (a - mid) @ ways[:k].T @ ways[:k]) ** 2).mean()) < off or k == len(mid))
    return mid, ways[:k], step


def fits(no, at, made):
    """
    A cover goes over all of a label or a sleeve, the way its own unwrapping says. Both lie flat, so where a place on it
    is on the cover is a matter of moving, turning and stretching: eight numbers, for its metres from the part's pivot.
    """
    face = no @ no[np.argmax(no @ no.mean(0))] > 0.95
    k = np.concatenate([at[face], np.ones((face.sum(), 1))], 1)
    x, *_ = np.linalg.lstsq(k, made[face], rcond=None)
    off = np.abs(k @ x - made[face]).max()
    if off > 0.02:
        print(f"  a cover would sit {off:.3f} off", flush=True)
    return [round(float(v), 5) for v in x.T.ravel()]


def settled(z, i, word, thin=False):
    """
    The light on one side of a part, a row for each corner of each triangle, from what the bake found.
    A bulb inside a shade is hard to find for something that looks for light at random: what it found on the foot of a lamp
    goes up and down by a quarter from one corner to the next, so each takes the middle of what is around it, as far as
    that is like it: the edge of a shadow stays.
    And a corner that another part lies on (cloth under the hem of a shade) is hardly seen itself, but what is beside it
    is, and its own darkness would reach out over that. One that is not seen at all goes by those beside it that are, if
    they are lighter, and passes that on to what is hidden behind it; the others take as much of what is around them as they
    are covered. (`thin`: of paper and cloth, what gets next to nothing beside something bright is tucked under an edge as
    well, like the mount of a picture under its frame.)
    """
    l, much = z[f"{i}.{word}"].astype(np.float64), z[f"{i}.{word}-covered"]
    to, by = z[f"{i}.beside"].T
    sums = lambda v: np.bincount(to, np.broadcast_to(v, len(to)), len(l))
    middle = lambda v, w: np.stack([sums(w * v[by, c]) for c in range(l.shape[1])], -1) / np.maximum(sums(w), 1e-30)[:, None]
    sky = lambda v: v[:, :LOBES].sum(1)
    for _ in range(4 if l.shape[1] > OWN else 0):
        o = l[:, OWN]
        like = 1 / (1 + (np.log((o[by] + 0.02) / (o[to] + 0.02)) / 0.5) ** 2)
        l[:, OWN] = (o + sums(like * o[by])) / (1 + sums(like))
    known = much < 1
    if thin:
        most = np.zeros(len(l))
        np.maximum.at(most, to, sky(l)[by])
        known &= sky(l) >= 0.15 * most
    for _ in range(12):
        # (the lighter of them count for most: the others look down from under an edge)
        w = known[by] * (sky(l)[by] ** 4 + 1e-12)
        new = ~known & (sums(w) > 0)
        theirs = middle(l, w)
        take = new & (sky(theirs) > 1.3 * sky(l))
        l[take] = theirs[take]
        known |= new
    much = np.where(much < 1, much, 0)[:, None]
    now = l
    for _ in range(12):  # (from one to the next, where something is wider than a triangle)
        now = l + much * (np.maximum(middle(now, 1.0), l) - l)
    return now[z[f"{i}.asked"]]


def facing(z, i):
    """
    Which way every corner of every triangle faces. One that is not seen (cloth under a hem) faces as its own triangle does:
    where a model is rounded over an edge there, that would be seen as a shade on the cloth above it. (In a triangle of
    which nothing is seen it makes no difference.)
    """
    no = z[f"{i}.no"]
    if f"{i}.light" not in z.files:
        return no
    t = z[f"{i}.co"][z[f"{i}.vi"]].reshape(-1, 3, 3)
    flat = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    flat = np.repeat(flat / np.maximum(np.linalg.norm(flat, axis=1, keepdims=True), 1e-12), 3, 0)
    along = (flat * no).sum(1)
    hidden = z[f"{i}.light-covered"][z[f"{i}.asked"]] >= 1
    hidden &= np.repeat(~hidden.reshape(-1, 3).all(1), 3) & (np.abs(along) < 0.8) & (np.abs(along) > 0.1)
    return np.where(hidden[:, None], flat * np.sign(along)[:, None], no)


def mesh(z, meta):
    """All the parts in one mesh, each corner once, and nothing that no light ever reaches."""
    lo, hi = np.array(meta["low"]), np.array(meta["high"])
    span = float((hi - lo).max())
    size = [int(v) for v in z["tex"]]
    found = {(i, w): settled(z, i, w, meta["parts"][i]["sheet"]) for i in range(len(meta["parts"])) for w in ("light", "other") if f"{i}.{w}" in z.files}
    many = next(iter(found.values())).shape[1]
    tops = np.maximum(np.percentile(np.concatenate(list(found.values())), 99.8, axis=0), 1e-3)
    # the twelve share one measure, or colours would creep in where they are weighed against each other
    tops[:LOBES] = tops[:LOBES].max()
    V, T, draws = [], [], []
    names = []
    order = sorted(range(len(meta["parts"])), key=lambda i: (meta["parts"][i]["name"] != "body", meta["parts"][i]["name"], meta["parts"][i]["sheet"]))
    base = 0
    for i in order:
        p = meta["parts"][i]
        vi, uv, mi = (z[f"{i}.{k}"] for k in ("vi", "uv", "mi"))
        no = facing(z, i)
        co = z[f"{i}.co"] - np.array(p["pivot"])
        light = found.get((i, "light"), np.zeros((len(vi), many)))
        other = found.get((i, "other"))
        if other is not None and other[:, :LOBES].sum(1).max() < 0.02:
            other = None
        roots = np.where(np.arange(many) == OWN, 0.25, 0.5)
        enc = lambda l: np.round(np.clip(l / tops, 0, 1) ** roots * 255).astype(np.int64)
        seen = light.sum(1) > 0.004
        if other is not None:
            seen |= other.sum(1) > 0.004
        keep = seen.reshape(-1, 3).any(1) if p["name"] == "body" else np.ones(len(vi) // 3, bool)
        k3 = np.repeat(keep, 3)
        vi, no, uv, mi, light = vi[k3], no[k3], uv[k3], mi[k3], light[k3]
        if other is not None:
            other = other[k3]
        q = np.concatenate([
            vi[:, None], np.round(octahedral(no) * ((1 << NOR) - 1)).astype(np.int64),
            np.round(np.clip(uv, 0, 1) * ((1 << UV) - 1)).astype(np.int64), mi[:, None], enc(light), *([enc(other)] if other is not None else [])], 1)
        rows, back = np.unique(q, axis=0, return_inverse=True)
        t = in_order(back.reshape(-1, 3), len(rows))
        first = np.full(len(rows), -1, np.int64)
        flat = t.ravel()
        _, at = np.unique(flat, return_index=True)
        seq = flat[np.sort(at)]
        first[seq] = np.arange(len(seq))
        rows = rows[seq]
        t = first[t]
        # Where its picture is cut, a corner comes twice, with the same light and all: each point is kept once, and the
        # corners say which point they are.
        same, of = np.unique(np.delete(rows, (3, 4), 1), axis=0, return_inverse=True)
        of = of.ravel()
        _, at = np.unique(of, return_index=True)
        seq = of[np.sort(at)]
        now = np.empty(len(seq), np.int64)
        now[seq] = np.arange(len(seq))
        of, uv = now[of], rows[:, 3:5]
        rows = same[seq]  # (the corner, its two of a normal, what it is made of, and the light)
        fin = np.array([[f["metal"], f["through"], f["who"], f["glass"], f["coat"], f["sheen"], f["shines"], f.get("spec", 0.5)] for f in p["finish"]])
        low = np.array([lo - np.array(p["pivot"])])
        V.append({
            "co": np.round((co[rows[:, 0]] - low) / span * ((1 << POS) - 1)).astype(np.int64), "no": rows[:, 1:3], "uv": uv, "of": of,
            "fin": np.round(np.clip(fin, 0, 1)[rows[:, 3]] * 255).astype(np.int64),
            "light": rows[:, 4 : 4 + many], "other": rows[:, 4 + many :] if other is not None else None,
        })
        T.append(t)
        draws.append({"part": p["name"], "points": len(rows), "vertices": len(uv), "triangles": len(t), "both": other is not None, "low": [round(float(v), 5) for v in low[0]], "pivot": [round(v, 5) for v in p["pivot"]], **p["says"],
                      **({"cover": fits(z[f"{i}.no"], (z[f"{i}.co"] - np.array(p["pivot"]))[z[f"{i}.vi"]], z[f"{i}.made"])} if f"{i}.made" in z.files else {})})
    mid, ways, step = few([v[l][:, :OWN] for v in V for l in ("light", "other") if v[l] is not None])
    b = Bytes()
    for v, t in zip(V, T):
        for c in range(3):
            b.add(v["co"][:, c], POS)
        for c in range(2):
            b.add(v["no"][:, c], NOR)
        for c in range(8):
            b.add(v["fin"][:, c], 8)
        for l in ("light", "other"):
            if v[l] is not None:
                kept = np.round((v[l][:, :OWN] - mid) @ ways.T / step).astype(np.int64)
                for c in range(len(ways)):
                    b.add(kept[:, c], MIX)
                if many > OWN:
                    b.add(v[l][:, OWN], 8)
        for c in range(2):
            b.add(v["uv"][:, c], UV)
        b.which(v["of"])
        b.which(t.ravel())
    return b.packed(), {"draws": draws, "span": round(span, 5), "bits": [POS, NOR, UV, MIX], "channels": many,
                        "middle": [round(float(v), 2) for v in mid], "mixed": [[round(float(v) * step, 4) for v in w] for w in ways], "tops": [round(float(v), 5) for v in tops], "texture": size}


# ---------------------------------------------------------------- the pictures
def webp(a, quality, **kw):
    from PIL import Image

    f = io.BytesIO()
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f, "WEBP", method=6, quality=quality, **kw)
    return f.getvalue()


def spread(rgb, solid, times=24):
    """Let the colours run on past the edge of what they belong to, so that nothing else shows along it when it is small."""
    rgb, solid = rgb.copy(), solid.copy()
    for _ in range(times):
        if solid.all():
            break
        total = np.zeros_like(rgb)
        count = np.zeros(solid.shape)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            s = np.roll(solid, (dy, dx), (0, 1))
            total += np.roll(rgb, (dy, dx), (0, 1)) * s[..., None]
            count += s
        new = ~solid & (count > 0)
        rgb[new] = total[new] / count[new][:, None]
        solid |= new
    rgb[~solid] = rgb[solid].mean(0) if solid.any() else 0.5
    return rgb


def pictures(work, small=1.0):
    """What it looks like close by: its colour, its relief and what comes through it. `small`: how much smaller than baked."""
    from PIL import Image

    def pack(a, quality, **kw):
        if small == 1:
            return webp(a, quality, **kw)
        to = [round(v * small) for v in (a.shape[1], a.shape[0])]
        each = [np.asarray(Image.fromarray(c.astype(np.float32), "F").resize(to, Image.LANCZOS)) for c in np.moveaxis(np.atleast_3d(a), -1, 0)]
        return webp(np.stack(each, -1) if a.ndim == 3 else each[0], quality, **kw)

    load = lambda n: np.load(os.path.join(work, f"tex-{n}.npy")).astype(np.float32)[::-1]  # (Blender keeps them upside down)
    has = lambda n: os.path.exists(os.path.join(work, f"tex-{n}.npy"))
    base, normal, rough, alpha = load("basecolor"), load("normal"), load("roughness"), load("alpha")
    inside = base[..., 3] > 0.5
    a = np.where(inside, np.clip(alpha[..., 0], 0, 1), 0)
    masked = bool((a[inside] < 0.5).mean() > 0.004)
    whole = inside
    if masked:
        # (the rim of a leaf cut out of a photograph has some of what was behind it in it: its colour starts a little way in)
        whole = inside & (a > 0.9)
        for _ in range(2):
            whole = whole & np.roll(whole, 1, 0) & np.roll(whole, -1, 0) & np.roll(whole, 1, 1) & np.roll(whole, -1, 1)
    colour = spread(np.clip(base[..., :3], 0, 1) ** (1 / 2.2), whole)
    out = {"colour": pack(np.concatenate([colour, a[..., None]], -1) if masked else colour, 82, **({"alpha_quality": 70, "exact": True} if masked else {}))}
    n = spread(normal[..., :3], whole)
    r = spread(rough[..., :1].repeat(3, -1), whole)[..., 0]
    # three greys, one under the other: colours would run into each other when packed. Where only some of a material takes
    # a person's colour (a glaze, but not the clay at its foot), a fourth says how much of it
    rows = [n[..., 0], n[..., 1], r]
    if has("who"):
        rows.append(spread(load("who")[..., :1].repeat(3, -1), whole)[..., 0])
    out["relief"] = pack(np.concatenate(rows, 0), 78)
    # the colour of the light that comes through a leaf or a shade is not its own: half as sharp will do for it
    if has("through"):
        t = spread(np.clip(load("through")[..., :3], 0, 1), whole)
        h, w = t.shape[0] // 2, t.shape[1] // 2
        out["through"] = pack(t[: h * 2, : w * 2].reshape(h, 2, w, 2, 3).mean((1, 3)) ** (1 / 2.2), 78)
    return out, {"masked": masked, "rows": len(rows)}


def around(z, meta):
    """How it darkens what it stands on: twelve greys in a sheet of three across and four down, 1 for not at all."""
    s = z["shades"]
    px = s.shape[0]
    rim = np.concatenate([s[:3].reshape(-1, LOBES), s[-3:].reshape(-1, LOBES), s[:, :3].reshape(-1, LOBES), s[:, -3:].reshape(-1, LOBES)])
    s = s / np.percentile(rim, 80, axis=0)
    # it has to end in nothing at the edge
    t = (np.arange(px) + 0.5) / px * 2 - 1
    r = np.maximum(np.abs(t)[:, None], np.abs(t)[None])
    k = np.clip((1 - r) / 0.18, 0, 1)
    k = (k * k * (3 - 2 * k))[..., None]
    s = 1 + (np.clip(s, 0, 1) - 1) * k
    s = s[::-1]
    sheet = np.concatenate([np.concatenate([s[..., y * 3 + x] for x in range(3)], 1) for y in range(4)], 0)
    return webp(sheet, 84), px


def calm(g, by=2.0):
    """What is left of the noise would be rings on a wall."""
    k = np.exp(-0.5 * (np.arange(-6, 7) / by) ** 2)
    return np.convolve(np.pad(g, 6, mode="edge"), k / k.sum(), "valid")


def pack(kind, work):
    """One file: "room", the length of what follows, a description in JSON, and then the pieces it describes."""
    meta = json.load(open(os.path.join(work, "meta.json")))
    z = np.load(os.path.join(work, "mesh.npz"))
    body, says = mesh(z, meta)
    shade, px = around(z, meta)
    # as sharp as there is room for: nobody waits for more than this for one thing on a table
    for small in (1, 0.87, 0.76, 0.66, 0.57, 0.5):
        pics, how = pictures(work, small)
        if len(body) + len(shade) + sum(map(len, pics.values())) < MOST:
            break
    blobs = {"mesh": body, "shade": shade, **pics}
    head = {"kind": kind, "on": meta["on"], "low": [round(v, 4) for v in meta["low"]], "high": [round(v, 4) for v in meta["high"]], "reach": round(meta["reach"], 4), "back": round(meta["back"], 4),
            "lobes": [[round(v, 5) for v in l] for l in meta["lobes"]], "sharp": meta["sharp"], **how, "shadePx": px, "picture": meta["picture"], **says}
    if meta["bulb"]:
        head["bulb"] = meta["bulb"]
        head["sends"] = [round(float(v), 4) for v in calm(z["sends"])]
        if "under" in z.files:
            head["under"] = [round(float(v), 4) for v in calm(z["under"], 1.0)]
    at = 0
    head["blobs"] = {}
    for k, b in blobs.items():
        head["blobs"][k] = [at, len(b)]
        at += len(b)
    j = json.dumps(head, separators=(",", ":")).encode()
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, kind + ".piece"), "wb") as f:
        f.write(b"room" + struct.pack("<I", len(j)) + j + b"".join(blobs.values()))
    n, t = sum(d["vertices"] for d in says["draws"]), sum(d["triangles"] for d in says["draws"])
    print(f"{kind}: {(8 + len(j) + at) // 1024} KB  ({', '.join(f'{k} {len(b) // 1024}' for k, b in blobs.items())}), {n} corners, {t} triangles", flush=True)
    thumb = os.path.join(work, "thumb.png")
    if os.path.exists(thumb):
        from PIL import Image

        small = lambda n: Image.open(os.path.join(work, n)).convert("RGBA").resize((264, 264), Image.LANCZOS)
        small("thumb.png").save(os.path.join(OUT, kind + ".webp"), quality=84, method=6)
        if os.path.exists(os.path.join(work, "worn.png")):
            w = np.asarray(small("worn.png")).astype(np.float32) / 255
            only = np.zeros((*w.shape[:2], 4), np.float32)
            only[..., 3] = w[..., 0] ** 2.2 * w[..., 3]
            Image.fromarray((only * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, kind + "-worn.webp"), quality=60, method=6)


def head_of(path):
    with open(path, "rb") as f:
        return json.loads(f.read(struct.unpack("<I", f.read(8)[4:])[0]))


def main():
    a = sys.argv[1:]
    how = {w for w in a if w in ("preview", "pack", "force")}
    known = kinds()
    want = [w for w in a if w not in how] or list(known)
    work = os.path.join(KEPT, "furniture", "preview" if "preview" in how else "work")
    os.makedirs(work, exist_ok=True)
    strange = [w for w in want if w not in known]
    if strange:
        sys.exit(f"src/shared/pieces.ts knows nothing of: {', '.join(strange)}")
    bad = []
    try:
        for kind in want:
            if not make(kind, known[kind], how, work):
                bad.append(kind)
    finally:
        # what there is, and what each picture shows of it: the middle of it, and half its width
        there = {f[:-6]: head_of(os.path.join(OUT, f))["picture"] for f in sorted(os.listdir(OUT)) if f.endswith(".piece")}
        # (what has a picture but no shape to pack, as the marigold blanket, was put there by hand, and stays)
        for k, v in json.load(open(os.path.join(OUT, "kinds.json"))).items():
            if os.path.exists(os.path.join(OUT, k + ".webp")):
                there.setdefault(k, v)
        there = dict(sorted(there.items()))
        with open(os.path.join(OUT, "kinds.json"), "w") as f:
            json.dump(there, f, separators=(",", ":"))
    sys.exit(1 if bad else 0)


def make(kind, about, how, work):
    """Bake one if it has changed, and pack it. False when nothing came of it."""
    w = os.path.join(work, kind)
    there = lambda: os.path.exists(os.path.join(w, "meta.json"))
    if "pack" not in how:
        was = json.load(open(os.path.join(w, "meta.json")))["mark"] if "force" not in how and there() else ""
        log = os.path.join(work, kind + ".log")
        said = blender(log, os.path.join(HERE, "bake.py"), os.path.join(KEPT, "assets3d"), work, kind, *about, f"was={was}", *(["fine"] if kind in FINE else []), *([f"dense={DENSE[kind]}"] if kind in DENSE else []), *(["preview"] if "preview" in how else []))
        if "SAME " + kind in said:
            print(kind, "has not changed", flush=True)
        elif "BAKED " + kind not in said:
            print(kind, "could not be made: see", log, flush=True)
            return False
    if not there():
        print(kind, "has not been baked yet", flush=True)
        return False
    pack(kind, w)
    return True


if __name__ == "__main__":
    main()
