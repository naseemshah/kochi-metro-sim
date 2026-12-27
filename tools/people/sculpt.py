# SPDX-License-Identifier: GPL-3.0-or-later
"""Distance-field sculpting for the platform crowd. Runs inside Blender (needs numpy and openvdb).

Units are metres. +y is up, +z is where the figure faces, +x is the figure's left.
"""
import numpy as np

F = np.float32


def V(*a):
    return np.array(a, dtype=F)


# --- Noise -----------------------------------------------------------------------------------------

_N = 64
_LATTICE = (np.random.default_rng(7).random((_N, _N, _N)) * 2 - 1).astype(F).ravel()


def noise(p, freq, seed=0):
    """Smooth value noise in -1..1. `freq` may be a number or one per axis."""
    q = (p * np.asarray(freq, dtype=F)).astype(F)
    f = np.floor(q)
    t = q - f
    t = t * t * (3 - 2 * t)
    i = f.astype(np.int32)
    x = (i[..., 0] + seed * 17) & 63
    y = (i[..., 1] + seed * 29) & 63
    z = (i[..., 2] + seed * 43) & 63
    x1, y1, z1 = ((x + 1) & 63) << 12, ((y + 1) & 63) << 6, (z + 1) & 63
    x, y = x << 12, y << 6
    L = _LATTICE
    tz, ty, tx = t[..., 2], t[..., 1], t[..., 0]

    def row(a, b):
        v = L[a + b + z]
        return v + (L[a + b + z1] - v) * tz

    a = row(x, y)
    a = a + (row(x, y1) - a) * ty
    b = row(x1, y)
    b = b + (row(x1, y1) - b) * ty
    return a + (b - a) * tx


# --- Shapes ----------------------------------------------------------------------------------------

def sphere(p, c, r):
    return np.linalg.norm(p - V(*c), axis=-1) - r


def ellipsoid(p, c, r, rot=None):
    q = p - V(*c)
    if rot is not None:
        q = q @ rot
    r = V(*r)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1) + 1e-6
    return k0 * (k0 - 1) / k1


def cone(p, a, b, ra, rb, flat=None):
    """Capsule whose radius runs from ra to rb. `flat` = (axis, factor) squashes the section."""
    a, b = V(*a), V(*b)
    ab = b - a
    h = np.clip(((p - a) @ ab) / float(ab @ ab), 0, 1)
    d = p - a - h[..., None] * ab
    if flat is not None:
        ax = V(*flat[0])
        ax = ax / np.linalg.norm(ax)
        comp = d @ ax
        d = d + (comp * (1 / flat[1] - 1))[..., None] * ax
        return (np.linalg.norm(d, axis=-1) - (ra + (rb - ra) * h)) * min(1, flat[1])
    return np.linalg.norm(d, axis=-1) - (ra + (rb - ra) * h)


def chain(p, pts, radii, k=0.01, flat=None):
    d = None
    for i in range(len(pts) - 1):
        e = cone(p, pts[i], pts[i + 1], radii[i], radii[i + 1], flat)
        d = e if d is None else smin(d, e, k)
    return d


def box(p, c, half, r=0.01, rot=None):
    q = p - V(*c)
    if rot is not None:
        q = q @ rot
    q = np.abs(q) - (V(*half) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(axis=-1), 0) - r


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def rot_y(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], dtype=F)


def rot_x(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], dtype=F)


def rot_z(a):
    c, s = np.cos(a), np.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], dtype=F)


class Loft:
    """Body section given by height: half-width, half-depth and centre, joined smoothly."""

    def __init__(self, rows, power=2.3):
        r = np.array(rows, dtype=F)
        self.r = r[np.argsort(r[:, 0])]
        self.power = power

    def at(self, y):
        r = self.r
        out = []
        for c in range(1, r.shape[1]):
            # Monotone-ish smooth interpolation
            i = np.clip(np.searchsorted(r[:, 0], y) - 1, 0, len(r) - 2)
            t = np.clip((y - r[i, 0]) / (r[i + 1, 0] - r[i, 0]), 0, 1)
            m = np.gradient(r[:, c], r[:, 0])
            h = r[i + 1, 0] - r[i, 0]
            t2, t3 = t * t, t * t * t
            out.append((2 * t3 - 3 * t2 + 1) * r[i, c] + (t3 - 2 * t2 + t) * h * m[i]
                       + (-2 * t3 + 3 * t2) * r[i + 1, c] + (t3 - t2) * h * m[i + 1])
        return out

    def __call__(self, p, grow=0.0, lo=None, hi=None, cap=0.015):
        y = p[..., 1]
        a, b, cx, cz = self.at(y)[:4]
        a, b = np.maximum(a + grow, 0.004), np.maximum(b + grow, 0.004)
        x, z = np.abs(p[..., 0] - cx) / a, np.abs(p[..., 2] - cz) / b
        n = self.power
        k = np.power(np.power(x, n) + np.power(z, n) + 1e-9, 1 / n)
        g = np.sqrt((x / a) ** 2 + (z / b) ** 2) / np.maximum(np.sqrt(x * x + z * z), 1e-5)
        d = (k - 1) / np.maximum(g, 1e-3)
        lo = self.r[0, 0] if lo is None else lo
        hi = self.r[-1, 0] if hi is None else hi
        return smax(smax(d, lo - y, cap), y - hi, cap)

    def angle(self, p):
        a, b, cx, cz = self.at(p[..., 1])[:4]
        return np.arctan2((p[..., 0] - cx) / a, (p[..., 2] - cz) / b)


# --- Meshing ---------------------------------------------------------------------------------------

def mesh(fn, lo, hi, step, coarse=5):
    """Surface of fn(p) = 0 inside a box, as points and quads.

    A coarse pass finds the blocks the surface can pass through; only those are sampled finely.
    """
    import openvdb as vdb

    lo = np.array(lo, dtype=F)
    n = np.ceil((np.array(hi) - lo) / step / coarse).astype(int) * coarse + 1
    band = step * 3
    cn = (n - 1) // coarse
    big = step * coarse
    ax = [(lo[i] + (np.arange(cn[i]) + 0.5) * big).astype(F) for i in range(3)]
    cd = fn(np.stack(np.meshgrid(*ax, indexing="ij"), axis=-1))
    live = np.abs(cd) < big * 0.95 + 0.004
    out = np.repeat(np.repeat(np.repeat(np.where(cd < 0, -band, band).astype(F), coarse, 0), coarse, 1), coarse, 2)
    out = np.pad(out, ((0, 1), (0, 1), (0, 1)), mode="edge")
    cells = np.argwhere(live)
    off = np.stack(np.meshgrid(*[np.arange(coarse)] * 3, indexing="ij"), axis=-1).reshape(-1, 3)
    for i in range(0, len(cells), 2500):
        ijk = (cells[i:i + 2500, None, :] * coarse + off[None]).reshape(-1, 3)
        d = fn((lo + ijk * step).astype(F))
        out[ijk[:, 0], ijk[:, 1], ijk[:, 2]] = np.clip(d, -band, band)
    for k in range(3):
        for e in (0, -1):
            s = [slice(None)] * 3
            s[k] = e
            out[tuple(s)] = band
    grid = vdb.FloatGrid(band)
    grid.copyFromArray(out)
    pts, quads = grid.convertToQuads(0.0)
    return pts.astype(np.float64) * step + lo, quads


def ik(root, target, l1, l2, pole):
    """Middle joint of a two-bone limb, bent towards `pole`."""
    root, target, pole = (np.array(v, dtype=float) for v in (root, target, pole))
    d = target - root
    L = min(np.linalg.norm(d), (l1 + l2) * 0.999)
    u = d / np.linalg.norm(d)
    target = root + u * L
    a = (l1 * l1 - l2 * l2 + L * L) / (2 * L)
    h = np.sqrt(max(l1 * l1 - a * a, 0))
    w = pole - (pole @ u) * u
    w = w / np.linalg.norm(w)
    return tuple(root + u * a + w * h), tuple(target)
