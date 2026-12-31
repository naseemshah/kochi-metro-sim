# SPDX-License-Identifier: GPL-3.0-or-later
"""Arms and hands for close-ups. Each limb is one tube swept along a curve, so no joint can bulge."""
import numpy as np
from sculpt import V, noise, smin, smax, sphere, ellipsoid, cone

F = np.float32
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)


def spline(pts, n, tau=.5):
    """Centripetal Catmull-Rom through pts, with the t of every sample (0 at the first point, 1 per point)."""
    P = np.array(pts, float); P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []; ts = []
    for i in range(len(P) - 3):
        a, b, c, d = P[i:i + 4]; k = [0]
        for u, v in ((a, b), (b, c), (c, d)): k.append(k[-1] + max(np.linalg.norm(v - u), 1e-6) ** tau)
        for t in np.linspace(0, 1, n, endpoint=i == len(P) - 4):
            x = k[1] + t * (k[2] - k[1]); L = lambda p, q, m, o: ((m - x) * p + (x - o) * q) / (m - o)
            A1, A2, A3 = L(a, b, k[1], k[0]), L(b, c, k[2], k[1]), L(c, d, k[3], k[2])
            B1, B2 = L(A1, A2, k[2], k[0]), L(A2, A3, k[3], k[1]); out.append(L(B1, B2, k[2], k[1])); ts.append(i + t)
    return np.array(out), np.array(ts)


def tube(p, C, ra, rb, A):
    """Swept ellipse: centres C, half-widths ra along A and rb across it. Radii are read at the nearest
    point of the curve, never added together where two pieces meet."""
    sh = p.shape[:-1]; q = p.reshape(-1, 3); best = np.full(len(q), 9., F); out = np.full(len(q), 9., F)
    for i in range(len(C) - 1):
        a, b = C[i].astype(F), C[i + 1].astype(F); ab = b - a; L2 = float(ab @ ab)
        h = np.clip((q - a) @ ab / L2, 0, 1); d = q - a - h[:, None] * ab; e = np.einsum("ij,ij->i", d, d)
        m = e < best
        if not m.any(): continue
        best[m] = e[m]; hm = h[m]; dm = d[m]
        ax = (A[i] + (A[i + 1] - A[i]) * hm[:, None]).astype(F); ax -= (ax @ ab / L2)[:, None] * ab; ax /= np.linalg.norm(ax, axis=1, keepdims=True)
        u = np.einsum("ij,ij->i", dm, ax); w2 = np.maximum(e[m] - u * u, 0)
        x, y = ra[i] + (ra[i + 1] - ra[i]) * hm, rb[i] + (rb[i + 1] - rb[i]) * hm
        k0 = np.sqrt(u * u / (x * x) + w2 / (y * y)); k1 = np.sqrt(u * u / x ** 4 + w2 / y ** 4) + 1e-6
        out[m] = np.where(k0 < .05, -np.minimum(x, y), k0 * (k0 - 1) / k1)
    return out.reshape(sh)


# Hand poses: direction the hand points, palm normal, thumb-side sign, and flex of each finger joint in degrees
#                 per finger (index to little): knuckle, middle joint, end joint, sideways spread
class Limb:
    def __init__(self, sh, el, wr, hand, palm, s, r=.84, flex=((22, 28, 14),) * 4, spread=(5, 1, -3, -8), thumb=(38, 22, 16, 14), k=.90):
        self.r, self.k, self.s = r, k, s
        sh, el, wr = (np.array(v, float) for v in (sh, el, wr)); d = unit(hand); n = np.array(palm, float); n = unit(n - (n @ d) * d)
        side = np.cross(n, d) * s; self.d, self.n, self.side, self.wr = d, n, side, wr
        f = unit(wr - el); u = unit(el - sh)
        # Shoulder, elbow (rounded), wrist and on through the palm: one curve
        pts = [sh, sh + u * .13, el - u * .042, el + (f - u) * .004, el + f * .046, el + f * .125, wr - f * .035, wr + d * .012 * k, wr + d * .050 * k, wr + d * .088 * k]
        self.C, t = spline(pts, 14)
        ra = np.array([.047 * r, .042 * r, .0365 * r, .0370 * r, .0405 * r, .0385 * r, .0300 * r, .0262 * k, .0345 * k, .0375 * k])
        rb = np.array([.047 * r, .041 * r, .0360 * r, .0345 * r, .0365 * r, .0330 * r, .0235 * r, .0178 * k, .0148 * k, .0112 * k])
        x = np.arange(len(pts)); fine = lambda y: np.convolve(np.pad(np.interp(t, x, y), 4, mode="edge"), np.array([1, 2, 3, 4, 5, 4, 3, 2, 1]) / 25, "valid")
        self.ra, self.rb = fine(ra), fine(rb)
        # The section turns from the elbow's axis to the palm's
        hinge = np.cross(u, f); hinge = unit(hinge) if np.linalg.norm(hinge) > 1e-3 else side
        if hinge @ side < 0: hinge = -hinge
        w = np.clip((t - 3.5) / 3.5, 0, 1)[:, None]; w = w * w * (3 - 2 * w); self.A = hinge * (1 - w) + side * w
        self.tip = el - unit(f - u) * .030 * r                  # point of the elbow
        self.fingers = []; self.nails = []; self.creases = []; self.knuckles = []
        for i, (Ls, rad) in enumerate((((.041, .024, .021), .0088), ((.045, .028, .022), .0090), ((.042, .026, .022), .0086), ((.033, .019, .019), .0076))):
            off = (.0268 - i * .0178) * k; back = (.0885 - (.003, 0, .004, .0115)[i]) * k
            b = wr + d * back + side * off - n * (.0012 if i in (1, 2) else 0)
            a = 0; sp = np.radians(spread[i]); base = d * np.cos(sp) + side * np.sin(sp); P = [b - d * .020 * k, b]; dirs = []
            for L, g in zip(Ls, flex[i]):
                a += np.radians(g); q = base * np.cos(a) + n * np.sin(a); P.append(P[-1] + q * L * k); dirs.append((q, -base * np.sin(a) + n * np.cos(a)))
            self.finger(P, dirs, rad * k, base, side)
            self.knuckles.append(b - n * .0065 * k)
        T = thumb; b = wr + d * .020 * k + side * .017 * k + n * .004 * k
        a0, a1, a2, inw = (np.radians(v) for v in T)
        q0 = unit((d * np.cos(a0) + side * np.sin(a0)) * np.cos(inw) + n * np.sin(inw)); q1 = unit(q0 + d * np.tan(a1) * .6); q2 = unit(q1 + d * np.tan(a2) * .6 + n * .10)
        P = [b, b + q0 * .043 * k, b + q0 * .043 * k + q1 * .031 * k, b + q0 * .043 * k + q1 * .031 * k + q2 * .026 * k]
        self.ball = (b + q0 * .018 * k, unit(q0))
        nn = unit(np.cross(q2, unit(np.cross(q2, -n * .55 + side * .85))) * -1)
        C, t = spline(P, 9); x = np.arange(4); r0 = np.interp(t, [0, .5, 1, 1.5, 2, 2.6, 3], np.array([.0150, .0142, .0112, .0100, .0098, .0100, .0074]) * k)
        self.fingers.append((C, r0, r0 * .92, np.repeat(np.cross(q2, nn)[None], len(C), 0)))
        self.nails.append((P[3] - q2 * .0035 * k + nn * .0079 * k, q2, nn, .0068 * k, .0085 * k))
        self.creases.append((P[2], q1, nn))

    def finger(self, P, dirs, r, base, side):
        k = self.k; C, t = spline(P, 8)
        # Slim shafts, slightly fuller joints, a rounded pad at the end
        r0 = np.interp(t, [0, 1, 1.5, 2, 2.5, 3, 3.55, 4], np.array([1.02, 1.04, .95, .965, .875, .87, .84, .66])) * r
        self.fingers.append((C, r0, r0 * .95, np.repeat(side[None], len(C), 0)))
        q, m = dirs[2]; self.nails.append((P[4] - q * .0030 * k - m * r * .70, q, -m, r * .66, .0075 * k))
        for j in (0, 1): self.creases.append((P[2 + j], unit(dirs[j][0] + dirs[j + 1][0]), -unit(dirs[j][1] + dirs[j + 1][1])))

    def near_hand(self, p): return np.linalg.norm(p - V(*(self.wr + self.d * .10 * self.k)), axis=-1) < .17

    def sdf(self, p):
        d = tube(p, self.C, self.ra, self.rb, self.A)
        d = smin(d, sphere(p, self.tip, .0135 * self.r), .030)
        h = self.near_hand(p)
        if h.any(): d[h] = self.hand(p[h], d[h])
        return d

    def hand(self, p, d):
        k = self.k; wr, dd, n, side = self.wr, self.d, self.n, self.side
        R = lambda a, b, c: np.stack([a, b, c], 1).astype(F)
        # Ball of the thumb, heel of the hand, the small bone on the outer wrist
        b, q = self.ball; w = unit(np.cross(q, n)); d = smin(d, ellipsoid(p, b, (.0135 * k, .029 * k, .0125 * k), R(w, q, np.cross(w, q))), .014)
        d = smin(d, ellipsoid(p, wr + dd * .036 * k - side * .019 * k + n * .004 * k, (.0135 * k, .030 * k, .0115 * k), R(side, dd, n)), .012)
        d = smin(d, sphere(p, wr - dd * .010 - side * .0165 * k - n * .0070 * k, .0062 * k), .016)
        for c in self.knuckles: d = smin(d, sphere(p, c, .0062 * k), .010)
        fs = [tube(p, *f) for f in self.fingers]
        # Fingers join the palm in soft webs, but never melt into each other
        lo = np.minimum.reduce(fs[:4]); d = smin(d, lo, .0065); d = smin(d, fs[4], .009)
        q = p - V(*wr); al = q @ V(*dd); ac = q @ V(*side); up = -(q @ V(*n))
        top = np.clip(up / .006, 0, 1)
        for i in range(4):                                              # tendons on the back of the hand
            x = (.0268 - i * .0178) * k * np.clip(al / (.088 * k), .25, 1.05)
            d = d - .00075 * top * np.exp(-((ac - x) / .0028) ** 2) * np.exp(-((al - .058 * k) / .026) ** 2)
        for c, t, m in self.creases:                                    # folds over the finger joints
            e = p - V(*c); a = e @ V(*t); g = np.exp(-(np.einsum("...i,...i->...", e, e)) / .0085 ** 2) * np.clip((e @ V(*m)) / .003, 0, 1)
            d = d + .00038 * g * np.maximum.reduce([np.exp(-((a - x) / .00075) ** 2) for x in (-.0026, 0, .0026)])
        return d

    def plate(self, i):
        """One nail: a thin curved shell with a rounded free edge, for a mesh of its own."""
        c, q, m, w, L = self.nails[i]; s_ = unit(np.cross(q, m)); c = c - q * .0026 * self.k
        def f(p):
            e = p - V(*c); x, y, z = e @ V(*s_), e @ V(*q), e @ V(*m)
            bed = (np.abs(x / w) ** 2.4 + np.abs(y / (L * .66)) ** 3.0) ** (1 / 2.7)
            return smax((bed - 1) * w * .8, np.abs(z - .0009 + x * x * 40 + np.maximum(y, 0) ** 2 * 14) - .0008, .0005)
        return f, c

    def paint(self, p, skin):
        s = np.array(skin, F); c = s * (1 + .05 * noise(p, 45, 2) + .035 * noise(p, 170, 3) + .04 * noise(p, 600, 4))[..., None]
        def blend(m, col):
            nonlocal c; m = np.clip(m, 0, 1)[..., None]; c = c * (1 - m) + np.array(col, F) * m
        q = p - V(*self.wr); al = q @ V(*self.d); pal = q @ V(*self.n)
        blend(np.clip((al - .01) / .03, 0, 1) * np.clip((pal - .003) / .009, 0, 1) * .55, s * np.array([1.45, 1.28, 1.22]))     # palms are lighter
        for co, t, m in self.creases:
            e = p - V(*co); blend(.34 * np.exp(-np.einsum("...i,...i->...", e, e) / .0075 ** 2) * np.clip((e @ V(*m)) / .004, 0, 1), s * np.array([.60, .52, .50]))
        for co in self.knuckles: blend(.26 * np.exp(-(sphere(p, co, 0) / .0085) ** 2), s * np.array([.72, .60, .57]))
        blend(.30 * np.exp(-(sphere(p, self.tip, 0) / .020) ** 2), s * np.array([.68, .58, .56]))
        return np.clip(c, 0, 1)
