# What lies on the sofa: cushions and a blanket. And how cloth falls, which the sofa's own cushions need as well.
import hashlib
import inspect

from kinds.stuff import *  # noqa: F403 (and forms, craft, Mat)
from nodes import S

# ---- cloth that falls ---------------------------------------------------------------------------------------
# A cushion is two panels of cloth sewn together round something soft, so that is how it is made here: threads that do not
# stretch, down that pushes them apart, and its own weight. What it then does at its corners and seams is not drawn by
# anybody. Only numpy is needed, and the same numbers always give the same cushion. (It pays to try shapes outside Blender.)


def lumps(shape, size, seed):
    """Smooth unevenness over a grid, about -1 to 1, in lumps `size` cells across."""
    r = np.random.default_rng(seed)

    def between(g, x):
        i = np.minimum(x.astype(int), len(g) - 2)
        t = (x - i)[:, None]
        t = t * t * (3 - 2 * t)
        return g[i] * (1 - t) + g[i + 1] * t

    out = 0.0
    for k in range(3):
        s = size / 2**k
        g = r.standard_normal([int(d / s) + 3 for d in shape])
        out = out + between(between(g, np.arange(shape[0]) / s + r.random()).T, np.arange(shape[1]) / s + r.random()).T * 0.5**k
    return out / 1.2


def outward(x, G):
    """The way each point of a grid of points looks, as long as the cloth it answers for is large."""
    X = x[G]
    return np.cross(np.gradient(X, axis=1), np.gradient(X, axis=0))


class Fall:
    """Points held together by threads, moving a little at a time until they lie still."""

    def __init__(self, x):
        self.x = np.array(x, dtype=np.float64)
        self.v = np.zeros_like(self.x)
        self.threads = []

    def link(self, i, j, rest, give, slack=False):
        """Threads from i to j, `rest` long. `give` is how easily they yield; `slack` ones only ever pull. They are sorted
        into sets in which no two share a point, so that a whole set can be put right at once."""
        i, j, rest = i.ravel(), j.ravel(), rest.ravel()
        used, sets = [0] * len(self.x), []
        for a, b in zip(i.tolist(), j.tolist()):
            free = ~(used[a] | used[b])
            free &= -free
            used[a] |= free
            used[b] |= free
            sets.append(free.bit_length())
        sets = np.array(sets)
        for k in np.unique(sets):
            t = sets == k
            self.threads.append((i[t], j[t], rest[t], give, slack))

    def run(self, steps, push=None, hold=None, drag=5.0, g=2.0, h=1 / 600):
        x, v = self.x, self.v
        for _ in range(steps):
            if push:
                v += h * push(x)
            v[:, 2] -= h * g
            v *= max(0.0, 1 - drag * h)
            v *= np.minimum(1, 3.0 / (np.sqrt((v * v).sum(1)) + 1e-9))[:, None]
            p = x + h * v
            for i, j, rest, give, slack in self.threads:
                d = p[i] - p[j]
                l = np.sqrt(np.einsum("ij,ij->i", d, d)) + 1e-12
                c = (l - rest) / (l * (2 + give / h**2))
                d *= (np.maximum(c, 0) if slack else c)[:, None]
                p[i] -= d
                p[j] += d
            if hold:
                hold(p, x)
            v[:] = (p - x) / h
            x[:] = p


def weave(f, G, P, seed=0, stretch=2e-9, shear=1e-7, bend=2e-6, crumple=0.02, far=(4, 12)):
    """Cloth: threads across, along and aslant over a grid of points, as long as they are on its pattern P. `crumple` is how
    much washing and use have pulled it out of true."""
    r = np.random.default_rng(seed)
    size = 0.06 / np.linalg.norm(P[0, 0] - P[0, 1])

    def run(a, b, pa, pb, give):
        L = np.linalg.norm(pa - pb, axis=-1)
        f.link(a, b, L * (1 + 0.004 * r.standard_normal(L.shape) + crumple * lumps(L.shape, size, int(r.integers(1 << 30)))), give)

    run(G[:, :-1], G[:, 1:], P[:, :-1], P[:, 1:], stretch)
    run(G[:-1], G[1:], P[:-1], P[1:], stretch)
    run(G[:-1, :-1], G[1:, 1:], P[:-1, :-1], P[1:, 1:], shear)
    run(G[:-1, 1:], G[1:, :-1], P[:-1, 1:], P[1:, :-1], shear)
    run(G[:, :-2], G[:, 2:], P[:, :-2], P[:, 2:], bend)
    run(G[:-2], G[2:], P[:-2], P[2:], bend)
    # far points can come nearer to one another, never farther: this is what keeps it from stretching like a balloon
    for k in far:
        f.link(G[:, :-k], G[:, k:], np.linalg.norm(P[:, :-k] - P[:, k:], axis=-1) * 1.003, 3e-6, True)
        f.link(G[:-k], G[k:], np.linalg.norm(P[:-k] - P[k:], axis=-1) * 1.003, 3e-6, True)


def pillow(w, high, loft, pose, touch, seed=1, cell=0.005, seam=0.97, power=0.5, slump=0.25, dents=(), chop=None, press=20.0, g=2.0, crumple=0.02, bend=2e-6, steps=300, trim=0.05, corner=0.025):
    """Two panels w by `high` metres, sewn together all round and filled until they are `loft` thick in the middle (`power`:
    how soon that thins out toward the seam; `slump`: how much of it has sunk down; `dents`: (x, y, wide, high, how much of
    it is gone) where somebody leans; `corner`: how round the corners are). pose(p) puts the flat pattern (x, y toward the
    back, z) where it begins, touch(p, before) keeps it out of what it stands on and leans on. `chop` is (x, how deep, how
    wide) where a hand has pressed its top in.
    Returns the points, the grid of the front, the grid of the back, and the pattern."""
    nu, nv = round(w / cell), round(high / cell)
    F = np.arange((nu + 1) * (nv + 1)).reshape(nv + 1, nu + 1)
    B = F.copy()
    B[1:-1, 1:-1] = F.size + np.arange((nu - 1) * (nv - 1)).reshape(nv - 1, nu - 1)
    U, V = np.meshgrid(np.linspace(-1, 1, nu + 1), np.linspace(-1, 1, nv + 1))
    # the corners are cut a little rounder than square, and the sides a little hollow, as anybody who sews cushions does
    r = 1 - trim * np.abs(U * V) ** 3
    cut = 0.29 * corner * np.abs(U) ** (w / corner / 0.74) * np.abs(V) ** (high / corner / 0.74)
    P = np.stack([U * w / 2 * (1 - 0.03 * V**2) * r - np.sign(U) * cut, V * high / 2 * (1 - 0.03 * U**2) * r - np.sign(V) * cut], -1)
    dome = np.cos(U * math.pi / 2) * np.cos(V * math.pi / 2)
    x = np.zeros((F.size + (nu - 1) * (nv - 1), 3))
    for G, s in ((B, 1), (F, -1)):
        x[G] = np.stack([P[..., 0], s * 0.02 * dome, P[..., 1] + high / 2], -1)
    x[:, 1] += 0.0008 * np.random.default_rng(seed).standard_normal(len(x))
    f = Fall(pose(x))
    for k, G in enumerate((F, B)):
        weave(f, G, P, seed + k, bend=bend, crumple=crumple)
    ring = seam_of(F)
    # the thread of the seam is a little tight, and gathers the cloth
    f.link(ring, np.roll(ring, -1), np.linalg.norm(f.x[ring] - f.x[np.roll(ring, -1)], axis=1) * seam, 1e-10)
    T = loft * (np.clip(np.cos(U * 1.54), 0, 1) * np.clip(np.cos(V * 1.54), 0, 1)) ** power
    T *= 1 - 0.85 * np.abs(U * V) ** 2.5  # down never gets into the corners
    T *= (1 + 0.10 * lumps(F.shape, nu / 3, seed + 5)) * (1 - slump * np.clip(V / 2 + 0.2, 0, 1))
    for dx, dy, rx, ry, much in dents:
        T *= 1 - much * np.exp(-(((P[..., 0] - dx) / rx) ** 2) - ((P[..., 1] - dy) / ry) ** 2)
    I, J, t = F[1:-1, 1:-1].ravel(), B[1:-1, 1:-1].ravel(), T[1:-1, 1:-1].ravel()
    now = {"full": 0.0, "hand": None}

    def push(x):
        a = np.zeros_like(x)
        d = np.linalg.norm(x[F] - x[B], axis=-1)
        k = (press * now["full"] / cell**2 * np.clip(4.8 - 4 * d / (T + 0.012), 0, 1))[..., None]
        a[F] += k * outward(x, F)
        a[B] -= k * outward(x, B)
        return a

    def hold(p, before):
        # down that is pressed together pushes back
        d = p[I] - p[J]
        l = np.sqrt((d * d).sum(1)) + 1e-9
        d *= (np.maximum(t * now["full"] - l, 0) * 0.02 / l)[:, None]
        p[I] += d
        p[J] -= d
        if now["hand"] is not None:
            qx, qz = p[:, 0] - chop[0], np.minimum(p[:, 2] - now["hand"], 0)
            far = np.sqrt(qx**2 + qz**2) + 1e-9
            round_ = chop[2] + np.maximum(p[:, 2] - now["hand"], 0) * 1.1
            k = np.maximum(round_ - far, 0) / far * 0.5
            p[:, 0] += qx * k
            p[:, 2] += qz * k
        touch(p, before)

    for a in range(10):
        now["full"] = (a + 1) / 10
        f.run(20, push, hold, drag=20, g=0)
    f.run(200, push, hold, drag=20, g=0.5)
    f.run(steps, push, hold, g=g)
    if chop:
        top = f.x[np.abs(f.x[:, 0] - chop[0]) < 0.02, 2].max() + chop[2]
        for a in range(20):
            now["hand"] = top - chop[1] * (a + 1) / 20
            f.run(15, push, hold, drag=10, g=g)
        f.run(150, push, hold, g=g)
    f.threads = [t for t in f.threads if not t[4]]  # (the far ones have done their work, and would leave their marks)
    f.run(60, push, hold, drag=30, g=g)
    for _ in range(2):  # no thread shows finer folds than its own thickness
        for G in (F, B):
            X = f.x[G]
            X[1:-1, 1:-1] += 0.5 * ((X[2:, 1:-1] + X[:-2, 1:-1] + X[1:-1, 2:] + X[1:-1, :-2]) / 4 - X[1:-1, 1:-1])
            f.x[G] = X
    return f.x, F, B, P


# The average back cushion of the sofa from the side, seen from where a blanket is put: (toward the wall, up), from behind it
# over the top and down its front. (Measured on the cushions in sofa.py; the top is that of the highest.)
OVER = [(0.105, -0.03), (0.105, 0.06), (0.106, 0.13), (0.108, 0.185), (0.099, 0.240), (0.082, 0.280), (0.057, 0.315), (0.030, 0.334), (0.008, 0.338)]
OVER += [(-0.014, 0.330), (-0.034, 0.304), (-0.046, 0.270), (-0.051, 0.23), (-0.053, 0.18), (-0.056, 0.14), (-0.066, 0.09), (-0.077, 0.045), (-0.085, 0.0), (-0.095, -0.03)]


def smooth(points, fine=8):
    """A smooth line through points (Catmull-Rom)."""
    p = np.array(points)
    p = np.concatenate([p[:1], p, p[-1:]])
    a, b, c, d = (p[k : len(p) - 3 + k, None] for k in range(4))
    t = (np.arange(fine) / fine)[None, :, None]
    line = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3)
    return np.concatenate([line.reshape(-1, p.shape[1]), p[-1:]])


class Under:
    """What a blanket lies on: a shape seen from the side, the same all along x."""

    def __init__(self, outline):
        self.line = smooth(outline)
        self.run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(self.line, axis=0), axis=1))])
        way = np.gradient(self.line, axis=0)
        self.out = np.stack([way[:, 1], -way[:, 0]], -1) / np.linalg.norm(way, axis=1, keepdims=True)
        self.crest = int(self.line[:, 1].argmax())
        if self.out[self.crest, 1] < 0:
            self.out = -self.out
        # how far every place round it is from it, on a grid of 4 mm, and which way is out
        self.y, self.z = np.arange(-0.25, 0.22, 0.004), np.arange(-0.12, 0.45, 0.004)
        q = np.stack(np.meshgrid(self.y, self.z, indexing="ij"), -1).reshape(-1, 2)
        d = np.linalg.norm(q[:, None] - self.line[None], axis=2)
        k = d.argmin(1)
        far = (d.min(1) * np.sign(((q - self.line[k]) * self.out[k]).sum(1))).reshape(len(self.y), len(self.z))
        self.far = np.stack([far, *np.gradient(far, 0.004)], -1)

    def at(self, s, off):
        """The place (y, z) that is s metres past the crest along the outline, and `off` metres out from it."""
        s = np.maximum(s + self.run[self.crest], 0)
        y, z, ny, nz = (np.interp(s, self.run, c) for c in (*self.line.T, *self.out.T))
        return y + ny * off, z + nz * off - np.maximum(s - self.run[-1], 0)

    def away(self, p):
        """How far each point is outside, and the way out."""
        fy, fz = (p[:, 1] - self.y[0]) / 0.004, (p[:, 2] - self.z[0]) / 0.004
        i, j = np.clip(fy.astype(int), 0, len(self.y) - 2), np.clip(fz.astype(int), 0, len(self.z) - 2)
        u, v = np.clip(fy - i, 0, 1)[:, None], np.clip(fz - j, 0, 1)[:, None]
        f = self.far
        f = (f[i, j] * (1 - u) + f[i + 1, j] * u) * (1 - v) + (f[i, j + 1] * (1 - u) + f[i + 1, j + 1] * u) * v
        out = np.concatenate([np.zeros((len(p), 1)), f[:, 1:]], 1)
        return f[:, 0], out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-9)


def draped(under, w=0.46, front=0.33, back=0.27, cell=0.011, seed=1, gather=0.88, folds=4.4, skew=0.05, thick=0.006, g=4.0):
    """A blanket folded in two lengthwise and hung over something, `front` metres of it before the crest and `back` behind.
    Whoever threw it there gathered it a little (`gather`: how much of its width is left), and the crest holds those folds
    while they open below. Returns the points, their grid (the under layer first, then the fold, then the upper one), which
    column the fold is, and the pattern."""
    upper = round(w / cell)
    under_ = upper + 1  # the two edges never lie quite on one another
    G = np.arange((upper + under_ + 1) * (round((front + back) / cell) + 1)).reshape(-1, upper + under_ + 1)
    P = np.stack(np.meshgrid((np.arange(G.shape[1]) - under_) * cell, np.arange(G.shape[0]) * cell - back), -1)
    a = np.abs(P[..., 0]) / w - 0.5
    top = (P[..., 0] > 0) * 1.0
    s = P[..., 1] + skew * a * w + 0.006 * lumps(a.shape, 30, seed)
    turn = 2 * math.pi * folds * (a + 0.09 * np.sin(a * 7 + seed) + 0.045 * np.sin(a * 13 + 2 * seed)) + 7.2 * a * s + seed
    deep = 2 * w / folds / math.pi * math.sqrt(1 / gather - 1)
    deep = deep * (0.72 + 0.38 * np.sin(a * 5.3 + 1.9 * seed))
    y, z = under.at(s, 0.004 + deep * (0.5 + 0.5 * np.sin(turn)) * (0.75 + 0.25 * np.clip(np.abs(s) / 0.15, 0, 1)) + top * thick)
    x = np.stack([a * w * gather * (1 + 0.10 * np.clip(np.abs(s) / 0.3, 0, 1)), y, z], -1).reshape(-1, 3)
    x += 0.0004 * np.random.default_rng(seed).standard_normal(x.shape)
    f = Fall(x)
    for k, half in enumerate((slice(0, under_ + 1), slice(under_, None))):  # (nothing holds the fold itself open)
        weave(f, G[:, half], P[:, half], seed + k, shear=3e-6, bend=1e-6, crumple=0.004, far=(4,))
    held = np.flatnonzero(np.abs(s.ravel() + 0.01) < 0.06)
    home, much = x[held].copy(), 0.5 * (1 - np.abs(s.ravel()[held] + 0.01) / 0.06)[:, None]
    O, I = G[:, under_ + 1 : under_ + 1 + upper].ravel(), G[:, under_ - upper : under_][:, ::-1].ravel()
    lift = 0.003 + 0.8 * thick * top.ravel()

    def hold(p, before):
        far, out = under.away(p)
        m = far < lift
        p[m] -= (p[m] - before[m]) * 0.6
        p[m] += out[m] * (0.5 * (lift - far))[m][:, None]
        np.minimum(p[:, 1], 0.185, out=p[:, 1])
        m = p[:, 2] < 0.004
        p[m, 2] = 0.004
        p[m, :2] = before[m, :2] + (p[m, :2] - before[m, :2]) * 0.4
        p[held] -= (p[held] - home) * much
        apart(p, 0.15)

    def apart(p, k):  # one layer lies on the other
        n = under.away(p[O])[1]
        q = n * (np.maximum(thick - ((p[O] - p[I]) * n).sum(1), 0) * k)[:, None]
        p[O] += q
        p[I] -= q

    f.run(60, None, hold, drag=30, g=0)
    f.run(700, None, hold, drag=4, g=g)
    f.run(200, None, hold, drag=25, g=g)
    for _ in range(12):
        apart(f.x, 0.5)
        X = f.x[G]
        X[1:-1] += 0.25 * ((X[2:] + X[:-2]) / 2 - X[1:-1])
        X[:, 1:-1] += 0.25 * ((X[:, 2:] + X[:, :-2]) / 2 - X[:, 1:-1])
        f.x[G] = X
    apart(f.x, 0.5)
    return f.x, G, under_, P


def seam_of(G):
    """The points round the edge of a grid, once round."""
    return np.concatenate([G[0], G[1:, -1], G[-1, -2::-1], G[-2:0:-1, 0]])


# ---- end of the cloth ---------------------------------------------------------------------------------------
def linen(name, tint, is_=None, size=0.30, coords="UV"):
    """Heavy washed linen: the scan's own threads and slubs, thicker yarns here and there, dye that did not take quite evenly,
    paler where it is rubbed, and the small creases that never iron out. `size` is how many metres the scan covers: more
    makes a coarser cloth. With "UV" it wants a UV map in metres, and one called "use" (how much it is rubbed, how far from
    a seam); with "Object" the weave is laid on from six sides."""
    m = Mat(name, is_)
    box = coords != "UV"
    at = lambda k=1.0, **more: m.at(coords, scale=k, **more)
    o = m.at()
    d, h = m.scan("rough_linen", at=at(1 / size), box=box), m.scan("rough_linen", "Displacement", at(1 / size), box=box)
    # yarns that were spun thicker, along and across
    along, across = ((9, 330, 330), (330, 330, 9)) if box else ((9, 330, 40), (330, 9, 40))
    slub = m.sum("MAXIMUM", m.step(m.noise(at(along), 1, 2), 0.66, 0.80), m.step(m.noise(at(across, move=(3, 7, 1)), 1, 2), 0.68, 0.82))
    dye = m.noise(o, 5, 5, 0.6)
    tuft = m.noise(o, 38, 4, 0.6)
    colour = m.toned(d, tint, 1.2)
    colour = m.mix(1.0, colour, m.mix(dye, (0.86, 0.87, 0.86), (1.14, 1.13, 1.14)), "MULTIPLY")
    colour = m.mix(1.0, colour, m.mix(tuft, (0.92, 0.92, 0.92), (1.08, 1.08, 1.08)), "MULTIPLY")
    light = tuple(min(1, c * 1.32 + 0.03) for c in tint)
    colour = m.mix(slub * 0.45, colour, light)
    pucker = 0.0
    if not box:
        n = m.new("ShaderNodeUVMap", uv_map="use")
        rubbed, inland = S(m, n.outputs[0]).part(0), S(m, n.outputs[0]).part(1)
        colour = m.mix(rubbed * 0.35 * m.step(tuft, 0.2, 0.7), colour, light)
        colour = m.mix(m.step(inland, 0.012, 0.0) * 0.22, colour, tuple(c * 0.55 for c in tint))  # shade and dust along a seam
        pucker = m.noise(o, 75, 2, 0.4) * m.step(inland, 0.024, 0.0)  # the thread has shrunk more than the cloth
    colour = m.mix(m.corner(0.03) * 0.30, colour, tuple(c * 0.5 for c in tint))
    # creases that never iron out: long and soft, here and there
    ridge = lambda scale, bend, move: (1.0 - m.sum("ABSOLUTE", m.noise(m.at(move=move), scale, 2, 0.5, bend=bend) - 0.5) * 2.0) ** 5
    where = m.step(m.noise(m.at(move=(2, 5, 8)), 6, 2), 0.45, 0.65)
    c1, c2 = ridge(11, 0.5, (0, 0, 0)) * where, ridge(27, 0.4, (4, 9, 2)) * (1.0 - 0.6 * where)
    return m.out(
        base=colour,
        rough=0.90,
        spec=0.16,
        sheen=0.18,
        sheen_rough=0.5,
        height=[(pucker, 0.0022), (c1, 0.0010), (c2, 0.00035), (tuft, 0.0008), (m.grey(h), 0.0008 * size / 0.3), (slub, 0.00018)],
    )


def sewn(name, x, F, B, P, mat, welt=0.0035):
    """A cushion out of pillow() as an object: a UV map in metres that follows the threads, another that says where it is rubbed,
    and along its seam a cord covered in the same cloth, `welt` thick (0 for none)."""
    ny, nx = F.shape
    quads = lambda G: np.stack([G[:-1, :-1], G[:-1, 1:], G[1:, 1:], G[1:, :-1]], -1).reshape(-1, 4)
    inland = np.minimum.reduce([np.arange(nx)[None] + 0 * F, nx - 1 - np.arange(nx)[None] + 0 * F, np.arange(ny)[:, None] + 0 * F, ny - 1 - np.arange(ny)[:, None] + 0 * F])
    inland = inland * np.linalg.norm(P[0, 0] - P[0, -1]) / (nx - 1)
    v, faces, uv, use = [x], [], [], []
    for G, flip, shift in ((F, False, 0.0), (B, True, 1.37)):
        # rubbed where it stands out from what is around it
        X, wide = x[G], x[G]
        for _ in range(40):
            wide = np.pad(wide, ((1, 1), (1, 1), (0, 0)), "edge")
            wide = (wide[1:-1, 1:-1] * 2 + wide[2:, 1:-1] + wide[:-2, 1:-1] + wide[1:-1, 2:] + wide[1:-1, :-2]) / 6
        n = outward(x, G) * (-1 if flip else 1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-12
        rubbed = np.clip(((X - wide) * n).sum(-1) / 0.006, 0, 1)
        q = quads(np.arange(nx * ny).reshape(ny, nx))
        q = q[:, ::-1] if flip else q
        faces.append(G.ravel()[q])
        uv.append((P.reshape(-1, 2) + shift)[q])
        use.append(np.stack([rubbed.ravel(), inland.ravel()], -1)[q])
    if welt:
        ring, k, sides = seam_of(F), len(seam_of(F)), 8
        soften = lambda a, n: a if n == 0 else soften((a * 2 + np.roll(a, 1, 0) + np.roll(a, -1, 0)) / 4, n - 1)
        line = soften(x[ring], 4)
        row, col = np.divmod(seam_of(np.arange(nx * ny).reshape(ny, nx)), nx)
        near = np.clip(row, 3, ny - 4), np.clip(col, 3, nx - 4)  # a little way in from the seam, also at a corner
        out = soften(line - (x[F[near]] + x[B[near]]) / 2, 4)
        way = np.roll(line, -1, 0) - np.roll(line, 1, 0)
        way /= np.linalg.norm(way, axis=1, keepdims=True)
        out -= way * (out * way).sum(1, keepdims=True)
        out /= np.linalg.norm(out, axis=1, keepdims=True)
        side = np.cross(way, out)
        a = np.arange(sides) * 2 * math.pi / sides
        thick = welt * (1 + 0.10 * lumps((k, 4), 9, 3)[:, :1])
        rim = line[:, None] + out[:, None] * (thick * (0.55 + np.cos(a)))[..., None] + side[:, None] * (thick * np.sin(a))[..., None]
        rim[..., 2] = np.maximum(rim[..., 2], min(x[:, 2].min(), rim[..., 2].max()))  # it lies on what the cushion lies on
        n0 = len(x)
        v.append(rim.reshape(-1, 3))
        i, j = np.meshgrid(np.arange(k), np.arange(sides), indexing="ij")
        at = lambda i, j: n0 + (i % k) * sides + j % sides
        f = np.stack([at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)], -1).reshape(-1, 4)
        run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        run = np.append(run, run[-1] + np.linalg.norm(line[0] - line[-1]))
        # cut on the cross, as cord covers are
        u = np.stack([np.stack([run[a_] * 0.7 + b_ * 0.7, run[a_] * 0.7 - b_ * 0.7], -1) for a_, b_ in ((i, j * welt * 0.8), (i, (j + 1) * welt * 0.8), (i + 1, (j + 1) * welt * 0.8), (i + 1, j * welt * 0.8))], 2).reshape(-1, 4, 2)
        faces.append(f), uv.append(u + 2.9), use.append(np.stack([0.45 + 0 * u[..., 0], 0.02 + 0 * u[..., 0]], -1))
    faces, uv, use = map(np.concatenate, (faces, uv, use))
    o = add(name, np.concatenate(v).tolist(), faces.tolist(), mat, True)
    for layer, what in (("UVMap", uv), ("use", use)):
        o.data.uv_layers.new(name=layer).data.foreach_set("uv", what.astype(np.float32).ravel())
    return o


def made_by(*how):
    """What a kept shape depends on besides its numbers: the code that worked it out."""
    return hashlib.sha1("".join(map(inspect.getsource, how)).encode()).hexdigest()[:8]


LOOM = made_by(lumps, outward, Fall, weave, pillow, seam_of, sewn)


def cushion(turn=0, who="a", welt=0.003, seed=None, w=0.45, loft=0.18, chop=0.05, lean=0.23, slump=0.3):
    """A down cushion in a cover of washed linen with a cord round it (`welt` thick), leaning back against something soft that
    stands behind it. `chop`: how deep a hand has pressed its top in, `slump`: how much of the down has sunk. No two are alike: `turn` 1
    is another one, chopped by another hand."""
    c, s = math.cos(lean), math.sin(lean)
    seed = (8, 21)[turn % 2] if seed is None else seed
    hand = (-0.03, 0.05)[turn % 2]

    def make():
        back, far = np.array([0, -c, s]), 0.070

        def pose(p):
            return np.stack([p[:, 0], p[:, 1] * c + p[:, 2] * s, p[:, 2] * c - p[:, 1] * s + 0.002], -1)

        def touch(p, before):
            m = p[:, 2] < 0  # it stands
            p[m, 2] = 0
            p[m, :2] = before[m, :2]
            d = (p - (0, far, 0)) @ back  # and leans
            m = d < 0
            p[m] -= (p[m] - before[m]) * 0.9
            p[m] -= d[m][:, None] * back * 0.35

        x, F, B, P = pillow(w, w, loft, pose, touch, seed=seed, chop=(hand, chop, 0.10) if chop else None, slump=slump, crumple=0.028, g=1.5, seam=0.91, power=0.7, trim=0.03, bend=6e-7)
        foot = x[x[:, 2] < 0.004]
        x -= ((x[:, 0].min() + x[:, 0].max()) / 2, (foot[:, 1].min() + foot[:, 1].max()) / 2, 0)
        return sewn("cushion", x, F, B, P, None, welt)

    o = kept("cushion", make, LOOM, welt, seed, hand, w, loft, chop, lean, slump)
    o.data.materials.clear()
    o.data.materials.append(linen("cushion", worn(who) if who else OAT, WEARS, 0.27))
    return [o]


# ---- the covers from Rajasthan (what is on them is drawn in rajasthan.py)
def embroidered(name, c, who=None, size=0.27):
    """Washed cotton that takes its person's colour, with what is drawn on `c` sewn and dyed into it. It wants the UV maps of
    `sewn`: the front lies round 0 there."""
    from kinds import rajasthan

    m = Mat(name)
    wide = rajasthan.SIDE / 1000
    on = m.at("UV", 1 / wide, move=(0.5, 0.5, 0))

    def drawn(what, a):
        im = bpy.data.images.new(f"{name} {what}", rajasthan.PX, rajasthan.PX, float_buffer=True, is_data=True)
        im.pixels.foreach_set(np.concatenate([a, np.ones_like(a[..., :1])], -1).astype(np.float32).ravel())
        im.update()
        n = m.new("ShaderNodeTexImage", image=im, extension="CLIP", interpolation="Cubic")
        m.put(n.inputs[0], on)
        return S(m, n.outputs[0])

    threads = drawn("threads", c.rgb)  # (already as much of it as there is, for the edges of a stitch)
    says = drawn("says", np.stack([c.own, np.clip(c.high / 3, 0, 1), c.rough], -1))
    tone = drawn("tone", np.stack([c.tone - 0.5] * 3, -1))
    own, high, shine = says.part(0), says.part(1), says.part(2)
    at = m.at("UV", 1 / size)
    d, h = m.scan("rough_linen", at=at, box=False), m.scan("rough_linen", "Displacement", at, box=False)
    o = m.at()
    dye, tuft = m.noise(o, 5, 5, 0.6), m.noise(o, 38, 4, 0.6)
    n = m.new("ShaderNodeUVMap", uv_map="use")
    rubbed, inland = S(m, n.outputs[0]).part(0), S(m, n.outputs[0]).part(1)
    ground = m.toned(d, worn(who), 0.75)
    ground = m.mix(1.0, ground, m.mix(dye, (0.86, 0.87, 0.86), (1.14, 1.13, 1.14)), "MULTIPLY")
    ground = ground * (tone + 0.5)
    ground = m.mix(rubbed * 0.30 * m.step(tuft, 0.2, 0.7), ground, tuple(v * 1.3 + 0.03 for v in worn(who)))
    ground = m.mix(m.step(inland, 0.012, 0.0) * 0.22, ground, tuple(v * 0.55 for v in worn(who)))
    old = m.mix(tuft, (0.90, 0.90, 0.90), (1.08, 1.07, 1.05))  # nor are the threads as bright everywhere as on the day they were sewn
    colour = ground * (1.0 - own) + threads * old
    colour = m.mix(m.corner(0.02) * 0.25, colour, colour * 0.5)
    m.only(1.0 - own, WEARS)
    pucker = m.noise(o, 75, 2, 0.4) * m.step(inland, 0.024, 0.0)
    return m.out(
        base=colour,
        rough=m.mix(own, 0.88, shine),
        spec=0.30,
        sheen=0.10,
        sheen_rough=0.5,
        height=[(pucker, 0.0022), (tuft, 0.0008), (m.grey(h) * (1.0 - own), 0.0004), (high, 0.0030)],
    )


def yarn(name, tint, fine=900.0, rough=0.7):
    """Loose cotton or silk: what tassels, pompoms and cords are made of."""
    m = Mat(name)
    o = m.at()
    hair = m.noise(m.at(scale=(1, 1, 0.25)), fine, 2, 0.6)
    colour = m.mix(1.0, tint, m.mix(hair, (0.62, 0.60, 0.58), (1.30, 1.30, 1.30)), "MULTIPLY")
    colour = m.mix(m.corner(0.006) * 0.6, colour, tuple(c * 0.4 for c in tint))
    return m.out(base=colour, rough=rough, spec=0.25, height=[(hair, 0.0009), (m.noise(o, 260, 2), 0.0009)])


class Face:
    """The front of a cushion out of `sewn`, as a place to sew things on: from the pattern's metres to where that is now."""

    def __init__(self, o, w, cell=0.005):
        me = o.data
        k = round(w / cell) + 1
        co = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get("co", co)
        self.x = co.reshape(-1, 3)[: k * k].reshape(k, k, 3).astype(float)
        vi, uv = np.empty(len(me.loops), np.int32), np.empty(len(me.loops) * 2, np.float32)
        me.loops.foreach_get("vertex_index", vi)
        me.uv_layers["UVMap"].data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        mine = (vi < k * k) & (uv[:, 0] < 0.5)
        p = np.zeros((k * k, 2))
        p[vi[mine]] = uv[mine]
        self.p, self.k, self.w = p.reshape(k, k, 2), k, w
        out = np.cross(np.gradient(self.x, axis=1), np.gradient(self.x, axis=0))
        self.n = out / (np.linalg.norm(out, axis=-1, keepdims=True) + 1e-12)

    def at(self, px, py):
        """Where a place of the pattern is, and which way it looks there."""
        read = lambda g, i, j: (lambda a, b, s, t: (g[a, b] * (1 - t) + g[a, b + 1] * t) * (1 - s) + (g[a + 1, b] * (1 - t) + g[a + 1, b + 1] * t) * s)(int(i), int(j), i % 1, j % 1)
        i, j = (py / self.w + 0.5) * (self.k - 1), (px / self.w + 0.5) * (self.k - 1)
        for _ in range(6):
            q = read(self.p, i, j)
            j = float(np.clip(j + (px - q[0]) / self.w * (self.k - 1), 0, self.k - 1.001))
            i = float(np.clip(i + (py - q[1]) / self.w * (self.k - 1), 0, self.k - 1.001))
        n = read(self.n, i, j)
        return read(self.x, i, j), n / np.linalg.norm(n)


def shisha(face, mirrors):
    """The mirrors, each lying in its collar: cut by hand out of a blown ball, so none is quite round or quite flat."""
    r_ = np.random.default_rng(5)
    v, f = [], []
    for x, y, r, _ in mirrors:
        x, y, r = x / 1000, y / 1000, r / 1000
        ring = [face.at(x + math.cos(a) * r, y + math.sin(a) * r)[0] for a in np.arange(12) * math.pi / 6]
        mid, n = face.at(x, y)
        n = np.mean([n, *(face.at(x + math.cos(a) * r, y + math.sin(a) * r)[1] for a in np.arange(6) * math.pi / 3)], 0)
        n = n + r_.normal(0, 0.035, 3)
        n /= np.linalg.norm(n)
        # it lies on whatever stands out most under it
        up = max(float((q - mid) @ n) for q in [*ring, mid]) + 0.0007
        s = np.cross(n, (0, 0, 1.0))
        s /= np.linalg.norm(s)
        t = np.cross(s, n)
        m, at = 20, len(v)
        v.append(tuple(mid + n * (up + r * 0.035)))
        for part, sink in ((0.55, 0.024), (1.06, 0.0)):
            for a in np.arange(m) * 2 * math.pi / m:
                v.append(tuple(mid + (s * math.cos(a) + t * math.sin(a)) * r * part + n * (up + r * sink)))
        # (and an edge down to the cloth, so that there is never a gap under it)
        for a in np.arange(m) * 2 * math.pi / m:
            v.append(tuple(mid + (s * math.cos(a) + t * math.sin(a)) * r * 1.06 + n * (up - 0.0035)))
        ring_ = lambda k, j: at + 1 + k * m + j % m
        f += [(at, ring_(0, j), ring_(0, j + 1)) for j in range(m)]
        f += [(ring_(k, j), ring_(k + 1, j), ring_(k + 1, j + 1), ring_(k, j + 1)) for k in (0, 1) for j in range(m)]
    glass = Mat("shisha")
    fog = glass.noise(glass.at(), 160, 4, 0.6)
    glass.out(base=glass.mix(fog, (0.66, 0.69, 0.70), (0.90, 0.91, 0.90)), rough=0.05 + 0.10 * glass.step(fog, 0.45, 0.8), metal=1.0, spec=0.5)
    return add("mirrors", v, f, glass.mat, True)


def collars(face, mirrors):
    """The thread round each mirror, standing up over its edge."""
    out = {}
    for x, y, r, tint in mirrors:
        r = r / 1000
        thick = 0.0011 + r * 0.055
        path = []
        for a in np.arange(28) * 2 * math.pi / 28:
            p, n = face.at(x / 1000 + math.cos(a) * (r + thick * 0.5), y / 1000 + math.sin(a) * (r + thick * 0.5))
            path.append(tuple(p + n * thick * 0.75))
        out.setdefault(tint, []).append(path)
    made = []
    for i, (tint, paths) in enumerate(out.items()):
        mat = yarn(f"collar {i}", tint, 1400, 0.55)
        made += [tube("collar", p, thick, mat, 8, closed=True) for p in paths]
    return made


def rim_of(o, n0, sides=8):
    """The middle of the cord along the seam, all the way round, and the way out of the cushion there."""
    co = np.array([v.co for v in o.data.vertices][n0:]).reshape(-1, sides, 3).mean(1)
    way = np.roll(co, -1, 0) - np.roll(co, 1, 0)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    out = np.cross(way, (0, 1.0, 0))
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    return co, out * np.sign((out * (co - co.mean(0))).sum(1, keepdims=True))


def pompoms(line, out, tints, gap=0.034, r=0.0085):
    """Little balls of cut wool along the seam, in turn in these colours."""
    far = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.concatenate([line, line[:1]]), axis=0), axis=1))])
    n = round(far[-1] / gap / len(tints)) * len(tints)
    r_ = np.random.default_rng(9)
    mats = [yarn(f"pompom {i}", t, 700, 0.9) for i, t in enumerate(tints)]
    made = []
    for i in range(n):
        k = int(np.searchsorted(far, (i + 0.5) / n * far[-1])) % len(line)
        big = r * r_.uniform(0.9, 1.1)
        at = line[k] + out[k] * (big * 0.86) - (0, 0, big * 0.12)
        at[2] = max(at[2], big * 0.9)
        v, f = [(0, 0, 1.0)], []
        rows, m = 7, 12
        for a in range(1, rows):
            for b in range(m):
                p, q = math.pi * a / rows, 2 * math.pi * (b + a % 2 / 2) / m
                v.append((math.sin(p) * math.cos(q), math.sin(p) * math.sin(q), math.cos(p)))
        v.append((0, 0, -1.0))
        f += [(0, 1 + b, 1 + (b + 1) % m) for b in range(m)] + [(len(v) - 1, 1 + (rows - 2) * m + (b + 1) % m, 1 + (rows - 2) * m + b) for b in range(m)]
        f += [(1 + a * m + b, 1 + (a + 1) * m + b, 1 + (a + 1) * m + (b + 1) % m, 1 + a * m + (b + 1) % m) for a in range(rows - 2) for b in range(m)]
        # the scissors never cut it quite round
        v = [tuple(at + np.array(p) * big * r_.uniform(0.86, 1.10)) for p in v]
        made.append(add("pompom", v, f, mats[i % len(tints)], True))
    return made


def tassel(at, tint, band, high=0.046, seed=0):
    """Silk threads bound at the neck, hanging from a corner."""
    r_ = np.random.default_rng(seed)
    m = 26
    prof = [(0.0006, 0.0), (0.0042, -0.001), (0.0060, -0.005), (0.0052, -0.0095), (0.0036, -0.0118), (0.0046, -0.0150), (0.0066, -0.024), (0.0078, -0.035), (0.0084, -high), (0.0060, -high + 0.002), (0.0005, -high + 0.004)]
    fold = r_.uniform(-1, 1, m)
    v, f = [], []
    for k, (r, z) in enumerate(prof):
        loose = np.clip((k - 4) / 4, 0, 1)
        for j in range(m):
            a = 2 * math.pi * j / m
            q = r * (1 + loose * (0.13 * (-1) ** j + 0.10 * fold[j]))
            v.append((at[0] + q * math.cos(a), at[1] + q * math.sin(a), at[2] + z - (loose * 0.0022 * fold[(j * 7) % m] if k in (8, 9) else 0)))
    f += [(k * m + j, (k + 1) * m + j, (k + 1) * m + (j + 1) % m, k * m + (j + 1) % m) for k in range(len(prof) - 1) for j in range(m)]
    silk = yarn(f"silk {seed}", tint, 1100, 0.45)
    neck = [tuple(np.array(at) + (0.0040 * math.cos(a), 0.0040 * math.sin(a), -0.0118)) for a in np.arange(16) * math.pi / 8]
    return [add("tassel", v, f, silk, True), tube("neck", neck, 0.0014, band, 8, closed=True)]


def dressed(o, name, w, cord, who):
    """Put a drawing on a cushion, with a cord of its own round it and everything that stands up from the cloth."""
    from kinds import rajasthan

    c = rajasthan.DRAWN[name]()
    k = round(w / 0.005)
    me = o.data
    me.materials.clear()
    me.materials.append(embroidered(name, c, who))
    me.materials.append(Mat(name + " cord").out(base=tuple(c * 0.85 for c in cord), rough=0.55, spec=0.25))  # (two dots wide: a picture of it would take as much room as the cover)
    # (nor is the back ever seen, however it is turned: it lies against the sofa)
    me.materials.append(Mat(name + " back", WEARS).out(base=tuple(c * 0.92 for c in worn(who)), rough=0.88, spec=0.30, sheen=0.10))
    wears = np.zeros(len(me.polygons), np.int32)
    wears[k * k :] = 2
    wears[2 * k * k :] = 1
    me.polygons.foreach_set("material_index", wears)
    me.update()
    face = Face(o, w)
    line, out = rim_of(o, (k + 1) ** 2 + (k - 1) ** 2)
    return line, out, [o, shisha(face, c.mirrors), *collars(face, c.mirrors)]


def corners_of(line):
    """The four corners of the seam: the two at the top first."""
    x, z = line[:, 0], line[:, 2] - line[:, 2].mean()
    return [int(np.argmax(sx * x + sz * z)) for sx, sz in ((-1, 1), (1, 1), (-1, -1), (1, -1))]


def bandhani(turn=0, who="a", **more):
    """The first cushion: tied and dyed as in Jaipur, with a flower and a border of gold ribbon, and a tassel at each corner."""
    (o,) = cushion(0, who, **more)
    o.name = "bandhani"
    line, out, made = dressed(o, "jaipur", 0.45, yarn_of("MARIGOLD"), who)
    band = yarn("band", yarn_of("WINE"), 1400, 0.5)
    for i, k in enumerate(corners_of(line)):
        at = line[k] + out[k] * 0.004
        # (one at the bottom lies on the seat)
        made += tassel(at if i < 2 else (at[0], at[1], max(at[2], 0.049)), yarn_of("MARIGOLD"), band, seed=i)
    return made


def mirrored(turn=0, who="b", **more):
    """The second: mirror work as in Jodhpur and the desert behind it, with pompoms along the seam."""
    (o,) = cushion(1, who, **more)
    o.name = "mirrored"
    line, out, made = dressed(o, "jodhpur", 0.45, yarn_of("MADDER"), who)
    return made + pompoms(line, out, [yarn_of(k) for k in ("MARIGOLD", "MADDER", "IVORY", "PEACOCK")])


def yarn_of(name):
    from kinds import rajasthan

    return tuple(float(v) for v in getattr(rajasthan, name))


def wool(name, tint, is_=None, size=0.27, stripes=()):
    """A thick woollen weave, raised a little by wear. It wants a UV map in metres, y along the blanket. `stripes` are bands
    woven in another yarn: (from, to, colour)."""
    m = Mat(name, is_)
    p, o = m.at("UV", 1 / size), m.at()
    d, h = m.scan("poly_wool_herringbone", at=p, box=False), m.grey(m.scan("poly_wool_herringbone", "Displacement", p, box=False))
    fluff, big = m.noise(m.at("UV"), 420, 4, 0.7), m.noise(o, 9, 4, 0.6)
    colour = m.toned(d, tint, 0.85)
    along = m.at("UV").part(1) + (h - 0.5) * 0.0016 + (m.noise(m.at("UV", (60, 60, 1)), 1, 2) - 0.5) * 0.0012
    for a, b, yarn in stripes:
        colour = m.mix(m.step(along, a - 0.0006, a + 0.0006) * m.step(along, b + 0.0006, b - 0.0006), colour, m.toned(d, yarn, 0.9))
    colour = m.mix(1.0, colour, m.mix(big, (0.90, 0.89, 0.88), (1.09, 1.09, 1.09)), "MULTIPLY")
    pale = m.mix(1.0, colour, (1.22, 1.20, 1.17), "MULTIPLY")
    colour = m.mix(0.5 * fluff, colour, pale)
    colour = m.mix(m.corner(0.02) * 0.45, colour, m.mix(1.0, colour, (0.55, 0.52, 0.48), "MULTIPLY"))
    return m.out(base=colour, rough=0.95, spec=0.12, sheen=0.35, sheen_rough=0.45, height=[(big, 0.002), (h, 0.0012), (fluff, 0.0009)])


def blanket(turn=0, who=None, seed=5, gather=0.85, folds=4.1, skew=0.06, front=0.34):
    """A woollen throw folded in two and hung over the back of the sofa, `front` metres of it before the crest, with a fringe at
    its ends. `gather`, `folds` and `skew`: how it was thrown there."""

    def make():
        under, thick, back = Under(OVER), 0.0045, 0.27
        x, G, fold, P = draped(under, seed=seed, gather=gather, folds=folds, skew=skew, front=front, back=back)
        ny, nx = G.shape
        # both faces of the cloth, and its edge
        n = outward(x, G)
        n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-12
        far = n[ny - 3, (fold + nx) // 2] @ (0, -1, 0)
        n = n * (1 if far > 0 else -1)
        X, g = x[G], np.arange(nx * ny).reshape(ny, nx)
        q = np.stack([g[:-1, :-1], g[:-1, 1:], g[1:, 1:], g[1:, :-1]], -1).reshape(-1, 4)
        q = q if far > 0 else q[:, ::-1]
        ring = seam_of(g) if far > 0 else seam_of(g)[::-1]
        rim = np.stack([ring, ring + nx * ny, np.roll(ring, -1) + nx * ny, np.roll(ring, -1)], -1)
        v = [(X + n * thick / 2).reshape(-1, 3), (X - n * thick / 2).reshape(-1, 3)]
        faces, flat = [q, q[:, ::-1] + nx * ny, rim], np.concatenate([P.reshape(-1, 2)] * 2)
        uv = [flat[f] for f in faces]
        # the fringe: the ends of the long threads, twisted together by the dozen
        r, sides, at = np.random.default_rng(seed + 9), 5, 2 * nx * ny
        for row, next_ in ((ny - 1, ny - 2), (0, 1)):
            where = np.arange(0.35, nx - 1.4, 1.06)
            for i in where + r.uniform(-0.28, 0.28, len(where)):
                k, t = int(i), i - int(i)
                a, b = (X[j, k] * (1 - t) + X[j, k + 1] * t for j in (row, next_))
                way, path = (a - b) / np.linalg.norm(a - b), [a - (a - b) * 0.3]
                sway, long = r.normal(0, 0.20, 3) * (1, 0.6, 0), r.uniform(0.0052, 0.0086)
                for step in range(8):
                    way = way * 0.72 + np.array([0, 0, -0.28]) + sway * 0.28 + r.normal(0, 0.05, 3)
                    way /= np.linalg.norm(way)
                    p = path[-1] + way * long
                    d, out = under.away(p[None])
                    if d[0] < 0.003:
                        p = p + out[0] * (0.003 - d[0])
                    if p[2] < 0.002:  # it has come down to the seat, and lies there
                        p[2], way = 0.002 + 0.001 * r.random(), way * (1, 1, 0) + (0, -0.5 if row else 0.5, 0)
                    path.append(p)
                path = np.array(path)
                path[-1] = path[-2] * 0.75 + path[-1] * 0.25  # its end is round
                ahead = np.gradient(path, axis=0)
                ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
                side = np.cross(ahead, (0, 1, 0.01))
                side /= np.linalg.norm(side, axis=1, keepdims=True)
                up, c = np.cross(ahead, side), np.arange(sides) * 2 * math.pi / sides + r.random()
                wide = (np.array([2.4, 2.0, 2.1, 2.05, 2.0, 1.95, 1.95, 2.1, 0.3]) * 0.001 * r.uniform(0.75, 1.2))[:, None, None]
                v.append((path[:, None] + wide * (np.cos(c)[None, :, None] * side[:, None] + np.sin(c)[None, :, None] * up[:, None])).reshape(-1, 3))
                e = at + np.arange(9 * sides).reshape(9, sides)
                on = np.roll(e, -1, 1)
                faces.append(np.stack([e[:-1], on[:-1], on[1:], e[1:]], -1).reshape(-1, 4))
                j, m_ = np.meshgrid(np.arange(sides), np.arange(8))
                there = np.stack([np.stack([P[row, k, 0] + (j + dj) * 0.002, P[row, k, 1] + (1 if row else -1) * (m_ + dm) * long], -1) for dj, dm in ((0, 0), (1, 0), (1, 1), (0, 1))], 2)
                uv.append(there.reshape(-1, 4, 2))
                at += 9 * sides
        o = add("blanket", np.concatenate(v).tolist(), np.concatenate(faces).tolist(), None, True)
        o.data.uv_layers.new(name="UVMap").data.foreach_set("uv", np.concatenate(uv).astype(np.float32).ravel())
        return o

    o = kept("blanket", make, made_by(lumps, outward, Fall, weave, smooth, Under, draped, seam_of), OVER, seed, gather, folds, skew, front)
    yarn = tuple(c * 0.55 for c in worn(who)) if who else (0.27, 0.215, 0.155)
    bands = []
    for end, way in ((front, -1), (-0.27, 1)):  # the same at both ends: a broad one between two thin ones
        bands += [(*sorted((end + way * a, end + way * b)), yarn) for a, b in ((0.112, 0.115), (0.121, 0.133), (0.139, 0.142))]
    o.data.materials.clear()
    o.data.materials.append(wool("wool", worn(who) if who else (0.56, 0.49, 0.385), WEARS, stripes=bands))
    return [o]
