# The sofa along the wall, where the two of them sit: deep and soft, in sage linen, with three loose cushions to lean on that
# have been leaned on. Behind the table only the upper part of those shows; the rest is there for when the table is not.
from lights import *  # noqa: F403 (and craft)

from kinds.soft import LOOM, kept, linen, oak, pillow, settled, sewn, turned, uneven  # noqa: E402

SEAT, TOP, DEEP, FRONT = 0.565, 0.80, 0.095, -0.88  # the seat at the back, the frame behind the cushions, and the edge of the seat
INNER, OUTER = 1.17, 1.29  # the arms
# The three to lean on: from, to, and how each has been made and used.
BACKS = [
    (-1.17, -0.39, dict(seed=14, w=0.89, high=0.52, g=4.0, loft=0.152, tip=0.012, dents=((0.12, 0.03, 0.17, 0.13, 0.5), (0.30, 0.20, 0.12, 0.08, 0.3)))),
    (-0.39, 0.39, dict(seed=15, w=0.88, high=0.505, g=3.4, loft=0.165, tip=-0.010, dents=((-0.02, 0.05, 0.25, 0.12, 0.28), (0.10, 0.22, 0.16, 0.07, 0.2)))),
    (0.39, 1.17, dict(seed=16, w=0.89, high=0.50, g=3.6, tip=0.006, dents=((-0.08, 0.0, 0.18, 0.15, 0.5),))),
]


def against(p, before, a, b):
    """Keep a cushion on the seat, off the wall, in front of the frame and between its neighbours at a and b."""
    m = p[:, 2] < SEAT
    p[m, 2] = SEAT
    p[m, :2] = before[m, :2]
    np.minimum(p[:, 1], -0.012, out=p[:, 1])
    r = 0.04  # the frame is a padded board with a round top
    qy, qz = -p[:, 1] - (DEEP - r), p[:, 2] - (TOP - r)
    ey, ez = np.maximum(qy, 0), np.maximum(qz, 0)
    l = np.sqrt(ey**2 + ez**2) + 1e-9
    into = r - np.where((qy > 0) | (qz > 0), l, np.maximum(qy, qz))
    m = into > 0
    p[m] -= (p[m] - before[m]) * 0.35
    p[m, 1] -= np.where(ez > 0, ey / l, 1.0)[m] * into[m] * 0.4
    p[m, 2] += (ez / l)[m] * into[m] * 0.4
    for side, at in ((1, a), (-1, b)):  # where two of them press together the line between them is not straight
        d = (p[:, 0] - at - 0.007 * np.sin(p[:, 2] * 19 + at * 9) - 0.005 * np.sin(p[:, 1] * 27 + at * 5)) * side
        m = d < 0
        p[m, 0] -= side * d[m] * 0.4
        p[m, 1:] -= (p[m, 1:] - before[m, 1:]) * 0.3


def leaning(cloth, i, cell=0.0065):
    """One of the cushions to lean on."""
    a, b, how = BACKS[i]
    how = {"loft": 0.16, "power": 0.35, "trim": 0.06, "corner": 0.035, "slump": 0.45, "crumple": 0.03, "seam": 0.95, "bend": 3e-7, "cell": cell, **how}

    def make():
        k, c, s = dict(how), math.cos(0.24), math.sin(0.24)
        tip = k.pop("tip")

        def pose(p):
            x = p[:, 0] * (b - a) / how["w"] * 0.98
            return np.stack([x + (a + b) / 2, p[:, 1] * c + p[:, 2] * s - 0.20, p[:, 2] * c - p[:, 1] * s + SEAT + 0.002 + x * tip], -1)

        return sewn("sofa-back", *pillow(k.pop("w"), k.pop("high"), k.pop("loft"), pose, lambda p, q: against(p, q, a, b), **k), None)

    return dressed(kept("sofa-back", make, LOOM, SEAT, TOP, DEEP, a, b, sorted(how.items())), cloth)


def sat_on(cloth, i):
    """One of the cushions to sit on: the same thing lying down, on the frame."""
    a, b = BACKS[i][:2]

    def make():
        def pose(p):
            return np.stack([p[:, 0] * 0.9 + (a + b) / 2, p[:, 2] + FRONT - 0.03, 0.46 - p[:, 1]], -1)

        def touch(p, before):
            m = p[:, 2] < 0.40
            p[m, 2] = 0.40
            p[m, :2] = before[m, :2]
            np.clip(p[:, 0], a + 0.002, b - 0.002, out=p[:, 0])
            np.minimum(p[:, 1], -0.03, out=p[:, 1])

        return sewn("sofa-seat", *pillow(0.90, 0.90, 0.175, pose, touch, seed=20 + i, cell=0.01, power=0.25, slump=0.0, trim=0.05, corner=0.035, seam=0.96, crumple=0.03, dents=((0.0, 0.0, 0.2, 0.2, 0.2),)), None)

    return dressed(kept("sofa-seat", make, LOOM, a, b, i, FRONT), cloth)


def arm(cloth, side):
    """A low arm: a padded board in a loose cover, two panels and a cord like the cushions."""
    mid, front, high = side * (INNER + OUTER) / 2, FRONT + 0.035, 0.708

    def make():
        lo, hi, r = np.array([mid - 0.044, front, 0.21]), np.array([mid + 0.044, -0.035, high]), 0.035

        def pose(p):  # its length goes from the wall to the front
            return np.stack([mid + p[:, 1] * 2.6, p[:, 0] * 0.95 + (front - 0.035) / 2, p[:, 2] + 0.158], -1)

        def touch(p, before):
            m = p[:, 2] < 0.16
            p[m, 2] = 0.16
            p[m, :2] = before[m, :2]
            np.minimum(p[:, 1], -0.013, out=p[:, 1])
            np.clip(p[:, 0], mid - 0.064, mid + 0.064, out=p[:, 0])
            q = p - np.clip(p, lo + r, hi - r)
            far = np.sqrt((q * q).sum(1)) + 1e-9
            m = (far < r) & (far > 1e-6)  # out of the board, and held by it a little
            p[m] -= (p[m] - before[m]) * 0.3
            p[m] += (q / far[:, None] * (r - far)[:, None])[m] * 0.6
            m = far <= 1e-6
            p[m, 0] += np.sign(p[m, 0] - mid) * 0.004

        return sewn("sofa-arm", *pillow(0.95, 0.605, 0.12, pose, touch, seed=30 + side, cell=0.008, power=0.2, slump=0.1, trim=0.02, seam=0.965, crumple=0.02, bend=3e-7, g=2.0), None)

    return dressed(kept("sofa-arm", make, LOOM, mid, front, high), cloth)


def dressed(o, cloth):
    o.data.materials.clear()
    o.data.materials.append(cloth)
    return o


def padded(name, x0, x1, y0, y1, z0, z1, r, cloth, puff=0.006, fine=0.012, seed=0):
    """Something hard with wadding round it and cloth pulled over: a box with round edges, its sides a little full."""
    lo, hi = np.array([x0, y0, z0]), np.array([x1, y1, z1])
    v, f = [], []
    for axis in range(3):
        for end in (0, 1):
            i, j = [k for k in range(3) if k != axis]
            n, m = (max(2, int((hi[k] - lo[k]) / fine)) for k in (i, j))
            u, w = np.meshgrid(np.linspace(0, 1, n + 1), np.linspace(0, 1, m + 1))
            p = np.empty((*u.shape, 3))
            p[..., axis], p[..., i], p[..., j] = (lo, hi)[end][axis], lo[i] + (hi - lo)[i] * u, lo[j] + (hi - lo)[j] * w
            core = np.clip(p, lo + r, hi - r)
            out = (p - core) / np.linalg.norm(p - core, axis=-1, keepdims=True)
            full = puff * (1 - (2 * u - 1) ** 4) * (1 - (2 * w - 1) ** 4)
            at = len(v)
            v += (core + out * (r + full[..., None])).reshape(-1, 3).tolist()
            g = at + np.arange((n + 1) * (m + 1)).reshape(m + 1, n + 1)
            q = np.stack([g[:-1, :-1], g[:-1, 1:], g[1:, 1:], g[1:, :-1]], -1).reshape(-1, 4)
            f += (q if (axis != 1) == bool(end) else q[:, ::-1]).tolist()
    o = add(name, v, f, cloth, True)
    k = o.modifiers.new("seams", "WELD")
    k.merge_threshold = 1e-5
    return uneven(settled(o), 0.005, 0.13, seed)


def sofa():
    sage = tuple(c * 1.05 for c in AS_MADE["cloth"])  # what the shade in its folds takes away again, so that on average it is as made
    cloth = linen("sofa linen", sage, CLOTH, 0.36)
    laid = linen("sofa linen, stretched", sage, CLOTH, 0.36, "Object")
    for i in range(3):
        leaning(cloth, i)
        sat_on(cloth, i)
    padded("sofa-frame", -OUTER, OUTER, -DEEP, -0.012, 0.17, TOP, 0.04, laid)
    padded("sofa-rail", -INNER - 0.02, INNER + 0.02, FRONT + 0.03, -0.05, 0.16, 0.405, 0.02, laid, 0.006, seed=4)
    for side in (-1, 1):
        arm(cloth, side)
    leg = oak("sofa-leg", turn=math.pi / 2)
    for x in (-1.2, 1.2):
        for y in (FRONT + 0.09, -0.10):
            o = turned("sofa-leg", [(0.0, 0.0), (0.014, 0.0), (0.016, 0.003), (0.024, 0.165), (0.0, 0.165)], leg, 32)
            o.location = (x, y, 0)
