# SPDX-License-Identifier: GPL-3.0-or-later
"""Latha, the senior train operator of the onboarding story: sculpted, groomed and lit for stills.

    Blender -b --python latha.py -- <out.png> <shot> [draft]
"""
import os, sys
import bpy
import numpy as np
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import head as HD
from head import Head, smooth, EYE_R
EYE = HD.EYE = (0.0312, 0.0055, 0.0680)
from figure import Figure, lin
from arms import Limb
from sculpt import ik, V, box, chain, cone, ellipsoid, noise, mesh, rot_x, rot_y, smax, smin, sphere
from cast import parts, G, TOP, LEGS, cloth, flat, feet

OUT, SHOT = sys.argv[sys.argv.index("--") + 1:][:2]
DRAFT = "draft" in sys.argv
RNG = np.random.default_rng(11)
SKIN = (0.335, 0.178, 0.104)


class Face(Head):
    """The crowd's head, reworked for a portrait: fuller lids and lips, softer jaw, a small smile."""
    def __init__(self, **k):
        super().__init__(True, **k)
        self.own = np.zeros(6, np.float32)
    smile = 1.0

    def local(self, p):
        # The smile lifts the corners of the mouth and pushes the cheeks up
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
        side = np.tanh(p[..., 0] * 60); y = y + side * .00045 * smooth(.02, .06, z) * np.sin(y * 45 + .6)
        w = (1 + .16 * side) * np.exp(-((x - 0.027) / 0.013) ** 2 - ((y + 0.053) / 0.015) ** 2) * smooth(0.04, 0.07, z)
        return np.stack([p[..., 0] * (1 - 0.055 * self.smile * w), y - 0.0050 * self.smile * w, z], -1).astype(np.float32)

    def lids(self, x):
        return 0.0047 - 24 * x ** 2 + x * 0.13 + 160 * x ** 3, -0.0043 + 16 * x ** 2 + x * 0.11

    def lip_fields(self, q, r=0.0):
        hi = chain(q, [(0.0232, -0.0540, 0.0705), (0.0125, -0.0516, 0.0782), (0.0042, -0.0500, 0.0808), (0, -0.0509, 0.0806)],
                   [0.0009 + r, 0.0029 + r, 0.0036 + r, 0.0035 + r], 0.0028)
        lo = chain(q, [(0.0222, -0.0554, 0.0703), (0.0115, -0.0600, 0.0772), (0, -0.0614, 0.0796)],
                   [0.0010 + r, 0.0039 + r, 0.0049 + r], 0.003)
        return hi, lo

    def face(self, p):
        q = self.local(p)
        a = np.abs(q[..., 0]); q[..., 0] = np.sqrt(a * a + 0.0016 ** 2) - 0.0004
        x, y, z = q[..., 0], q[..., 1], q[..., 2]
        d = ellipsoid(q, (0, 0.036, -0.014), (0.0720, 0.082, 0.092))
        d = smin(d, ellipsoid(q, (0, 0.034, 0.020), (0.0535, 0.052, 0.0625)), 0.030)          # forehead
        d = smin(d, ellipsoid(q, (0, -0.022, 0.016), (0.0480, 0.066, 0.060)), 0.034)          # middle face
        d = smin(d, chain(q, [(0.0490, -0.022, -0.012), (0.0365, -0.052, 0.008), (0.0215, -0.077, 0.036), (0.0085, -0.0870, 0.0535)],
                          [0.012, 0.0125, 0.0130, 0.0130], 0.016), 0.030)                      # jaw line
        d = smin(d, ellipsoid(q, (0, -0.0870, 0.0625), (0.0165, 0.0135, 0.0140)), 0.024)       # chin
        d = smin(d, ellipsoid(q, (0.0445, -0.0100, 0.0440), (0.0190, 0.0150, 0.0195)), 0.022)  # cheekbone
        d = smin(d, ellipsoid(q, (0.0310, -0.0290, 0.0555), (0.0190, 0.0190, 0.0165)), 0.022)  # cheek
        d = smin(d, ellipsoid(q, (0.0220, -0.0500, 0.0445), (0.0185, 0.0270, 0.0200)), 0.028)
        d = smin(d, cone(q, (0.009, 0.0250, 0.0785), (0.041, 0.0270, 0.0610), 0.0078, 0.0070), 0.020)   # brow
        ex, ey, ez = EYE
        d = smax(d, -ellipsoid(q, (ex, ey + 0.0005, ez + 0.0215), (0.0190, 0.0125, 0.0140)), 0.0110)
        e = q - V(*EYE); n = np.linalg.norm(e, axis=-1)
        lid = n - (EYE_R + 0.0025)
        up, dn = self.lids(e[..., 0])
        upper = smax(lid - 0.0004, up - e[..., 1], 0.0010)
        lower = smax(lid, e[..., 1] - dn, 0.0010)
        d = smin(d, np.minimum(upper, lower), 0.0046)
        fold = np.abs(e[..., 1] - up - 0.0036) + 0.8 * np.maximum(0, np.abs(e[..., 0]) - 0.0115)
        d = d + 0.0011 * np.exp(-(fold / 0.0011) ** 2) * smooth(EYE_R + 0.010, EYE_R + 0.003, n)
        bag = np.abs(e[..., 1] - dn + 0.0052) + 0.6 * np.maximum(0, np.abs(e[..., 0]) - 0.009)   # soft fold under the eye, from smiling
        d = d + 0.00022 * np.exp(-(bag / 0.0014) ** 2) * smooth(EYE_R + 0.012, EYE_R + 0.003, n)
        # Nose: narrow bridge, soft round tip, wings that wrap the nostrils
        d = smin(d, chain(q, [(0, 0.0200, 0.0755), (0, 0.0060, 0.0790), (0, -0.0090, 0.0868), (0, -0.0205, 0.0940)],
                          [0.0048, 0.0045, 0.0049, 0.0060], 0.008), 0.0120)
        d = smin(d, sphere(q, (0, -0.0236, 0.0942), 0.0067), 0.0062)
        d = smin(d, ellipsoid(q, (0.0042, -0.0252, 0.0955), (0.0052, 0.0050, 0.0062)), 0.0050)
        d = smin(d, ellipsoid(q, (0.0108, -0.0270, 0.0838), (0.0052, 0.0060, 0.0086)), 0.0052)
        d = smin(d, cone(q, (0, -0.0300, 0.0930), (0, -0.0335, 0.0820), 0.0034, 0.0044), 0.0045)
        d = smax(d, -ellipsoid(q, (0.0066, -0.0342, 0.0895), (0.0033, 0.0042, 0.0056)), 0.0020)
        wing = np.linalg.norm((q - V(0.0162, -0.0250, 0.0795)) / V(1, 1.8, 1.4), axis=-1)
        d = d + 0.0010 * np.exp(-(wing / 0.0030) ** 2)
        # Mouth
        d = smin(d, ellipsoid(q, (0, -0.0530, 0.0615), (0.0270, 0.0200, 0.0180)), 0.016)
        hi, lo = self.lip_fields(q)
        d = smin(d, hi, 0.0032); d = smin(d, lo, 0.0032)
        d = smax(d, -chain(q, [(0.0250, -0.0540, 0.0730), (0.0125, -0.0556, 0.0828), (0, -0.0559, 0.0870)],
                           [0.0003, 0.0006, 0.0008], 0.001), 0.0034)
        d = d + 0.0011 * np.exp(-((x) / 0.0026) ** 2) * smooth(-0.0480, -0.0450, y) * smooth(-0.0350, -0.0385, y) * smooth(0.065, 0.075, z)
        d = d + 0.0010 * np.exp(-((y + 0.0715) / 0.0045) ** 2 - (x / 0.016) ** 2) * smooth(0.05, 0.07, z)
        corner = np.linalg.norm((q - V(0.0262, -0.0528, 0.0700)), axis=-1)
        d = d + 0.0011 * np.exp(-(corner / 0.0036) ** 2)
        crease = cone(q, (0.0185, -0.0300, 0.0800), (0.0300, -0.0500, 0.0690), 0, 0)
        d = d + 0.00075 * np.exp(-(crease / 0.0038) ** 2)
        # Ear: rim, bowl, inner ridge, tragus, lobe
        r = rot_y(0.13) @ rot_x(-0.16); ec = V(0.0718, -0.002, -0.006); l = (q - ec) @ r.astype(np.float32)
        ear = ellipsoid(l, (0, -.0010, 0), (0.0050, 0.0272, 0.0155))
        ear = smax(ear, -ellipsoid(l, (0.0052, 0.0025, 0.0005), (0.0052, 0.0225, 0.0112)), 0.0030)
        ear = smin(ear, chain(l, [(0.0015, 0.0150, 0.0035), (0.0022, 0.0060, -0.0050), (0.0018, -0.0080, -0.0055), (0.0010, -0.0150, 0.0010)], [0.0018, 0.0022, 0.0021, 0.0018], 0.003), 0.0030)
        ear = smin(ear, sphere(l, (0.0012, -0.0065, 0.0115), 0.0034), 0.004)
        ear = smin(ear, ellipsoid(l, (0.0004, -0.0255, 0.0030), (0.0042, 0.0070, 0.0060)), 0.005)
        d = smin(d, ear, 0.0045)
        return smax(d * 0.9, -(n - EYE_R - 0.0001), 0.0005)

    def skin_colour(self, p):
        # Lashes, brows and eyes are real here: paint skin only
        s = np.array(self.skin, np.float32)
        q = self.local(p); q[..., 0] = np.abs(q[..., 0])
        x, y, z = q[..., 0], q[..., 1], q[..., 2]
        c = np.broadcast_to(s, p.shape).copy()
        c *= (1 + 0.05 * noise(p, 45, 2) + 0.035 * noise(p, 170, 3) + 0.04 * noise(p, 600, 4))[..., None]

        def blend(m, col, k=1.0):
            nonlocal c
            m = np.clip(m * k, 0, 1)[..., None]
            c = c * (1 - m) + np.array(col, np.float32) * m
        sp = noise(p, 260, 8); blend(smooth(.62, .85, sp) * smooth(.03, .05, z), s * np.array([.66, .58, .55]), .20)
        for mx, my in ((.034, -.040), (-.041, -.018)):
            blend(smooth(.0011, .0006, np.hypot(p[..., 0] - mx, p[..., 1] - my)) * smooth(.03, .05, z), s * .16, .85)
        warm = s * np.array([1.12, 0.80, 0.74])
        for ctr, r, k in (((0.041, -0.020, 0.062), 0.020, .55), ((0, -0.027, 0.1), 0.013, .55), ((0.079, -0.004, -0.004), 0.024, .5), ((0, -0.09, 0.07), .014, .3)):
            blend(np.exp(-(sphere(q, ctr, 0) / r) ** 2), warm, k)
        blend(np.exp(-(((x - 0.031) / 0.019) ** 2 + ((y - 0.000) / 0.0125) ** 2)) * smooth(0.04, 0.06, z), s * np.array([.70, .60, .60]), 0.30)
        e = q - np.array(EYE, np.float32); rad = np.linalg.norm(e, axis=-1)
        up, dn = self.lids(e[..., 0])
        near = smooth(EYE_R + 0.0055, EYE_R + 0.0025, rad)
        blend(np.exp(-((e[..., 1] - up) / 0.0010) ** 2) * near * smooth(.0155, .012, np.abs(e[..., 0])), (0.010, 0.006, 0.005), .95)   # kajal
        blend(np.exp(-((e[..., 1] - dn) / 0.0007) ** 2) * near * smooth(.0150, .011, np.abs(e[..., 0])), (0.03, 0.014, 0.010), .75)
        blend(smooth(EYE_R + .0022, EYE_R + .0010, rad) * smooth(-.010, -.0125, e[..., 0]), (.42, .16, .13), .8)
        hi, lo = self.lip_fields(q)
        lip = np.minimum(hi, lo)
        blend(smooth(0.0010, -0.0007, lip), s * 0.52 + np.array([0.075, 0.004, 0.012]), 0.88)
        seam = -0.0560 + 0.0024 * np.clip(x / 0.0255, 0, 1) ** 2
        blend(np.exp(-((y - seam) / 0.0008) ** 2) * smooth(0.0265, 0.021, x) * smooth(0.060, 0.068, z), s * 0.26, 0.6)
        l_ = np.linalg.norm((q - V(.0775, -.002, -.006)) / V(.0060, .031, .021), axis=-1)
        blend(smooth(-0.005, 0.005, self.hairline(p)) * smooth(.95, 1.15, l_), (0.012, 0.008, 0.007), .96)
        if self.bindi is not None:
            pass
        return np.clip(c, 0, 1)

    def hairline(self, p):
        th = np.abs(np.arctan2(p[..., 0], p[..., 2] + 0.01))
        ys = np.interp(th, [0, .3, .6, .85, 1.05, 1.25, 1.42, 1.56, 1.75, 2.1, 2.6, 3.15], [.0715, .0690, .0600, .0460, .0300, .0120, -.006, -.002, .006, -.042, -.074, -.082])
        return p[..., 1] - ys + noise(p, 95, 5) * .0018 + noise(p, 330, 6) * .0012

    def hair_sdf(self, p):
        # Undercoat below the strands
        d = smin(ellipsoid(p, (0, 0.036, -0.014), (0.0720, 0.082, 0.092)), ellipsoid(p, (0, 0.034, 0.020), (0.0535, 0.052, 0.0625)), 0.030)
        d = smin(d, ellipsoid(p, (0, -0.02, -0.032), (0.063, 0.06, 0.062)), .03)
        return smax(d - 0.0016, 0.0085 - self.hairline(p), 0.003)


def B(p): return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


CLASP = {  # her left hand rests in front; the right one lies over its back
    1: dict(wr=(.062, .957, .172), pole=(1, -.25, -.45), hand=(-.62, -.78, .02), palm=(-.10, .06, -1), flex=((16, 24, 12), (20, 28, 14), (24, 32, 16), (28, 34, 16)), thumb=(30, 14, 8, 10)),
    -1: dict(wr=(-.074, .950, .200), pole=(-1, -.25, -.45), hand=(.80, -.60, .06), palm=(.04, -.10, -1), flex=((14, 26, 14), (17, 30, 16), (20, 34, 18), (24, 36, 18)), thumb=(34, 16, 10, 6))}
LAP = {s: dict(wr=(s * .10, 1.03, .235), pole=(s * .9, -.5, -.4), hand=(-s * .10, -.12, 1), palm=(-s * .12, -1, -.2), flex=((10, 20, 10), (12, 24, 12), (14, 26, 12), (18, 28, 14)), thumb=(34, 14, 8, 8)) for s in (1, -1)}


def set_arms(fig, how):
    fig.limb = {}
    for s, h in how.items():
        h = dict(h); sh = fig.limbs["arm", s][0]; el, wr = ik(sh, h.pop("wr"), .272, .245, h.pop("pole"))
        fig.limbs["arm", s] = (sh, np.array(el), np.array(wr), np.array(h["palm"], float), .5)
        fig.limb[s] = Limb(sh, el, wr, h.pop("hand"), h.pop("palm"), s, fig.arm_r, **h)


Figure.arm = lambda self, p, s: self.limb[s].sdf(p)
Figure.hand = lambda self, p, s: np.full(p.shape[:-1], 1., np.float32)
bpy.ops.wm.read_factory_settings(use_empty=True)
SC = bpy.context.scene

POSE = {"stand": dict(arms=("clasp", "clasp"), look=(0, 0), sway=.008),
        "cab": dict(arms=("lap", "lap"), look=(0, 2), sit=True, feet={1: (.10, .0, 6), -1: (.10, .02, 6)})}
SHOTS = {  # pose, camera azimuth, height, distance, target height, lens, size, head turn
    "face": ("stand", 14, 1.60, 1.15, 1.545, 85, (900, 1000), 6),
    "eye": ("stand", 10, 1.58, 1.15, 1.583, 520, (900, 560), 0),
    "mouth": ("stand", 10, 1.55, 1.15, 1.522, 520, (900, 560), 0),
    "close": ("stand", 22, 1.60, 1.15, 1.575, 150, (860, 1000), 8),
    "prof": ("stand", 84, 1.60, 1.15, 1.575, 150, (860, 1000), 0),
    "front": ("stand", 0, 1.58, 1.15, 1.545, 85, (900, 1000), 0),
    "side": ("stand", 80, 1.58, 1.25, 1.545, 85, (900, 1000), 0),
    "back": ("stand", 150, 1.62, 1.35, 1.52, 85, (900, 1000), 0),
    "story2": ("stand", -24, 1.46, 2.2, 1.274, 79, (1300, 1300), -15),
    "story3": ("cab", -48, 1.50, 1.9, 1.245, 70, (1300, 1300), -34),
    "full": ("stand", 18, 1.25, 4.6, .80, 70, (800, 1500), 8),
    "hands": ("stand", -24, 1.12, 2.0, .945, 230, (1200, 900), 0),
    "handsr": ("stand", 40, 1.05, 2.0, .945, 230, (1200, 900), 0),
    "arms": ("stand", -24, 1.30, 2.2, 1.06, 110, (1200, 1000), -15),
    "lap": ("cab", -48, 1.60, 1.9, 1.04, 120, (1200, 900), -34),
    "badge": ("stand", 8, 1.35, 1.2, 1.27, 85, (1000, 900), 0),
}
pose, AZ, CH, CD, TH, LENS, SIZE, TURN = SHOTS[SHOT]
pk = dict(POSE[pose]); pk["look"] = (TURN, pk["look"][1])
F_ = Figure("latha", Face(hair="bun", age=.32, full=.30, skin=SKIN, bindi=(.30, .008, .015), lips=1.05, nose=.98, seed=31), True, **pk)
set_arms(F_, CLASP if pose == 'stand' else LAP)
S = F_.scale; K = 0.955
R = F_.head_rot.astype(np.float32); AT = F_.head_at
def h2w(q): return B((np.asarray(q) * K @ R.T + AT) * S)
def f2w(p): return B(np.asarray(p) * S)


# ---------------------------------------------------------------- materials
def principled(name, **k):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    for n, v in k.items(): b.inputs[n.replace("_", " ")].default_value = v
    return m, m.node_tree, b


def link_col(nt, b):
    v = nt.nodes.new("ShaderNodeVertexColor"); v.layer_name = "Col"; nt.links.new(v.outputs[0], b.inputs["Base Color"]); return v


def add_bump(nt, b, scales, dist, strength=1.0, kind="ShaderNodeTexNoise"):
    tc = nt.nodes.new("ShaderNodeTexCoord"); prev = None
    for sc, d, k in zip(scales, dist, strength if isinstance(strength, (list, tuple)) else [strength] * 9):
        t = nt.nodes.new(kind); t.inputs["Scale"].default_value = sc; nt.links.new(tc.outputs["Object"], t.inputs["Vector"])
        bm = nt.nodes.new("ShaderNodeBump"); bm.inputs["Distance"].default_value = d; bm.inputs["Strength"].default_value = k
        nt.links.new(t.outputs[0], bm.inputs["Height"])
        if prev: nt.links.new(prev.outputs[0], bm.inputs["Normal"])
        prev = bm
    nt.links.new(prev.outputs[0], b.inputs["Normal"])


def skin_mat():
    m, nt, b = principled("skin", Subsurface_Scale=.0021, Specular_IOR_Level=.38)
    b.inputs["Subsurface Radius"].default_value = (1.0, .40, .22)
    N, L_ = nt.nodes.new, nt.links.new
    def attr(n):
        a = N("ShaderNodeAttribute"); a.attribute_name = n; return a.outputs["Fac"]
    def math(op, x, y):
        k = N("ShaderNodeMath"); k.operation = op
        for i, v in enumerate((x, y)):
            if hasattr(v, "links"): L_(v, k.inputs[i])
            else: k.inputs[i].default_value = v
        return k.outputs[0]
    tc = N("ShaderNodeTexCoord").outputs["Object"]
    def noise_(sc, det=2, vec=None):
        t = N("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = sc; t.inputs["Detail"].default_value = det; L_(vec or tc, t.inputs["Vector"]); return t.outputs[0]
    lip = attr("lip")
    L_(math("MULTIPLY", attr("thick"), .8), b.inputs["Subsurface Weight"])
    # Oilier down the middle of the face, matt on the cheeks, moist on the lips
    ro = math("ADD", math("MULTIPLY", noise_(130, 4), .22), math("ADD", .44, math("MULTIPLY", attr("oil"), -.11)))
    L_(math("ADD", ro, math("MULTIPLY", lip, -.10)), b.inputs["Roughness"])
    v = N("ShaderNodeVertexColor"); v.layer_name = "Col"
    mx = N("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs[0].default_value = 1
    vo = N("ShaderNodeTexVoronoi"); vo.inputs["Scale"].default_value = 880; vo.inputs["Randomness"].default_value = 1; L_(tc, vo.inputs["Vector"])
    pore = N("ShaderNodeMapRange"); pore.inputs[1].default_value = .0; pore.inputs[2].default_value = .34; L_(vo.outputs["Distance"], pore.inputs[0])
    g = N("ShaderNodeCombineColor"); val = math("ADD", math("MULTIPLY", pore.outputs[0], .10), .92)
    for i in range(3): L_(val, g.inputs[i])
    L_(v.outputs[0], mx.inputs["A"] if "A" in mx.inputs else mx.inputs[6]); L_(g.outputs[0], mx.inputs[7]); L_(mx.outputs[2], b.inputs["Base Color"])
    def bump(h, dist, k, prev=None):
        n = N("ShaderNodeBump"); n.inputs["Distance"].default_value = dist
        if hasattr(k, "links"): L_(k, n.inputs["Strength"])
        else: n.inputs["Strength"].default_value = k
        L_(h, n.inputs["Height"])
        if prev: L_(prev, n.inputs["Normal"])
        return n.outputs[0]
    notlip = math("SUBTRACT", 1.0, lip)
    n1 = bump(pore.outputs[0], .00016, math("MULTIPLY", notlip, .42))
    n2 = bump(noise_(2600, 3), .00012, math("MULTIPLY", notlip, .40), n1)
    n3 = bump(noise_(330, 3), .0003, .10, n2)
    mp = N("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, 1, .16); L_(tc, mp.inputs["Vector"])
    n4 = bump(noise_(950, 2, mp.outputs[0]), .00055, math("MULTIPLY", lip, .55), n3)
    L_(n4, b.inputs["Normal"]); return m


def cloth_mat(name, rough=.82):
    m, nt, b = principled(name, Roughness=rough, Sheen_Weight=.25, Sheen_Roughness=.4, Specular_IOR_Level=.25)
    link_col(nt, b); add_bump(nt, b, (1900, 260), (.00025, .0005), (.5, .25)); return m


def hair_mat():
    m = bpy.data.materials.new("hair"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new("ShaderNodeOutputMaterial"); h = nt.nodes.new("ShaderNodeBsdfHairPrincipled")
    h.parametrization = "MELANIN"
    for n, v in (("Melanin", .88), ("Melanin Redness", .35), ("Roughness", .30), ("Radial Roughness", .38), ("Random Color", .45), ("Random Roughness", .2)):
        if n in h.inputs: h.inputs[n].default_value = v
    nt.links.new(h.outputs[0], o.inputs[0]); return m


MAT = {"skin": skin_mat(), "cloth": cloth_mat("cloth"), "hair": hair_mat()}
MAT["down"] = principled("down", Base_Color=(.42, .27, .17, 1), Roughness=.5, Alpha=.75)[0]
MAT["under"] = principled("under", Base_Color=(.008, .006, .005, 1), Roughness=.75)[0]
MAT["gold"] = principled("gold", Base_Color=(.78, .50, .17, 1), Metallic=1, Roughness=.22)[0]
MAT["black"] = principled("black", Base_Color=(.012, .012, .014, 1), Roughness=.35)[0]
MAT["lash"] = principled("lash", Base_Color=(.004, .003, .003, 1), Roughness=.7, Specular_IOR_Level=.1)[0]
MAT["leather"] = principled("leather", Base_Color=(.014, .012, .012, 1), Roughness=.32)[0]
MAT["plate"] = principled("plate", Base_Color=(.72, .72, .70, 1), Metallic=.9, Roughness=.28)[0]
MAT["button"] = principled("button", Base_Color=(.62, .70, .78, 1), Roughness=.25)[0]
MAT["white"] = principled("white", Base_Color=(.80, .80, .78, 1), Roughness=.35, Coat_Weight=.6)[0]
MAT["teal"] = principled("teal", Base_Color=(*lin(0x0a7d82), 1), Roughness=.55)[0]
MAT["navy"] = principled("navy", Base_Color=(*lin(0x18243f), 1), Roughness=.75, Sheen_Weight=.3)[0]


def add_mesh(name, pts, quads, mat, col=None):
    me = bpy.data.meshes.new(name); q = np.asarray(quads).astype("i4")
    me.vertices.add(len(pts)); me.vertices.foreach_set("co", pts.astype("f4").ravel())
    me.loops.add(q.size); me.loops.foreach_set("vertex_index", q.ravel())
    me.polygons.add(len(q)); me.polygons.foreach_set("loop_start", np.arange(len(q), dtype="i4") * q.shape[1])
    me.update(calc_edges=True)
    if col is not None:
        a = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        a.data.foreach_set("color", np.concatenate([col, np.ones((len(col), 1))], 1).astype("f4").ravel())
    me.shade_smooth(); o = bpy.data.objects.new(name, me); SC.collection.objects.link(o); me.materials.append(mat)
    return o


def curves(name, strands, radii, mat):
    """strands: n x k x 3 in world space; radii n x k."""
    n, k = strands.shape[:2]
    c = bpy.data.hair_curves.new(name); c.add_curves([k] * n)
    c.attributes["position"].data.foreach_set("vector", strands.astype("f4").ravel())
    r = c.attributes.get("radius") or c.attributes.new("radius", "FLOAT", "POINT")
    r.data.foreach_set("value", np.broadcast_to(radii, (n, k)).astype("f4").ravel())
    c.materials.append(mat); o = bpy.data.objects.new(name, c); SC.collection.objects.link(o); return o


# ---------------------------------------------------------------- uniform
def shirt_paint(p, fig):
    c = cloth(lin(0x9cc3e0), .02)(p, fig)
    x, y, z = p[..., 0] - fig.at_x(p[..., 1]), p[..., 1], p[..., 2]
    fr = smooth(.02, .04, z)
    seam = np.exp(-((np.abs(x) - .0135) / .0011) ** 2) * smooth(1.40, 1.385, y)
    for s in (1, -1):
        w = np.maximum(np.abs(x - s * .070) - .034, np.abs(y - 1.235) - .042)
        seam = np.maximum(seam, np.maximum(np.exp(-(w / .0011) ** 2), np.exp(-((y - 1.262) / .0011) ** 2) * (w < 0)))
    return np.clip(c * (1 - .30 * seam * fr)[..., None], 0, 1)


shirt = lambda p: F_.shirt(p, "short", True, .0125)
trousers = lambda p: F_.trousers(p, .45)
garments = [G("shirt", shirt, TOP, shirt_paint, 0, True, 0, .0016 if not DRAFT else .0022),
            G("trousers", trousers, LEGS if pose == "stand" else ([-.26, .38, -.22], [.26, 1.05, .62]), cloth(lin(0x18243f), .05), 0, True, 0, .003),
            G("belt", F_.belt, ([-.22, .95, -.18], [.22, 1.02, .2]), flat((.012, .011, .011)), 0, False, 0, .002)]
if pose == "stand" and SHOT == "full": garments += feet(F_, "shoe", ((.012, .011, .012), (.01, .01, .01)))
H0 = F_.head
NAIL = principled('nail', Base_Color=(.47, .235, .165, 1), Roughness=.30, Subsurface_Weight=.5, Subsurface_Scale=.0015, Specular_IOR_Level=.5)[0]
for pname, fn, bb, step, paint, tint, _ in parts(F_, garments):
    if pname == "hair": continue
    if pname == "earrings": pname = "earrings"; step = .0006
    if pname == "head": step = .00080 if not DRAFT else .0010
    if pname == "hair": step = .0022
    if pname.startswith("arm"):                                         # the box must hold every fingertip
        step = .0008 if not DRAFT else .0011; tips = np.concatenate([f[0] for f in F_.limb[int(pname[3:])].fingers])
        bb = np.minimum(bb[0], tips.min(0) - .02), np.maximum(bb[1], tips.max(0) + .02)
    pts, quads = mesh(fn, bb[0], bb[1], step)
    if len(pts) < 8: continue
    mat = {"head": "skin", "hair": "under", "earrings": "gold", "belt": "leather"}.get(pname, "leather" if pname.startswith("shoe") else "skin" if pname.startswith("arm") else "cloth")
    o = add_mesh(pname, f2w(pts), quads, MAT[mat], np.clip(paint(pts.astype("f4"), F_) if not pname.startswith("arm") else F_.limb[int(pname[3:])].paint(pts.astype("f4"), SKIN), 0, 1))
    if pname == "head":
        q0 = (((pts - AT) @ R) / K).astype("f4"); ql = H0.local(q0); ql[:, 0] = np.abs(ql[:, 0]); hi_, lo_ = H0.lip_fields(ql)
        for nm, val in (("lip", smooth(.0008, -.0008, np.minimum(hi_, lo_))),
                        ("oil", np.exp(-(q0[:, 0] / .020) ** 2) * smooth(.03, .06, q0[:, 2]))):
            o.data.attributes.new(nm, "FLOAT", "POINT").data.foreach_set("value", np.asarray(val, "f4"))
    if pname == "shirt":
        w_ = np.round(smooth(1.395, 1.425, pts[:, 1]) * 10) / 10; g = o.vertex_groups.new(name="collar")
        for lv in np.unique(w_)[1:]: g.add(np.flatnonzero(w_ == lv).tolist(), float(lv), "REPLACE")
        md = o.modifiers.new("c", "SMOOTH"); md.factor = .5; md.iterations = 9; md.vertex_group = "collar"
    if pname.startswith("arm"): o.data.attributes.new("thick", "FLOAT", "POINT").data.foreach_set("value", np.ones(len(pts), "f4"))
    if pname.startswith("arm"):
        lb = F_.limb[int(pname[3:])]
        for i in range(5):
            fn_, c_ = lb.plate(i); np_, nq_ = mesh(fn_, c_ - .011, c_ + .011, .0004); no = add_mesh(f"nail{pname}{i}", f2w(np_), nq_, NAIL)
            nm_ = no.modifiers.new("s", "SMOOTH"); nm_.factor = .5; nm_.iterations = 4
    if pname == "head":
        q = ((pts - AT) @ R) / K; q[:, 0] = np.abs(q[:, 0]); D = lambda c, r, w: smooth(r + w, r, np.linalg.norm(q - np.array(c), axis=-1))
        keep = np.maximum.reduce([D(EYE, .017, .012), D((0, -.020, .092), .020, .014), D((0, -.055, .078), .022, .012), D((.015, -.055, .075), .014, .010), D((.076, -.002, -.004), .030, .012)])
        g = o.vertex_groups.new(name="soft"); w_ = np.round((1 - keep) * 20) / 20
        for lv in np.unique(w_): g.add(np.flatnonzero(w_ == lv).tolist(), float(lv), "REPLACE")
        md = o.modifiers.new("soft", "SMOOTH"); md.factor = .6; md.iterations = 180; md.vertex_group = "soft"
        a_ = o.data.attributes.new("thick", "FLOAT", "POINT"); a_.data.foreach_set("value", (1 - np.maximum(.92 * D((.078, -.002, -.004), .030, .010), .80 * D(EYE, .0165, .005))).astype("f4"))
    if pname in ("head", "shirt", "trousers") or pname.startswith("arm"):
        md = o.modifiers.new("s", "CORRECTIVE_SMOOTH" if False else "SMOOTH"); md.factor = .5; md.iterations = 3 if pname in ("head", "shirt") else 3


def front_of(fn, x, y, z0=.32, lo=-.05):
    """Where a ray from the front meets a garment, and the normal there."""
    z = np.linspace(z0, lo, 1500).astype("f4"); d = fn(np.stack([np.full_like(z, x), np.full_like(z, y), z], -1))
    i = int(np.argmax(d < 0)); p = np.array([x, y, z[i]]); return p, grad(fn, p)


def grad(fn, p, e=.002):
    p = np.asarray(p, float); I = np.eye(3) * e
    g = np.array([(fn((p + I[i])[None].astype("f4"))[0] - fn((p - I[i])[None].astype("f4"))[0]) for i in range(3)]); return g / np.linalg.norm(g)


def plate(name, p, n, w, h, t, mat, up=(0, 1, 0), bev=.0015):
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.name = name
    n = Vector(B(np.asarray(n, float))); u = Vector(B(np.asarray(up, float))); r = u.cross(n).normalized(); u = n.cross(r)
    from mathutils import Matrix
    M = Matrix((r, u, n)).transposed().to_4x4(); M.translation = Vector(f2w(p)) + n * t * .5
    o.scale = (w, h, t); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.matrix_world = M; b = o.modifiers.new("b", "BEVEL"); b.width = bev; b.segments = 3; o.data.materials.append(mat); o.data.shade_smooth(); return o


def text(body, p, n, size, mat, up=(0, 1, 0), off=.0):
    c = bpy.data.curves.new("t", "FONT"); c.body = body; c.size = size; c.align_x = "CENTER"; c.align_y = "CENTER"; c.extrude = .0002
    o = bpy.data.objects.new("t", c); SC.collection.objects.link(o); c.materials.append(mat)
    from mathutils import Matrix
    n = Vector(B(np.asarray(n, float))); u = Vector(B(np.asarray(up, float))); r = u.cross(n).normalized(); u = n.cross(r)
    M = Matrix((r, u, n)).transposed().to_4x4(); M.translation = Vector(f2w(p)) + n * off; o.matrix_world = M; return o


for y in np.arange(1.03, 1.375, .072):
    p, n = front_of(shirt, F_.at_x(np.float32(y)), y)
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=.0050, depth=.0022); o = bpy.context.object
    o.location = f2w(p) + B(n) * .0006; o.rotation_euler = Vector(B(n)).to_track_quat("Z", "Y").to_euler()
    b = o.modifiers.new("b", "BEVEL"); b.width = .0008; b.segments = 3; o.data.materials.append(MAT["button"]); o.data.shade_smooth()
p, n = front_of(shirt, F_.at_x(np.float32(1.292)) - .068, 1.292); n = n * [1, .2, 1]; n /= np.linalg.norm(n)
plate("badge", p + n * .0022, n, .056, .015, .0025, MAT["navy"]); text("LATHA", p, n, .0105, MAT["white"], off=.0050)
for s in (1, -1):   # epaulettes, two gold bars for a senior hand
    sh = F_.limbs["arm", s][0]
    a, b_ = F_.neck + np.array([s * .066, -.012, -.006]), sh + np.array([s * .004, .05, .002])
    ys = np.linspace(1.52, 1.30, 1200)
    def top(x, z):
        d = shirt(np.stack([np.full_like(ys, x), ys, np.full_like(ys, z)], -1).astype("f4")); return ys[int(np.argmax(d < 0))]
    n_ = 26; xs = np.linspace(a[0], b_[0], n_); rows = []
    for i, x in enumerate(xs):
        w = .021 * min(1, .55 + (i / 5) * .45) if i < 5 else .021
        rows.append([[x, top(x, z) + .0028, z] for z in np.linspace(-w, w, 9) - .010])
    P = np.array(rows).reshape(-1, 3); Q = [[i * 9 + j, i * 9 + j + 1, i * 9 + j + 10, i * 9 + j + 9] for i in range(n_ - 1) for j in range(8)]
    o = add_mesh("ep", f2w(P), np.array(Q), MAT["navy"]); m = o.modifiers.new("s", "SOLIDIFY"); m.thickness = .003; m.offset = 0
    for k in (17, 20):
        P2 = np.array(rows)[k:k + 2] + [0, .0022, 0]; P2 = P2.reshape(-1, 3)
        o = add_mesh("bar", f2w(P2), np.array([[j, j + 1, j + 10, j + 9] for j in range(8)]), MAT["gold"]); m = o.modifiers.new("s", "SOLIDIFY"); m.thickness = .0014; m.offset = 0

# ---------------------------------------------------------------- eyes
def eye_mat():
    m, nt, b = principled("eye", Roughness=.08, Coat_Weight=1.0, Coat_Roughness=.015, Subsurface_Weight=.15, Subsurface_Scale=.002)
    v = nt.nodes.new("ShaderNodeVertexColor"); v.layer_name = "Col"; nt.links.new(v.outputs[0], b.inputs["Base Color"]); return m


EM = eye_mat()
GAZE = np.array([0.0, 0.0, 1.0])
def eyes(gaze):
    for s in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=256, ring_count=160, radius=1); o = bpy.context.object; me = o.data
        co = np.empty(len(me.vertices) * 3, "f4"); me.vertices.foreach_get("co", co); d = co.reshape(-1, 3)
        g = gaze - np.array([s * EYE[0], EYE[1], EYE[2]]); g = g / np.linalg.norm(g)
        ca = np.clip(d @ g, -1, 1); r = np.arccos(ca) * EYE_R       # distance from the iris centre along the ball
        t = np.cross(g, [0, 1, 0]); t /= np.linalg.norm(t); u = np.cross(t, g); an = np.arctan2(d @ u, d @ t)
        col = np.broadcast_to(np.array([.50, .455, .41]), d.shape).copy()
        vein = np.clip(noise(d * 1.0, 9, 3) * .5 + .3, 0, 1) * smooth(.008, .015, r)
        col = col * (1 - vein[:, None] * np.array([.10, .30, .32]))
        def bl(m, c):
            nonlocal col
            col = col * (1 - m[:, None]) + np.array(c) * m[:, None]
        bl(smooth(.0072, .0064, r), (.020, .010, .007))
        fib = .75 + .5 * noise(np.stack([np.cos(an) * 6, np.sin(an) * 6, r * 260], -1).astype("f4"), 2.2, 5)
        iris = np.array([.105, .042, .016]) * fib[:, None] * (0.75 + .8 * smooth(.0055, .003, r))[:, None]
        m_ = smooth(.0065, .0058, r)[:, None]; col = col * (1 - m_) + iris * m_
        bl(smooth(.0027, .0023, r), (.0015, .0012, .0012))
        rad = EYE_R * (1 + .045 * smooth(.0068, .001, r))         # the cornea stands proud
        me.vertices.foreach_set("co", h2w(d * rad[:, None] + [s * EYE[0], EYE[1], EYE[2]]).astype("f4").ravel())
        a = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT"); a.data.foreach_set("color", np.concatenate([np.clip(col, 0, 1), np.ones((len(col), 1))], 1).astype("f4").ravel())
        me.materials.append(EM); me.shade_smooth(); me.update()


# ---------------------------------------------------------------- groom
H = F_.head
def onto(q, off=0.0, fn=None, it=5):
    """Slides points onto the head surface plus `off`."""
    fn = fn or H.face; q = q.astype("f4")
    for _ in range(it):
        e = .0015; d = fn(q)
        g = np.stack([fn(q + np.eye(3, dtype="f4")[i] * e) - fn(q - np.eye(3, dtype="f4")[i] * e) for i in range(3)], -1); g /= np.linalg.norm(g, axis=-1, keepdims=True) + 1e-9
        q = q - (g * (d - off)[..., None]).astype("f4")
    return q, g


def brows_and_lashes():
    st = []; ra = []
    for s in (1, -1):
        n = 330; t = RNG.random(n) ** .95
        x = .0105 + t * .0385
        hy = np.interp(t, [0, .2, .45, .68, .85, 1], [.0236, .0247, .0264, .0272, .0260, .0234])
        th = .0027 * (.80 + .5 * t - 1.05 * t ** 2.2)
        y = hy + np.clip(RNG.normal(0, .48, n), -1, 1) * th
        root, g = onto(np.stack([s * x, y, np.full(n, .085)], -1), 0.0, it=9)
        up = np.interp(t, [0, .25, .6, 1], [1.1, .62, .10, -.42]) - (y - hy) / th * .35 + RNG.normal(0, .12, n)
        d = np.stack([s * np.ones(n), up, np.zeros(n)], -1); d -= (d * g).sum(-1, keepdims=True) * g; d /= np.linalg.norm(d, axis=-1, keepdims=True)
        L = RNG.uniform(.0050, .0080, n) * np.interp(t, [0, .2, 1], [.8, 1, .75]); u = np.linspace(0, 1, 5)
        st.append(np.stack([root + d * (L * k)[:, None] + g * (.0010 * np.sin(k * 2.6))[..., None] for k in u], 1)); ra.append(np.outer(np.full(n, .000040), [1, 1, .8, .5, .1]))
        for up_ in (True, False):
            n = 105 if up_ else 40; x = np.sort(RNG.uniform(-.0122, .0132, n)); a, b = H.lids(x); y = (a if up_ else b) + (.0001 if up_ else 0)
            rr = EYE_R + .0024; z = np.sqrt(np.maximum(rr ** 2 - x ** 2 - y ** 2, 1e-9)); root = np.stack([x, y, z], -1)
            out = root / rr; L = (.0050 if up_ else .0021) * (.7 + .45 * smooth(-.012, .009, x)) * RNG.uniform(.8, 1.1, n); v = np.array([0, 1. if up_ else -1., 0])
            fan = np.stack([x * 45, np.zeros(n), np.zeros(n)], -1); u = np.linspace(0, 1, 7); pts = []
            for k in u: pts.append(root + (out * [1, .3, 1] * .85 + fan * .5) * (L * k)[:, None] + v * (L * ((-.18 * k + 1.0 * k ** 2) if up_ else (.25 * k)))[:, None])
            P = np.stack(pts, 1) + [EYE[0], EYE[1], EYE[2]]; P[..., 0] *= s
            st2 = P; curves("lash", h2w(st2), np.outer(np.full(n, .000050 if up_ else .000026), [1, 1, .9, .75, .55, .35, .1]), MAT["hair"])
    curves("brow", h2w(np.concatenate(st)), np.concatenate(ra), MAT["hair"])


BUN = np.array([0, 0.004, -0.128])
SKIP = 0
def scalp_hair(n):
    """Combed from a parting, over the temples and back into a low bun."""
    c0 = np.array([0, .022, -.018]); PART = .012
    d = RNG.normal(size=(n * 5, 3)); d /= np.linalg.norm(d, axis=-1, keepdims=True)
    skull = lambda q: smin(smin(ellipsoid(q, (0, .036, -.014), (.0720, .082, .092)), ellipsoid(q, (0, .034, .020), (.0535, .052, .0625)), .030), ellipsoid(q, (0, -.02, -.032), (.063, .06, .062)), .03)
    root, _ = onto(c0 + d * .09, 0.0, skull, 8)
    ok = H.hairline(root) > np.abs(RNG.normal(0, .0042, len(root))) - .0010; root = root[ok]
    more = np.abs(root[:, 0] - .010) < .012; root = np.concatenate([root[:n], root[n:][more[n:]][:n // 7]]); n = len(root)
    part = .010 + .0012 * np.sin(root[:, 2] * 120)
    fz = smooth(-.035, .005, root[:, 2]); off = root[:, 0] - part * fz
    side = np.where(off >= 0, 1.0, -1.0)
    # Keep the parting itself clear, a millimetre or so wide
    clear = (np.abs(off) > .0009 + RNG.random(n) * .0008) | (fz < .3); root, side, off = root[clear], side[clear], off[clear]; n = len(root)
    front = smooth(-.03, .075, root[:, 2]); high = smooth(.0, .105, root[:, 1])
    a = root - c0
    near_part = np.exp(-np.abs(off) / .040)
    mid = np.stack([side * (.054 + .036 * front * near_part + .020 * front), -.004 + .080 * high * (1 - .55 * front * near_part) + .012 * RNG.random(n), -.030 + .040 * front * near_part - .030 * (1 - front)], -1)
    end = BUN + np.stack([side * .017, .010 + .012 * (high - .4), np.full(n, .020)], -1) - c0 + RNG.normal(0, .0035, (n, 3))
    u = np.linspace(0, 1, 26)[None, :, None]; P = (1 - u) ** 2 * a[:, None] + 2 * u * (1 - u) * mid[:, None] + u ** 2 * end[:, None]
    # Lay every point on the skull at this hair's own depth in the layer
    depth = RNG.random(n) ** .7; k = u[0, :, 0]
    lift = (.0003 + (.0062 * depth[:, None] + .0018) * smooth(-.02, .16, k)[None]) * (1 + .15 * np.sin(k * 9 + RNG.random(n)[:, None] * 6))
    clump = noise(np.stack([a[:, 0] * 1.0, a[:, 1], a[:, 2]], -1).astype("f4"), 120, 7)
    lift = lift + (clump[:, None] * .0024) * np.sin(np.pi * k)[None]
    Q = (P + c0); flat_ = Q.reshape(-1, 3); sl, _ = onto(flat_, 0.0, skull, 5)
    gdir = sl - c0; gdir /= np.linalg.norm(gdir, axis=-1, keepdims=True)
    laid = (sl + gdir * lift.reshape(-1, 1)).reshape(n, -1, 3)
    w = smooth(.86, 1.0, k)[None, :, None]; laid = laid * (1 - w) + (end + c0)[:, None] * w
    fly = RNG.random(n) < .012; laid[fly] += (np.sin(np.pi * k)[None, :, None] * RNG.normal(0, .006, (fly.sum(), 1, 3)))
    r = .000055 * RNG.uniform(.8, 1.2, n)[:, None] * np.interp(k, [0, .1, .9, 1], [.5, 1, 1, .7])[None]
    curves("scalp", h2w(laid), r, MAT["hair"])
    # The fine down on every face; it is what softens the edge of a cheek
    m = 26000 if DRAFT else 60000; dd = RNG.normal(size=(m, 3)); dd[:, 2] = np.abs(dd[:, 2]) * .9; dd /= np.linalg.norm(dd, axis=-1, keepdims=True)
    f0, g0 = onto(np.array([0, -.01, .0]) + dd * .10, 0.0, H.face, 9)
    ok = (H.hairline(f0) < -.004) & (np.linalg.norm(np.abs(f0) * [1, 1, 1] - np.array([EYE[0], EYE[1], EYE[2] + .005]) * [1, 1, 1], axis=-1) > .019) & (np.minimum(*H.lip_fields(np.abs(f0) * [1, 0, 0] + f0 * [0, 1, 1])) > .001) & (f0[:, 1] > -.095)
    f0, g0 = f0[ok], g0[ok]; m = len(f0); dn_ = np.stack([np.sign(f0[:, 0]) * .5, -np.ones(m), np.zeros(m)], -1) + RNG.normal(0, .25, (m, 3)); dn_ -= (dn_ * g0).sum(-1, keepdims=True) * g0
    L = RNG.uniform(.0006, .0016, m); kk = np.linspace(0, 1, 4)
    curves("down", h2w(np.stack([f0 + (dn_ * .8 + g0 * .55) * (L * q)[:, None] for q in kk], 1)), np.outer(np.full(m, .0000065), 1 - .8 * kk), MAT["down"])
    # Baby hairs at the front
    m = 420; f = np.argwhere((H.hairline(root) < .006) & (root[:, 2] > -.01))[:, 0]; f = RNG.choice(f, m); rt = laid[f, 0]; dr = laid[f, 5] - laid[f, 0]; dr /= np.linalg.norm(dr, axis=-1, keepdims=True)
    og = (rt - c0) / np.linalg.norm(rt - c0, axis=-1, keepdims=True); L = RNG.uniform(.006, .017, m); dr = dr + RNG.normal(0, .35, (m, 3)); rt = rt - dr * RNG.uniform(0, .004, m)[:, None]
    rt, _ = onto(rt, 0.0, H.face, 5); kk = np.linspace(0, 1, 7)
    curves("baby", h2w(np.stack([rt + dr * (L * q)[:, None] + og * (.0022 * np.sin(q * 2.2)) for q in kk], 1)), np.outer(np.full(m, .000032), 1 - .85 * kk), MAT["hair"])


def bun_hair(n):
    """Two coils wound one over the other."""
    t = RNG.random(n) * 2 * np.pi; s_ = np.linspace(0, 1, 40); rr = RNG.random(n)
    P = []
    ring, tube = .0235, .0165
    ph = RNG.random(n) * 2 * np.pi; dep = tube * (1 - .10 * RNG.random(n) ** 2)
    for q in s_:
        th = t + q * 3.4; tw = ph + q * 3.4 * 1.15
        bump = 1 + .10 * np.sin(2 * (tw - th * 1.5)) 
        rad = ring + dep * bump * np.cos(tw)
        P.append(np.stack([rad * np.cos(th) * 1.10, rad * np.sin(th) * 1.0, -dep * bump * np.sin(tw) * .95], -1))
    P = np.stack(P, 1) + BUN + [0, 0, -.004]
    curves("bun", h2w(P), np.full((n, 40), .000060), MAT["hair"])
    # A dark core, so nothing shows through
    pts, quads = mesh(lambda p: ellipsoid(p, tuple(BUN + [0, 0, -.004]), (.035, .032, .0125)), BUN - .06, BUN + .06, .002)
    add_mesh("core", h2w(pts), quads, MAT["under"])
    # Hair tie
    

# ---------------------------------------------------------------- light and camera
def area(loc, tgt, size, power, col=(1, 1, 1)):
    l = bpy.data.lights.new("a", "AREA"); l.size = size; l.shape = "DISK"; l.energy = power; l.color = col; o = bpy.data.objects.new("a", l); SC.collection.objects.link(o)
    o.location = loc; o.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o


a = np.radians(AZ); cam_loc = np.array([np.sin(a) * CD, CH, np.cos(a) * CD]); tgt = np.array([0, TH, 0 if pose == "stand" else .04])
cd = bpy.data.cameras.new("c"); cd.lens = LENS; cam = bpy.data.objects.new("c", cd); SC.collection.objects.link(cam); SC.camera = cam
cam.location = B(cam_loc * S); cam.rotation_euler = (Vector(B(tgt * S)) - cam.location).to_track_quat("-Z", "Y").to_euler()
gz = ((cam_loc - AT) @ R) / K                       # looks at you
if SHOT in ("side", "back"): gz = np.array([0, 0, 2.0])
rt, g_ = onto(np.array([[0, .0335, .09]]), 0.0, it=9)
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=1); o = bpy.context.object; o.scale = (.0031 * S, .0031 * S, .0007 * S); o.location = h2w(rt)[0]
o.rotation_euler = Vector(B(g_[0].astype(float) @ R.T)).to_track_quat("Z", "Y").to_euler(); o.data.materials.append(principled("bindi", Base_Color=(.36, .006, .014, 1), Roughness=.6)[0]); o.data.shade_smooth()
if pose == "cab":
    bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = (.46, .10, .70); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.location = B(np.array([0, 1.10, -.215]) * S); o.rotation_euler = (.10, 0, 0); b_ = o.modifiers.new("b", "BEVEL"); b_.width = .045; b_.segments = 8; o.data.shade_smooth()
    o.data.materials.append(principled("seat", Base_Color=(.022, .030, .040, 1), Roughness=.8, Sheen_Weight=.3)[0])
eyes(gz); brows_and_lashes()
scalp_hair(45000 if DRAFT else 95000); bun_hair(7000 if DRAFT else 20000)
hc = B(np.array([0, 1.5, 0]) * S)
ca = np.radians(AZ)
def around(az, h, r): return tuple(B(np.array([np.sin(ca + np.radians(az)) * r, h, np.cos(ca + np.radians(az)) * r])))
KS = -1 if SHOT == 'story3' else 1
area(around(-38 * KS, 2.35, 2.1), hc, 1.5, 44, (1, .965, .92)); f_ = area(around(55 * KS, 1.45, 2.3), hc, 2.4, 11, (.88, .94, 1)); f_.visible_glossy = False
area(around(155, 2.2, 1.9), hc, .9, 13, (.93, .97, 1)); area(around(-130, 1.9, 1.9), hc, .7, 9, (1, .97, .92))
w = bpy.data.worlds.new("w"); SC.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.62, .72, .80, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .38
SC.render.engine = "CYCLES"
pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices()
for d_ in pr.devices: d_.use = d_.type == "METAL"
SC.cycles.device = "GPU"; SC.cycles.samples = 48 if DRAFT else 180; SC.cycles.use_denoising = True
SC.render.resolution_x, SC.render.resolution_y = SIZE; SC.render.resolution_percentage = 70 if DRAFT and SHOT not in ("eye","mouth") else 100
SC.render.film_transparent = True; SC.view_settings.view_transform = "AgX"; SC.view_settings.look = "AgX - Medium High Contrast"; SC.view_settings.exposure = .18
SC.cycles_curves.shape = "RIBBONS" if DRAFT else "THICK"
SC.render.image_settings.color_mode = "RGBA"; SC.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED", SHOT)
