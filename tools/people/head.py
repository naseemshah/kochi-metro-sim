# SPDX-License-Identifier: GPL-3.0-or-later
"""Heads: skull, features, hair and the paint that goes on them. Origin is between the ears."""
import numpy as np
from sculpt import V, box, chain, cone, ellipsoid, noise, rot_x, rot_y, rot_z, smax, smin, sphere

EYE = (0.0315, 0.006, 0.0705)
EYE_R = 0.0128


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Head:
    def __init__(self, female=False, age=0.3, jaw=1.0, nose=1.0, wide=1.0, lips=1.0, full=0.0, hair="short",
                 beard=0.0, moustache=0.0, skin=(0.42, 0.24, 0.145), hair_col=(0.012, 0.009, 0.008), bindi=None,
                 glasses=False, seed=1):
        self.__dict__.update(locals())
        # What makes one face differ from the next: lower face, jaw width, brow width, eye slant, and a little
        # unevenness between the two sides
        self.own = np.random.default_rng(seed * 101 + 3).uniform(-1, 1, 6).astype(np.float32)

    def local(self, p):
        """Bends space a little, the same for shape and paint, so features stay under their colour."""
        a, b, c, d, e, f = self.own
        x, y, z = p[..., 0], p[..., 1], p[..., 2]
        front = smooth(0.0, 0.06, z)
        low, high = smooth(0.0, -0.07, y), smooth(0.01, 0.06, y)
        x2 = x * (1 - 0.045 * b * low - 0.03 * c * high) + front * 0.0011 * e * np.sin(y * 38 + f)
        y2 = y * (1 - 0.05 * a * low) - front * (np.abs(x) - 0.03) * 0.045 * d + front * x * 0.018 * f
        return np.stack([x2, y2, z], -1).astype(np.float32)

    # Mirror to one side; the face is near enough symmetrical at this scale
    def face(self, p):
        jw = self.jaw * (0.93 if self.female else 1.0)
        nz = self.nose * (0.88 if self.female else 1.0)
        q = self.local(p)
        q[..., 0] = np.abs(q[..., 0]) / self.wide
        d = ellipsoid(q, (0, 0.036, -0.014), (0.0735, 0.083, 0.094))
        d = smin(d, ellipsoid(q, (0, -0.022, 0.018), (0.0585 + self.full * 0.006, 0.074, 0.063)), 0.035)
        d = smin(d, chain(q, [(0.052 * jw, -0.03, -0.012), (0.045 * jw, -0.062, 0.012), (0.012, -0.091, 0.058)],
                          [0.013, 0.0145, 0.015], 0.02), 0.034)
        d = smin(d, ellipsoid(q, (0, -0.0905, 0.062), (0.018 * jw, 0.014, 0.017)), 0.018)
        d = smin(d, ellipsoid(q, (0.041, -0.014, 0.052), (0.021 + self.full * 0.006, 0.02, 0.021)), 0.022)
        # The soft of the cheek, between cheekbone and jaw
        d = smin(d, ellipsoid(q, (0.031, -0.046, 0.044), (0.0215 + self.full * 0.006, 0.030, 0.0245)), 0.026)
        # Brow, sockets, eyeballs and lids
        d = smin(d, cone(q, (0.008, 0.0245, 0.0805), (0.043, 0.0265, 0.064), 0.0085, 0.0075),
                 0.012 if self.female else 0.016)
        ex, ey, ez = EYE
        d = smax(d, -ellipsoid(q, (ex, ey + 0.001, ez + 0.0205), (0.0185, 0.0115, 0.0145)), 0.0115)
        ball = sphere(q, EYE, EYE_R)
        lid = sphere(q, EYE, EYE_R + 0.0017)
        e = q - V(*EYE)
        tilt = e[..., 0] * 0.12
        arch = 0.0042 - 26 * (e[..., 0]) ** 2 + tilt
        upper = smax(lid, arch - e[..., 1], 0.001)
        lower = smax(lid, e[..., 1] + 0.0040 - 14 * e[..., 0] ** 2 - tilt, 0.001)
        lids = np.minimum(upper, lower)
        d = smin(d, lids, 0.0045)
        d = np.minimum(d, ball)
        # Nose
        nb = 0.0875 if not self.female else 0.0845
        d = smin(d, chain(q, [(0, 0.017, nb - 0.004), (0, -0.006, nb + 0.0055), (0, -0.0245, nb + 0.0125 * nz)],
                          [0.0072, 0.0080, 0.0102 * nz], 0.008), 0.0125)
        d = smin(d, ellipsoid(q, (0.0112 * nz, -0.0285, 0.0885), (0.0078 * nz, 0.0070, 0.0100)), 0.0075)
        d = smax(d, -ellipsoid(q, (0.0062 * nz, -0.0345, 0.0925), (0.0034, 0.0042, 0.0052)), 0.002)
        # Mouth
        d = smin(d, ellipsoid(q, (0, -0.0535, 0.0685), (0.027, 0.0185, 0.0185)), 0.012)
        L = self.lips
        d = smin(d, chain(q, [(0.0235, -0.0548, 0.0755), (0.012, -0.0518, 0.0845), (0.0035, -0.0506, 0.0885),
                              (0, -0.0514, 0.0880)], [0.0012, 0.0036 * L, 0.0038 * L, 0.0036 * L], 0.002), 0.0032)
        d = smin(d, chain(q, [(0.0215, -0.0565, 0.0755), (0.010, -0.0602, 0.0838), (0, -0.0608, 0.0862)],
                          [0.0014, 0.0042 * L, 0.0048 * L], 0.002), 0.0032)
        d = smax(d, -chain(q, [(0.0265, -0.0545, 0.0785), (0.012, -0.0558, 0.0895), (0, -0.0560, 0.0935)],
                           [0.0008, 0.0011, 0.0011], 0.001), 0.0022)
        d = smax(d, -cone(q, (0, -0.0375, 0.0915), (0, -0.0465, 0.0925), 0.0018, 0.0024), 0.005)
        # Fold from nose to mouth deepens with age
        d = d + 0.0016 * (0.3 + self.age) * np.exp(-(cone(q, (0.018, -0.03, 0.08), (0.031, -0.054, 0.068), 0, 0) / 0.0032) ** 2)
        # Ear
        r = rot_y(0.42) @ rot_x(-0.16)
        c = (0.0755, -0.002, -0.006)
        ear = ellipsoid(q, c, (0.0065, 0.0305, 0.0175), r)
        ear = smax(ear, -ellipsoid(q, (0.0815, 0.001, -0.003), (0.0065, 0.0205, 0.0098), r), 0.004)
        ear = smin(ear, sphere(q, (0.0748, -0.026, -0.0015), 0.0062), 0.006)
        ear = smin(ear, cone(q, (0.0775, -0.013, 0.004), (0.0785, 0.010, -0.0005), 0.0022, 0.0022), 0.003)
        return smin(d, ear, 0.005) * 0.9

    def neck(self, p, base, r=0.056):
        """`base` is the foot of the neck in head space."""
        f = 0.80 if self.female else 0.96
        d = cone(p, (0, -0.045, -0.024), base, 0.0505 * f, r * f)
        for s in (-1, 1):
            d = smin(d, cone(p, (s * 0.05 * f, -0.03, -0.018), (s * 0.012, base[1] - 0.004, base[2] + 0.044), 0.009, 0.0085),
                     0.022)
        if not self.female:
            d = smin(d, sphere(p, (0, -0.108, 0.028), 0.009), 0.02)
        return d

    def hairline(self, p):
        """Positive where scalp hair grows."""
        return self.hairline_smooth(p) + noise(p, 95, self.seed + 5) * 0.0032 + noise(
            np.stack([p[..., 0], p[..., 1] * 0.25, p[..., 2]], -1), 640, 5) * 0.0026

    def hairline_smooth(self, p):
        th = np.abs(np.arctan2(p[..., 0], p[..., 2] + 0.01))
        xs = np.array([0, 0.45, 0.8, 1.05, 1.3, 1.5, 1.72, 2.1, 2.6, 3.15])
        if self.female:
            ys = np.array([0.069, 0.066, 0.052, 0.030, 0.010, -0.006, 0.010, -0.045, -0.075, -0.082])
        else:
            rec = 0.012 * self.age
            ys = np.array([0.066 + rec, 0.068 + rec * 2, 0.056 + rec, 0.028, 0.002, -0.018, 0.008, -0.034, -0.062, -0.070])
        return p[..., 1] - np.interp(th, xs, ys)

    def hair_sdf(self, p):
        if self.hair == "bald":
            return np.full(p.shape[:-1], 1.0, dtype=np.float32)
        f = p.copy()
        ax = np.abs(p[..., 0])
        cran = ellipsoid(p, (0, 0.036, -0.014), (0.0735 * self.wide, 0.083, 0.094))
        cran = smin(cran, ellipsoid(p, (0, -0.02, -0.032), (0.063, 0.06, 0.062)), 0.03)
        top = smooth(0.02, 0.1, p[..., 1])
        if self.female:
            thick = 0.0072 + 0.003 * top
            # Combed back from a centre parting
            streak = noise(np.stack([p[..., 0], p[..., 1] * 0.5, p[..., 2] * 0.12], -1), (420, 330, 330), 3) * 0.0013
            part = 0.0045 * np.exp(-(ax / 0.0032) ** 2) * smooth(-0.045, 0.02, p[..., 2])
        else:
            thick = 0.0045 + 0.0135 * top + 0.003 * noise(p, 38, self.seed) * top
            a = np.stack([p[..., 0] * 0.8 + p[..., 2] * 0.35, p[..., 1] * 0.6, p[..., 2] * 0.25 - p[..., 0] * 0.1], -1)
            streak = noise(a, (560, 420, 460), 3) * (0.0009 + 0.0011 * top)
            part = 0.0
        # The hair starts at nothing along its edge and thickens inwards, so it grows out of the skin
        edge = self.hairline(p)
        grow = np.clip((self.hairline_smooth(p) + 0.003) / (0.055 if self.female else 0.036), 0, 1)
        grow = np.sqrt(grow) * (1.25 - 0.25 * grow) if not self.female else grow ** 0.7
        d = cran + 0.0016 - (thick + 0.0016) * grow - streak * (0.35 + 0.65 * grow) + part
        d = smax(d, -edge * 0.8 - 0.0016, 0.003)
        if self.hair == "bun":
            tw = noise(np.stack([np.arctan2(p[..., 0], p[..., 1] - 0.01) * 0.02, p[..., 2], p[..., 1] * 0.1], -1), 330, 4) * 0.0016
            d = smin(d, ellipsoid(p, (0, 0.004, -0.128), (0.04, 0.036, 0.03)) - tw, 0.012)
        if self.hair in ("braid", "long"):
            n = 11
            pts = [(0.0, -0.03 - i * 0.034, -0.098 - 0.012 * np.sin(i * 0.3) - (0.0 if i < 2 else 0.012)) for i in range(n)]
            if self.hair == "braid":
                y = p[..., 1]
                bump = 0.0042 * np.abs(np.sin(y * 92 + np.sign(p[..., 0]) * 0.8)) + noise(p, 260, 8) * 0.0008
                d = smin(d, chain(p, pts, [0.027 - i * 0.0013 for i in range(n)], 0.01, ((0, 0, 1), 0.72)) - bump, 0.014)
            else:
                st = noise(np.stack([p[..., 0], p[..., 1] * 0.06, p[..., 2]], -1), 330, 8) * 0.0022
                pts = [(0.0, 0.0 - i * 0.026, -0.082 - (0.016 if i > 3 else i * 0.005)) for i in range(n)]
                d = smin(d, chain(p, pts, [0.06, 0.064, 0.067, 0.068, 0.068, 0.066, 0.063, 0.058, 0.05, 0.04, 0.028], 0.02,
                                  ((0, 0, 1), 0.45)) - st, 0.018)
        return d

    def beard_mask(self, p):
        """0..1 cover of facial hair."""
        ax = np.abs(p[..., 0])
        y, z = p[..., 1], p[..., 2]
        lip = np.exp(-((y + 0.0445) / 0.0052) ** 2) * smooth(0.031, 0.022, ax) * smooth(0.066, 0.078, z)
        lip = lip * (1 - 0.5 * np.exp(-(ax / 0.002) ** 2))
        low = smooth(-0.020, -0.045, y + ax * 0.25 - 0.012) * smooth(-0.022, 0.006, z)
        mouth = smooth(0.0085, 0.0125, np.sqrt((ax * 0.42) ** 2 + (y + 0.0555) ** 2))
        side = smooth(0.047, 0.058, ax) * smooth(0.012, -0.004, y) * smooth(-0.012, 0.004, z) * smooth(0.05, 0.036, z)
        jaw = np.maximum(low * mouth, side)
        return np.clip(lip * self.moustache, 0, 1), np.clip(jaw * self.beard, 0, 1)

    def skin_colour(self, p):
        """Paint for a point on the face, in linear colour."""
        s = np.array(self.skin, dtype=np.float32)
        q = self.local(p)
        q[..., 0] = np.abs(q[..., 0]) / self.wide
        x, y, z = q[..., 0], q[..., 1], q[..., 2]
        c = np.broadcast_to(s, p.shape).copy()
        mott = 1 + 0.07 * noise(p, 55, 2) + 0.05 * noise(p, 190, 3) + 0.05 * noise(p, 620, 4)
        c *= mott[..., None]

        def blend(mask, col, k=1.0):
            nonlocal c
            m = np.clip(mask * k, 0, 1)[..., None]
            c = c * (1 - m) + np.array(col, dtype=np.float32) * m

        warm = s * np.array([1.16, 0.88, 0.82])
        for ctr, r in (((0.042, -0.022, 0.06), 0.022), ((0, -0.025, 0.1), 0.014), ((0.079, -0.004, -0.004), 0.024)):
            blend(np.exp(-(sphere(q, ctr, 0) / r) ** 2), warm, 0.6)
        # Darker skin round the eyes and mouth
        blend(np.exp(-(((x - 0.031) / 0.021) ** 2 + ((y - 0.002) / 0.013) ** 2)) * smooth(0.04, 0.06, z), s * 0.62, 0.62)
        blend(np.exp(-((x / 0.034) ** 2 + ((y + 0.056) / 0.017) ** 2)) * smooth(0.05, 0.07, z), s * 0.78, 0.4)
        # Lips
        upper = chain(q, [(0.0235, -0.0548, 0.0755), (0.012, -0.0518, 0.0845), (0.0035, -0.0506, 0.0885), (0, -0.0514, 0.088)],
                      [0.0010, 0.0036, 0.0038, 0.0036], 0.002)
        lower = chain(q, [(0.0215, -0.0565, 0.0755), (0.010, -0.0602, 0.0838), (0, -0.0608, 0.0862)], [0.0012, 0.0042, 0.0048], 0.002)
        lip = np.minimum(upper, lower)
        lipc = (s * np.array([0.98, 0.56, 0.60])) if not self.female else (s * 0.45 + np.array([0.16, 0.018, 0.022]))
        blend(smooth(0.0011, -0.0004, lip), lipc, 0.85)
        blend(np.exp(-((y + 0.0556 + 0.0006 * np.cos(x * 200)) / 0.0010) ** 2) * smooth(0.026, 0.021, x) * smooth(0.07, 0.076, z), s * 0.12, 0.9)
        # Eyes
        e = q - np.array(EYE, dtype=np.float32)
        rad = np.linalg.norm(e, axis=-1)
        on = smooth(EYE_R + 0.0008, EYE_R + 0.0003, rad)
        look = np.sqrt(e[..., 0] ** 2 + (e[..., 1] + 0.0003) ** 2)
        blend(on, (0.52, 0.48, 0.44))
        blend(on * smooth(0.0062, 0.0056, look), (0.045, 0.018, 0.008))
        blend(on * smooth(0.0028, 0.0023, look), (0.002, 0.002, 0.002))
        blend(on * smooth(0.0011, 0.0006, np.sqrt((p[..., 0] - np.sign(p[..., 0]) * EYE[0] - 0.0018) ** 2 + (e[..., 1] - 0.0022) ** 2)),
              (0.9, 0.9, 0.9))
        # Lash line along the lid edges
        arch = 0.0042 - 26 * e[..., 0] ** 2 + e[..., 0] * 0.12
        lash = np.exp(-((e[..., 1] - arch) / (0.0012 if self.female else 0.0008)) ** 2) * smooth(0.0125, 0.0105, np.abs(e[..., 0]))
        near = smooth(EYE_R + 0.004, EYE_R + 0.0015, rad)
        blend(lash * near, (0.004, 0.003, 0.003), 0.95)
        low = np.exp(-((e[..., 1] + 0.004 - 14 * e[..., 0] ** 2 - e[..., 0] * 0.12) / 0.0007) ** 2) * smooth(0.0125, 0.010, np.abs(e[..., 0]))
        blend(low * near, s * 0.2, 0.7 if self.female else 0.4)
        # Eyebrows, drawn as short hairs
        hy = 0.0262 + 0.006 * np.sin(np.clip((x - 0.010) / 0.038, 0, 1) * 2.3) - 0.0015
        th = (0.0030 if self.female else 0.0044) * (1 - 0.65 * np.clip((x - 0.022) / 0.028, 0, 1))
        hairs = 0.72 + 0.5 * noise(np.stack([x - y * 0.8, y * 0.3, z * 0.2], -1), 900, 6)
        brow = np.exp(-((y - hy) / th) ** 2) * smooth(0.0085, 0.013, x) * smooth(0.051, 0.044, x) * smooth(0.03, 0.05, z)
        blend(brow * (hairs + 0.25), self.hair_col, 1.25)
        # Facial hair
        st = 0.6 + 0.6 * noise(np.stack([p[..., 0], p[..., 1] * 0.35, p[..., 2]], -1), 800, 7)
        lipm, jawm = self.beard_mask(p)
        blend(lipm * np.clip(st + 0.5, 0, 1), self.hair_col, 1.35)
        blend(jawm * np.clip(st, 0, 1), self.hair_col)
        # Shadow of hair at the hairline
        if self.hair != "bald":
            edge = self.hairline(p)
            strand = noise(np.stack([p[..., 0], p[..., 1] * 0.2, p[..., 2] * 0.5], -1), 900, 12)
            blend(smooth(-0.0075, 0.0025, edge + strand * 0.004), self.hair_col, 0.95)
        if self.bindi is not None:
            blend(smooth(0.0036, 0.0030, sphere(p, (0, 0.0315, 0.0885), 0)) + smooth(0.0036, 0.003, np.sqrt(p[..., 0] ** 2 + (y - 0.0315) ** 2)) * smooth(0.07, 0.08, z), self.bindi)
        return np.clip(c, 0, 1)

    def hair_colour(self, p):
        c = np.array(self.hair_col, dtype=np.float32)
        n = noise(np.stack([p[..., 0], p[..., 1] * 0.25, p[..., 2] * 0.25], -1), 420, 9)
        grey = np.clip(self.age - 0.55, 0, 1) * 1.6
        w = np.clip(noise(np.stack([p[..., 0], p[..., 1] * 0.15, p[..., 2] * 0.15], -1), 700, 11) * 0.5 + grey, 0, 1) * grey
        out = c * (1.25 + 0.8 * n)[..., None]
        return np.clip(out * (1 - w[..., None]) + np.array([0.30, 0.29, 0.28]) * w[..., None], 0, 1)
