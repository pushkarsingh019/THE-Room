# What is outside the windows (src/client/lifelike/outside/): a real lake and its hills, photographed from one hilltop at
# twelve hours of one day, under a clear sky worked out for every hour, with clouds, the moon and the stars.
#
#   bash art/blender.sh --quick art/outside.py -- <downloads> <work folder>     reads the photographs (only Blender can)
#   python3 art/outside.py <work folder> <output folder> [air|land|clouds|moon|stars ...]     writes the pictures (needs numpy and Pillow)
#
# The browser puts it together (sky-picture.ts): it fades from one hour's land into the next, and lights each by its sky.
#
# <downloads> holds, from Poly Haven (CC0), qwantani_<hour>.hdr at 16k for the hours in PHOTOS, and the sky in CLOUDS
# at 8k; and from NASA's Scientific Visualization Studio, moon.tif (lroc_color_poles_2k, the CGI Moon Kit) and stars.exr
# (starmap_2020_4k, Deep Star Maps 2020).
import base64
import json
import os
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

# ---- the picture ---------------------------------------------------------------------------------------------------

W, H = 2048, 1536
WIDE = 46.0  # degrees across
TALL = WIDE * H / W
HORIZON = 0.74  # from the top, as in sky-picture.ts
PX = W / WIDE  # pixels to a degree
ABOVE = 2.4  # degrees of the hills' pictures that are above the horizon

# The hilltop's photographs. The tripod stood still and was turned between them: how far (in 4096ths of a circle), and up.
PHOTOS = {
    "dawn": (926, 0), "sunrise": (900, 0), "morning": (768, 0), "mid_morning": (506, 0), "noon": (0, 0), "afternoon": (3698, 1),
    "late_afternoon": (3427, 0), "sunset": (3327, 0), "dusk_1": (3324, 0), "dusk_2": (3268, 1), "moonrise": (1105, 1), "moon_noon": (987, 0),
}
# Which way each of the two looks (degrees along the photograph taken at noon), and what is cut out for them. The hilltop
# is in the south, where the sun goes from right to left: the pictures are turned over, so that it goes the way sky.ts says.
LOOK = {"a": (280.0, (243, 319)), "b": (163.4, (126, 202))}
# The photographs each of the two is given: the ones with the light behind the hills, since the sun is always in the picture.
LAND = {
    "a": ["dawn", "sunrise", "mid_morning", "noon", "afternoon", "dusk_1", "moon_noon"],
    "b": ["dusk_1", "afternoon", "noon", "late_afternoon", "sunset", "dusk_2", "moon_noon"],
}
SUN_IN = ("sunrise", "sunset")  # the sun is in these, over the hills
# the lake is still and bright in these: how bright it is against the land, and how far below the horizon it begins
MIRROR = {"a": ("dawn", 0.62, 0.8, 0.2), "b": ("dusk_2", 0.37, 0.46, 3.6)}
RIDGE = {"a": "dawn", "b": "late_afternoon"}  # the hills stand clearest against the sky in these
CLOUDS = "kloofendal_48d_partly_cloudy_puresky"  # the two of them look at different halves of this sky


def read():
    import OpenImageIO as oiio

    a = sys.argv[sys.argv.index("--") + 1 :]
    src, work = a[0], a[1]
    os.makedirs(work, exist_ok=True)

    def rows(path, top, bottom, down=0):
        f = oiio.ImageInput.open(path)
        s = f.spec()
        y0, y1 = (round((0.5 - e / 180) * s.height) + down for e in (top, bottom))
        return np.asarray(f.read_scanlines(0, 0, y0, y1, 0, 0, 3, oiio.FLOAT)).reshape(y1 - y0, s.width, 3)

    for name, (turn, up) in PHOTOS.items():
        path = os.path.join(src, f"qwantani_{name}.hdr")
        p = np.roll(rows(path, 8, -13, up * 4), turn * 4, axis=1)
        for side, (_, (f, t)) in LOOK.items():
            if name in LAND[side]:
                w = p.shape[1]
                np.save(os.path.join(work, f"{side}-{name}.npy"), p[:, round(f / 360 * w) : round(t / 360 * w)][:, ::-1].astype(np.float32))
    np.save(os.path.join(work, "clouds.npy"), rows(os.path.join(src, CLOUDS + ".hdr"), 40, -2).astype(np.float32))
    shutil.copy(os.path.join(src, "moon.tif"), work)
    np.save(os.path.join(work, "stars.npy"), rows(os.path.join(src, "stars.exr"), 90, -90).astype(np.float32))


# ---- the clear sky -------------------------------------------------------------------------------------------------
# What sunlight does in air, dust and ozone over a round earth, one colour of the rainbow at a time (after Bruneton, and
# after Hillaire for light that is scattered more than once).

GROUND, TOP = 6360e3, 6460e3
AIR_TALL, DUST_TALL = 8000.0, 1200.0
WAVE = np.linspace(400, 700, 13)
SUN = np.array([1.60, 1.75, 2.07, 2.03, 1.95, 1.88, 1.88, 1.85, 1.77, 1.68, 1.60, 1.50, 1.42]) / 1.8
AIR = 1.24e-5 * (550 / WAVE) ** 4.08
DUST = 4.0e-6 * (550 / WAVE) ** 1.1
OZONE = np.array([0.011, 0.036, 0.17, 0.40, 1.25, 2.1, 3.3, 4.7, 5.1, 3.9, 2.5, 1.5, 0.9]) * 5.38e-7


def bell(l, m, a, b):
    return np.exp(-0.5 * ((l - m) / np.where(l < m, a, b)) ** 2)


# what the eye makes of each (Wyman, Sloan and Shirley's fit to the CIE's measurements), and a screen's red, green and blue
EYE = np.stack([
    1.056 * bell(WAVE, 599.8, 37.9, 31.0) + 0.362 * bell(WAVE, 442.0, 16.0, 26.7) - 0.065 * bell(WAVE, 501.1, 20.4, 26.2),
    0.821 * bell(WAVE, 568.8, 46.9, 40.5) + 0.286 * bell(WAVE, 530.9, 16.3, 31.1),
    1.217 * bell(WAVE, 437.0, 11.8, 36.0) + 0.681 * bell(WAVE, 459.0, 26.0, 13.8),
])
SCREEN = np.array([[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]]) @ EYE / EYE[1].sum()


def dense(h):
    h = np.maximum(h, 0)
    return np.exp(-h / AIR_TALL), np.exp(-h / DUST_TALL), np.maximum(0, 1 - np.abs(h - 25e3) / 15e3)


def reach(r, mu, R):
    return -r * mu + np.sqrt(np.maximum(r * r * (mu * mu - 1) + R * R, 0))


def between(tab, a, b):
    i, j = np.minimum(a.astype(int), tab.shape[0] - 2), np.minimum(b.astype(int), tab.shape[1] - 2)
    u, v = (a - i)[..., None], (b - j)[..., None]
    return (tab[i, j] * (1 - v) + tab[i, j + 1] * v) * (1 - u) + (tab[i + 1, j] * (1 - v) + tab[i + 1, j + 1] * v) * u


class Air:
    def __init__(s, dust):
        s.dust = dust
        # how much air, dust and ozone the sun shines through to each height, finely where its light grazes the earth
        h = (np.linspace(0, 1, 48) ** 2 * (TOP - GROUND - 1))[:, None]
        r = GROUND + h
        low = -np.sqrt(np.maximum(1 - (GROUND / r) ** 2, 0))
        m = low + (1 - low) * np.linspace(0, 1, 400)[None] ** 2.5
        far, n = reach(r, m, TOP), 160
        s.through = 0
        for i in range(n):
            t0, t1 = (i / n) ** 1.6 * far, ((i + 1) / n) ** 1.6 * far
            t = (t0 + t1) / 2
            s.through = s.through + np.stack(dense(np.sqrt(r * r + t * t + 2 * r * t * m) - GROUND), -1) * (t1 - t0)[..., None]
        s.twice()

    def lost(s, d):
        return d[0][..., None] * AIR + (s.dust * d[1])[..., None] * DUST * 1.08 + d[2][..., None] * OZONE

    def left(s, h, m):
        """how much of the sun is left at a height, when it stands at this angle"""
        h = np.clip(h, 0, TOP - GROUND - 1)
        r = GROUND + h
        low = -np.sqrt(np.maximum(1 - (GROUND / r) ** 2, 0))
        c = between(s.through, np.sqrt(h / (TOP - GROUND - 1)) * 47, np.clip((m - low) / (1 - low), 0, 1) ** 0.4 * 399)
        # it is half a degree across: it goes behind the earth, not out
        return np.exp(-(c[..., 0:1] * AIR + c[..., 1:2] * s.dust * DUST * 1.08 + c[..., 2:3] * OZONE)) * np.clip((m - low) / 0.0093 + 0.5, 0, 1)[..., None]

    def twice(s):
        nh, s.angles = 20, np.linspace(-0.5, 1, 60)
        s.more = np.zeros((nh, 60, len(WAVE)))
        k = np.arange(64) + 0.5
        ph, th = np.arccos(1 - k / 32), np.pi * (1 + 5**0.5) * k
        d = np.stack([np.cos(th) * np.sin(ph), np.sin(th) * np.sin(ph), np.cos(ph)], -1)
        sun = np.stack([np.sqrt(1 - s.angles**2), 0 * s.angles, s.angles], -1)
        for i, h in enumerate(np.linspace(0, 1, nh) ** 2 * (TOP - GROUND - 1)):
            r, mu = GROUND + h + 1, d[:, 2]
            hit = r * r * (mu * mu - 1) + GROUND**2
            down = (mu < 0) & (hit >= 0)
            far = np.where(down, -r * mu - np.sqrt(np.maximum(hit, 0)), reach(r, mu, TOP))
            n, tr, once, part = 28, np.ones((64, len(WAVE))), np.zeros((60, 64, len(WAVE))), np.zeros((64, len(WAVE)))
            for q in range(n):
                t0, t1 = (q / n) ** 1.8 * far, ((q + 1) / n) ** 1.8 * far
                p = d * ((t0 + t1) / 2)[:, None] + np.array([0, 0, r])
                rr = np.linalg.norm(p, axis=1)
                de = dense(rr - GROUND)
                e, sc = s.lost(de), de[0][:, None] * AIR + (de[1] * s.dust)[:, None] * DUST
                st = np.exp(-e * (t1 - t0)[:, None])
                c = (sun @ p.T) / rr
                S = sc * s.left(np.broadcast_to(rr - GROUND, c.shape), c) / (4 * np.pi)
                once += tr * (S - S * st) / e
                part += tr * (sc - sc * st) / e
                tr = tr * st
            land = 0.2 / np.pi * np.maximum(s.angles, 0)[:, None, None] * s.left(np.zeros((60, 64)), np.broadcast_to(s.angles[:, None], (60, 64)))
            once += down[None, :, None] * tr[None] * land
            s.more[i] = once.mean(1) / (1 - np.minimum(part.mean(0), 0.98))

    def sky(s, az, el, height, way, seen, n=64):
        """The light from each direction (degrees). The sun lights the air from `height`, and is seen at `seen`."""
        az, el, r = np.radians(az), np.radians(np.maximum(el, 0.05)), GROUND + 300.0
        to = lambda a, e: np.stack([np.sin(a) * np.cos(e), np.cos(a) * np.cos(e), np.sin(e)], -1)
        d, sun = to(az, el), to(np.radians(way), np.radians(height))
        far, c = reach(r, d[..., 2], TOP), d @ to(np.radians(way), np.radians(seen))
        thrown = lambda g: (1 - g * g) / (4 * np.pi * (1 + g * g - 2 * g * c) ** 1.5)
        by_air, by_dust = 3 / (16 * np.pi) * (1 + c * c), 0.62 * thrown(0.7) + 0.1 * thrown(0.95) + 0.28 * thrown(0.1)
        out = np.zeros(d.shape[:-1] + (len(WAVE),))
        tr = np.ones_like(out)
        for q in range(n):
            t0, t1 = (q / n) ** 2.2 * far, ((q + 1) / n) ** 2.2 * far
            p = d * ((t0 + t1) / 2)[..., None] + np.array([0, 0, r])
            rr = np.linalg.norm(p, axis=-1)
            h, m = rr - GROUND, (p @ sun) / rr
            de = dense(h)
            e, a, b = s.lost(de), de[0][..., None] * AIR, (de[1] * s.dust)[..., None] * DUST
            more = between(s.more, np.sqrt(np.clip(h / (TOP - GROUND - 1), 0, 1)) * 19, np.clip((m + 0.5) / 1.5, 0, 1) * 59)
            S = (a * by_air[..., None] + b * by_dust[..., None]) * s.left(h, m) + (a + b) * more
            st = np.exp(-e * (t1 - t0)[..., None])
            out += tr * (S - S * st) / e
            tr = tr * st
        return np.maximum((out * SUN) @ SCREEN.T, 0)


SUNRISE, SUNSET = 5.9, 19.2  # as in sky.ts


def sun(hour):
    """The height the sun lights the air from, the height it is seen at, and which way it is from the middle (degrees)."""
    way = (hour - SUNRISE) / (SUNSET - SUNRISE)
    if 0 <= way <= 1:
        up = np.sin(np.pi * way)
        seen = up * HORIZON * 0.74 * TALL - 0.24
        # in the picture it never climbs far; its light is that of a sun that does
        return seen + 29 * up * up, seen, (way * 2 - 1) * 0.34 * WIDE
    past = SUNRISE - hour if way < 0 else hour - SUNSET
    return -11 * past - 0.24, -11 * past - 0.24, (-1 if way < 0 else 1) * (0.34 * WIDE + 8 * past)


SKY_W, SKY_H = 48, 36
HOURS = [0, 4.0, 4.4, 4.7, 5.0, 5.25, 5.5, 5.75, 6.0, 6.3, 6.7, 7.2, 8, 9, 10, 11.2, 12.55, 13.9, 15.1, 16.1, 17.1, 17.9, 18.4, 18.8, 19.1, 19.35, 19.6, 19.85, 20.1, 20.4, 20.7, 21.1]
# how bright the middle of the sky is on the screen, by how high the sun is: the eye gets used to most of the rest
SEEN = [(-24, 0.0), (-18, 0.0006), (-14, 0.0025), (-11, 0.008), (-8, 0.026), (-5, 0.075), (-2, 0.16), (0, 0.22), (4, 0.30), (12, 0.35), (50, 0.37)]


def srgb(x):
    return np.where(x < 0.0031308, x * 12.92, 1.055 * np.maximum(x, 0) ** (1 / 2.4) - 0.055)


def linear(v):
    return np.where(v < 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def tinted(x, k):
    g = x @ np.array([0.2126, 0.7152, 0.0722])
    return np.maximum(g[..., None] + (x - g[..., None]) * k, 0)


def air(work, out):
    from PIL import Image

    a = Air(1.2)
    # the top row of each is the top of the picture, and the bottom row is the horizon
    az, el = np.meshgrid(np.linspace(-WIDE / 2, WIDE / 2, SKY_W), np.linspace(HORIZON * TALL, 0, SKY_H))
    tiles, keys = [], []
    for h in HOURS:
        height, seen, way = sun(h)
        L = a.sky(az, el, height, way, seen)
        mid = np.exp(np.log(np.maximum(L[: SKY_H * 3 // 4].mean(-1), 1e-30)).mean())
        x = L * np.interp(height, *zip(*SEEN)) / mid
        x = tinted(x, 1.18)
        # as a photograph has it: a warmer gold round a low sun, and a clean blue by day
        high = float(np.interp(height, [3, 16], [0, 1]))
        blue = np.clip((x[..., 2:] / np.maximum(x[..., :1], 1e-9) - 1) / 1.3, 0, 1)
        x = x * (np.array([1.03, 0.87, 0.98]) * (1 - high) + (1 + (np.array([0.78, 1.03, 1.0]) - 1) * blue) * high)
        most = max(1e-4, min(3.2, float(np.quantile(x, 0.998))))
        x = x / np.maximum(x.max(-1, keepdims=True) / most, 1)  # what is too bright keeps its colour
        tiles.append(np.round(srgb(np.clip(x / most, 0, 1)) * 255).astype(np.uint8))
        keys.append({"h": h, "most": round(most, 5)})
    Image.fromarray(np.concatenate(tiles)).save(os.path.join(out, "sky.webp"), lossless=True, quality=100, method=6)
    return {"sky": {"w": SKY_W, "h": SKY_H, "keys": keys}}



# ---- the land ------------------------------------------------------------------------------------------------------

LAND_TOP = 1029  # the first row of the picture that the hills' pictures cover
LAND_H = H - LAND_TOP


def scaled(p, box, size):
    from PIL import Image

    return np.stack([np.asarray(Image.fromarray(p[..., i]).resize(size, Image.LANCZOS, box=box)) for i in range(3)], -1)


def soft(x, s, axis):
    """blurred along one axis, the edge going on as it is"""
    n = int(s * 3) + 1
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / s) ** 2)
    pad = [(0, 0)] * x.ndim
    pad[axis] = (n, n)
    return np.apply_along_axis(lambda v: np.convolve(v, k / k.sum(), "valid"), axis, np.pad(x, pad, "edge"))


def lum(p):
    return p @ np.array([0.2126, 0.7152, 0.0722], p.dtype)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def offset(a, b, most=20):
    """how far b lies from a, in parts of a pixel"""
    def edges(p):
        g = np.log(np.maximum(lum(p), 1e-9))
        g = g - soft(soft(g, 4, 0), 4, 1)
        w = np.hanning(g.shape[0])[:, None] * np.hanning(g.shape[1])
        return np.fft.fft2(np.clip(g, -0.3, 0.3) * w)

    F = edges(a) * np.conj(edges(b))
    c = np.fft.fftshift(np.fft.ifft2(F / (np.abs(F) ** 0.6 + 1e-9)).real)
    cy, cx = c.shape[0] // 2, c.shape[1] // 2
    c = c[cy - most : cy + most + 1, cx - most : cx + most + 1]
    y, x = np.unravel_index(c.argmax(), c.shape)
    part = lambda l, m, r: 0.0 if l + r - 2 * m == 0 else 0.5 * (l - r) / (l + r - 2 * m)
    dy = part(c[y - 1, x], c[y, x], c[y + 1, x]) if 0 < y < 2 * most else 0
    dx = part(c[y, x - 1], c[y, x], c[y, x + 1]) if 0 < x < 2 * most else 0
    return x + dx - most, y + dy - most, c.max() / c.std()


def land(work, out):
    from PIL import Image

    info = {}
    for side, (middle, (f, t)) in LOOK.items():
        raw = {n: np.load(os.path.join(work, f"{side}-{n}.npy")) for n in LAND[side]}
        d = raw["noon"].shape[1] / (t - f)  # pixels to a degree in the photographs
        tall = (H * HORIZON - LAND_TOP) / PX  # degrees of sky at the top
        more = 3.6 - tall  # and a little more of it, to know its colour by

        def cut(p, dx=0.0, dy=0.0):
            x0, y0 = (t - middle - WIDE / 2) * d - dx * d / PX, (8 - tall - more) * d - dy * d / PX
            rows = LAND_H + round(more * PX)
            return scaled(p, (x0, y0, x0 + WIDE * d, y0 + rows / PX * d), (W, rows))

        extra = round(more * PX)
        first = cut(raw["noon"])
        low = slice(extra + 90, None)
        got = {}
        for n, p in raw.items():
            q = cut(p)
            if n != "noon":
                dx, dy, sure = offset(first[low], q[low])
                q = cut(p, dx, dy)
                again = offset(first[low], q[low])
                print(side, n, "moved %.2f %.2f, sure %.0f, left %.2f %.2f" % (dx, dy, sure, *again[:2]))
            got[n] = np.maximum(q, 1e-9)

        # where the sky ends: the first sudden drop in brightness, from above
        hz = extra + H * HORIZON - LAND_TOP
        g = np.log(lum(got[RIDGE[side]]))
        g = soft(g, 1.0, 1)
        sums = np.concatenate([np.zeros((1, W)), np.cumsum(g, 0)])
        rows = np.arange(extra + 14, round(hz) + 8)
        drop = np.stack([(sums[r] - sums[r - 6]) - (sums[r + 6] - sums[r]) for r in rows]) / 6
        first_off = rows[0] + (drop > 0.5 * drop.max(0)).argmax(0)
        first_off = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(first_off, 6, "edge"), 13), -1).astype(int) + 3
        # and exactly: where it is half way from the sky's brightness to the hill's
        ridge = np.zeros(W)
        for x, r in enumerate(first_off):
            v = g[r - 14 : r + 15, x]
            half = (v[:7].mean() + v[-7:].mean()) / 2
            under = np.nonzero(v[7:-6] < half)[0]
            k = 7 + (under[0] if len(under) else 7)
            ridge[x] = r - 14 + k - np.clip((half - v[k]) / max(v[k - 1] - v[k], 1e-6), 0, 1)
        k = np.lib.stride_tricks.sliding_window_view(np.pad(ridge, 2, "edge"), 5)
        ridge = np.median(k, -1)
        y = np.arange(extra + LAND_H)[:, None]
        cover = np.clip((y - soft(ridge, 0.6, 0)[None]) / 1.6 + 0.5, 0, 1)

        keys = {}
        for n, p in got.items():
            # everything against the sky just over the hills there: the browser lights it with the sky it has
            w = ((y > ridge - 40) & (y < ridge - 6)).astype(float)[..., None]
            over = (np.log(p) * w).sum(0) / w.sum(0)
            if n in SUN_IN:
                # the sun itself is over these hills: what is around it is not the light they lie in
                over = np.broadcast_to(np.median(over, 0), over.shape)
            over = np.exp(soft(over, 90, 0))
            r = p / over[None]
            if n == MIRROR[side][0]:
                still = lum(r)
            # the sky, and the edge that its glare runs over, go: the hill goes on up behind the edge instead
            deep = np.lib.stride_tricks.sliding_window_view(np.pad(ridge, 3, "edge"), 7).max(-1)
            from_ = np.maximum(np.round(deep).astype(int) + 4, y)
            r = np.take_along_axis(r, from_[..., None], 0)[extra:]
            under = r[cover[extra:] > 0.5]
            most = float(min(2.2, np.quantile(under, 0.9985)))
            im = Image.fromarray(np.round(srgb(np.clip(r / most, 0, 1)) * 255).astype(np.uint8))
            path = os.path.join(out, f"{side}-{n}.webp")
            im.save(path, quality=88, method=6)
            keys[n] = round(most, 4)
            print(side, n, "most %.2f" % most, "middle", np.median(under, 0).round(2), os.path.getsize(path) // 1000, "kB")

        # the lake: at first light, and at last, it is nearly as bright as the sky, and the land is not
        _, dull, shiny, down = MIRROR[side]
        wet = step(dull, shiny, soft(soft(still, 0.7, 0), 0.7, 1)) * step(hz + down * PX, hz + down * PX + 6, y)
        m = np.stack([cover, wet, np.zeros_like(wet)], -1)[extra:]
        im = Image.fromarray(np.round(m * 255).astype(np.uint8))
        im.save(os.path.join(out, f"{side}-shape.webp"), lossless=True, quality=100, method=6)  # (any loss shows as a line along the shore)
        info[side] = {"keys": keys}
    return {"land": {"top": LAND_TOP, "h": LAND_H, **info}}



# ---- the clouds ----------------------------------------------------------------------------------------------------

CLOUD_W, CLOUD_H, CLOUD_LOW, CLOUD_HIGH = 4096, 576, 1.5, 26.5
CLOUD_WIDE = 180.0  # degrees of sky, going round
CLOUD_FROM = {"a": 0.575, "b": 0.075}  # the middle of the half that is taken, as a part of the whole circle


def quantile_near(x, q, step_x, wide, keep=None):
    """a quantile of each row over what is around, on a coarse grid, and smooth between"""
    h, w = x.shape
    rows, cols = np.arange(0, h, 24), np.arange(0, w, step_x)
    g = np.zeros((len(rows), len(cols)))
    for i, r in enumerate(rows):
        for j, c in enumerate(cols):
            part = np.take(x[max(0, r - 30) : r + 30 : 3], np.arange(c - wide, c + wide, 8) % w, axis=1)
            if keep is not None:
                k = np.take(keep[max(0, r - 30) : r + 30 : 3], np.arange(c - wide, c + wide, 8) % w, axis=1)
                part = part[k] if k.sum() > 20 else part
            g[i, j] = np.quantile(part, q)
    g = np.concatenate([g, g[:, :1]], 1)
    g = np.stack([np.interp(np.arange(w), np.append(cols, w), v) for v in g])
    g = np.stack([np.interp(np.arange(h), rows, v) for v in g.T], 1)
    return soft(soft(g, 20, 0), 60, 1)


def clouds(work, out):
    from PIL import Image

    p = np.load(os.path.join(work, "clouds.npy"))
    d = p.shape[1] / 360
    p = np.maximum(p[round((40 - CLOUD_HIGH) * d) : round((40 - CLOUD_LOW) * d)], 1e-6)
    blue = np.log(p[..., 2] / p[..., 0])
    clear = quantile_near(blue, 0.93, 128, 340)
    white = np.quantile(blue, 0.01)
    there = np.clip(1.12 * (clear - blue) / np.maximum(clear - white, 0.25) - 0.08, 0, 1)
    there = step(0.04, 0.82, there)
    # the dark undersides are nearly as blue as the sky, but not quite
    there = step(0.05, 0.5, soft(soft(there, 1.2, 0), 1.2, 1))
    g = lum(p)
    shade = np.clip(g / quantile_near(g, 0.93, 128, 420, there > 0.8) / 1.12, 0, 1)
    # half the circle each, and a little more of it to fade the end into the beginning
    n, lap = round(CLOUD_WIDE * d), round(16 * d)
    k = step(0, 1, np.linspace(0, 1, lap))[None]
    for side, middle in CLOUD_FROM.items():
        at = np.arange(n + lap) + round((middle - 0.25) * p.shape[1])
        both = np.concatenate([np.take(v, at % p.shape[1], axis=1) for v in (there, shade)])
        both = np.concatenate([both[:, n:] * (1 - k) + both[:, :lap] * k, both[:, lap:n]], 1).astype(np.float32)
        im = np.asarray(Image.fromarray(both).resize((CLOUD_W, CLOUD_H * 2), Image.LANCZOS))
        path = os.path.join(out, f"{side}-clouds.webp")
        Image.fromarray(np.round(np.clip(im, 0, 1) * 255).astype(np.uint8)).convert("RGB").save(path, quality=80, method=6)
        print(side, "clouds", "covering %.2f" % both[: len(both) // 2].mean(), os.path.getsize(path) // 1000, "kB")
    return {"clouds": {"wide": CLOUD_WIDE, "low": CLOUD_LOW, "high": CLOUD_HIGH}}


# ---- the moon and the stars ----------------------------------------------------------------------------------------


def moon(work, out):
    from PIL import Image

    p = np.asarray(Image.open(os.path.join(work, "moon.tif")).convert("L")).astype(np.float32) / 255
    h, w = p.shape
    n = 192
    x, y = np.meshgrid((np.arange(n) + 0.5) / n * 2 - 1, 1 - (np.arange(n) + 0.5) / n * 2)
    r = np.sqrt(x * x + y * y)
    k = np.minimum(1, 0.999 / np.maximum(r, 1e-6))
    x, y = x * k, y * k
    lat, lon = np.arcsin(y), np.arctan2(x, np.sqrt(np.maximum(1 - x * x - y * y, 0)))
    u, v = (lon / (2 * np.pi) + 0.5) * w - 0.5, (0.5 - lat / np.pi) * h - 0.5
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    a, b = u - i, v - j
    at = lambda q, s: p[np.clip(q, 0, h - 1), s % w]
    m = (at(j, i) * (1 - a) + at(j, i + 1) * a) * (1 - b) + (at(j + 1, i) * (1 - a) + at(j + 1, i + 1) * a) * b
    m = np.clip((m - 0.12) / (np.quantile(m, 0.995) - 0.12), 0, 1)
    Image.fromarray(np.round(m * 255).astype(np.uint8)).convert("RGB").save(os.path.join(out, "moon.webp"), quality=84, method=6)
    return {}


def stars(work, out):
    p = np.load(os.path.join(work, "stars.npy"))
    h, w, _ = p.shape
    g = lum(p)
    top, bottom = round((90 - 14) / 180 * h), round((90 + 27) / 180 * h)
    g, p = g[top - 8 : bottom + 8], p[top - 8 : bottom + 8]
    near = lambda v, f, n: f(np.lib.stride_tricks.sliding_window_view(np.pad(v, ((n, n), (n, n)), "wrap"), (2 * n + 1, 2 * n + 1)), (2, 3))
    back = near(g, np.median, 5)
    over = np.maximum(g - back, 0)
    flux = near(over, np.sum, 2)
    peak = (over == near(over, np.max, 4)) & (flux > 0)
    j, i = np.nonzero(peak)
    keep = (j >= 8) & (j < g.shape[0] - 8)
    j, i = j[keep], i[keep]
    # the map draws a bright star as a disc: what is close to a brighter one, and joined to it, is part of it
    order = np.argsort(-flux[j, i])
    j, i = j[order], i[order]
    taken, found = np.zeros(g.shape, bool), []
    for y, x in zip(j, i):
        if taken[y, x] or len(found) == 900:
            continue
        n = 9 if flux[y, x] > flux[j[0], i[0]] * 0.12 else 3
        yy, xx = np.ogrid[-n : n + 1, -n : n + 1]
        yy, xx = np.nonzero(yy * yy + xx * xx <= n * n)
        yy, xx = np.clip(yy + y - n, 0, g.shape[0] - 1), (xx + x - n) % w
        v = np.where(taken[yy, xx], 0, over[yy, xx])
        taken[yy, xx] = True
        found.append((v.sum(), y, x))
    f, j, i = (np.array(v) for v in zip(*sorted(found, reverse=True)))
    # the map is no measure of how bright they are, only of which is brighter: as many as there are of each magnitude do the rest
    part = (np.sin(np.radians(14)) + np.sin(np.radians(27))) / 2
    mag = np.interp(np.log10((np.arange(len(f)) + 0.5) / part), np.log10([1, 4, 15, 48, 171, 513, 1602, 4800]), [-1.4, 0, 1, 2, 3, 4, 5, 6])
    ra, dec = ((w / 2 - i - 0.5) / w * 24) % 24, 90 - (j + top - 8 + 0.5) / h * 180
    c = np.stack([near(np.maximum(p[..., q] - np.median(p[..., q]), 0), np.sum, 1)[j, i] for q in (0, 2)], -1)
    warm = np.clip(np.log2(c[:, 0] / np.maximum(c[:, 1], 1e-9)) / 2 + 0.5, 0, 1)
    for k in range(8):
        print("star %d: %.2f h, %.1f degrees, magnitude %.1f, warm %.2f" % (k + 1, ra[k], dec[k], mag[k], warm[k]))
    print("faintest", mag[-1].round(2))
    row = np.stack([ra / 24 * 65535, (dec + 90) / 180 * 65535, np.clip((mag + 2) / 9, 0, 1) * 65535, warm * 65535], -1)
    return {"stars": base64.b64encode(np.round(row).astype("<u2").tobytes()).decode()}


if __name__ == "__main__":
    if "--" in sys.argv:
        read()
    else:
        work, out = sys.argv[1], sys.argv[2]
        os.makedirs(out, exist_ok=True)
        parts = {"air": air, "land": land, "clouds": clouds, "moon": moon, "stars": stars}
        path = os.path.join(out, "outside.json")
        made = json.load(open(path)) if os.path.exists(path) else {}
        made.update({"w": W, "h": H, "wide": WIDE, "horizon": HORIZON})
        with ProcessPoolExecutor() as at_once:
            for got in [at_once.submit(parts[n], work, out) for n in sys.argv[3:] or parts]:
                made.update(got.result())
        json.dump(made, open(path, "w"), indent=1)
