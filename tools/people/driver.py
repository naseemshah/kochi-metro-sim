# SPDX-License-Identifier: GPL-3.0-or-later
"""The driver of the player's own train, as seen from the driver's own eyes: no head, one hand on the lever.

    Blender -b --python driver.py -- <scratch folder> part <name>      one part, kept in the scratch folder
    Blender -b --python driver.py -- <scratch folder> pack <public>    all parts into driver.bin.gzip and driver.json

Made where the figures of the crowd are: +y up, +z ahead, +x to the left. `cabCockpit` turns it round.
"""
import gzip, json, os, sys
import bpy
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from arms import Limb
from cast import MID, buttoned, cloth
from figure import Figure, lin
from head import Head, smooth
from sculpt import V, ellipsoid, ik, mesh, smax, smin

OUT, WHAT, ARG = sys.argv[sys.argv.index("--") + 1:][:3]
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)

# The cab as the figure sees it: cab (x, y, z) is figure (-x, y - UP, BACK - z)
UP, BACK = 1.112, 0.085
fig_of = lambda x, y, z: np.array([-x, y - UP, BACK - z])
GRIP = fig_of(0.2, 2.1620, -0.5216)          # middle of the lever's handle in neutral
LEN = (0.305, 0.290)                         # upper arm and forearm
# Darker than the crowd's: the cab is lit more brightly, for its own greys
SKIN = tuple(.52 * v for v in MID)
BLACK, AQUA = lin(0x17181c), lin(0x5cb0c0)        # What the drivers of Kochi Metro wear


def make_obj(name, pts, quads):
    me = bpy.data.meshes.new(name); me.from_pydata(np.stack([pts[:, 0], -pts[:, 2], pts[:, 1]], 1).tolist(), [], np.asarray(quads).tolist())
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    return o


def reduce_to(o, tris):
    m = o.modifiers.new("d", "DECIMATE"); m.use_collapse_triangulate = True; m.ratio = min(1, tris / (2 * len(o.data.polygons)))
    bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.modifier_apply(modifier="d")


def build():
    f = Figure("driver", Head(skin=SKIN), lean=.03, arms=("lap", "lap"), sit=True)
    f.arm_r = .93
    f.floor = 1.462 - UP
    for s in (1, -1):
        hip = np.array([s * .092, .895, -.004]); ank = np.array([s * (.125 if s > 0 else .135), .082 + f.floor, .485 if s > 0 else .455])
        knee, _ = ik(hip, ank, .415, .412, (s * .16, 1, .6))
        f.limbs["leg", s] = (hip, np.array(knee), ank, np.radians(s * 9))
    f.limb = {}
    k = .96
    # Right: over the handle, fingers round its far side. The palm bears on the bar just behind the knuckles
    d, n = unit((.13, .10, 1)), np.array([.06, -.968, .10]); n = unit(n - (n @ d) * d)
    wr = GRIP + np.array([.004, 0, 0]) - d * .078 - n * .0298
    f.limb[-1] = limb(f, -1, wr, (-.12, -1, -.12), d, n, k, reach=.045,
                      flex=((62, 62, 36), (66, 64, 38), (68, 66, 40), (68, 66, 42)), spread=(4, 1, -2, -6), thumb=(30, 22, 20, 46))
    # Left: lying on the thigh
    f.limb[1] = limb(f, 1, (.148, .963, .165), (1, -.35, -.55), (-.16, -.15, 1), (-.10, -1, -.16), k, reach=0,
                     flex=((12, 20, 10), (13, 22, 12), (15, 24, 12), (18, 26, 14)), spread=(7, 1, -4, -10), thumb=(36, 14, 8, 10))
    return f


def limb(f, s, wr, pole, d, n, k, reach, **pose):
    sh = f.limbs["arm", s][0] + np.array([0, -.004, reach])
    el, got = ik(sh, wr, *LEN, pole)
    print("REACH", s, np.linalg.norm(np.array(wr) - sh), sum(LEN), "elbow", np.round(el, 3))
    f.limbs["arm", s] = (sh, np.array(el), np.array(got), np.array(n, float), .5)
    return Limb(sh, el, got, d, n, s, f.arm_r, k=k, **pose)


def parts(f):
    # No collar and no neck: they would be right before the eyes of a driver who looks over the shoulder. Cloth closes the gap
    body = lambda p: smin(f.shirt(p, "short", True, .019, collar=False), ellipsoid(p, f.neck + [0, -.036, .010], (.112, .060, .100)), .03)
    shirt = lambda p: smin(smin(body(p), f.rolled(p, -1), .012), f.rolled(p, 1), .012)
    trousers = lambda p: f.trousers(p, .15)
    far = np.array([f.limbs["arm", s][1] for s in (1, -1)])
    out = {}
    for s, name, tris in ((-1, "right", 7000), (1, "left", 5200)):
        L = f.limb[s]
        pts = L.C; lo = np.minimum(pts.min(0), L.wr) - .07; hi = np.maximum(pts.max(0), L.wr + L.d * .17) + .07
        fn = lambda p, L=L: smax(L.sdf(p), -(shirt(p) + .005), .002)
        out[name] = (fn, lo, hi, .0017, lambda p, L=L: L.paint(p, SKIN), tris)
        for i in range(5):
            plate, c = L.plate(i)
            out[f"{name}nail{i}"] = (plate, c - .016, c + .016, .0008, lambda p: np.broadcast_to(np.array(SKIN, np.float32) * (1.38, 1.27, 1.25), p.shape), 70)
    aqua = buttoned(cloth(AQUA, .04))
    out["shirt"] = (shirt, np.minimum((-.42, .93, -.27), far.min(0) - .12), np.maximum((.42, 1.50, .34), far.max(0) + .12), .0036, lambda p: aqua(p, f), 10500)
    black = cloth(BLACK, .08)
    out["trousers"] = (lambda p: smax(trousers(p), -(shirt(p) + .004), .002), (-.26, f.floor + .03, -.24), (.26, 1.06, .64), .0040, lambda p: black(p, f), 4200)
    out["belt"] = (f.belt, (-.24, .95, -.2), (.24, 1.02, .24), .0028, lambda p: np.broadcast_to(np.array((.012, .011, .011), np.float32), p.shape), 260)
    for s in (1, -1):
        an = f.limbs["leg", s][2]; y0 = f.floor
        out[f"shoe{s}"] = (lambda p, s=s: f.shoe(p, s), (an[0] - .11, y0 - .005, an[2] - .12), (an[0] + .11, y0 + .16, an[2] + .22), .003,
                           lambda p: np.broadcast_to(np.array((.014, .012, .012), np.float32), p.shape), 420)
    return out


def weights(f, name, p):
    """Shares of the body, upper arm, forearm and hand; only the right arm moves."""
    w = np.zeros((len(p), 4)); w[:, 0] = 1
    sh, el, wr, _, _ = f.limbs["arm", -1]; u, a = unit(el - sh), unit(wr - el); L = f.limb[-1]
    S = lambda lo, hi, x: smooth(lo, hi, x)
    if name.startswith("right"):
        fore = S(-.045, .045, (p - el) @ unit(u + a)); hand = S(-.030, .018, (p - wr) @ unit(a + L.d))
        if "nail" in name: fore, hand = np.ones(len(p)), np.ones(len(p))
        w[:, 0] = 0; w[:, 1] = 1 - fore; w[:, 2] = fore * (1 - hand); w[:, 3] = fore * hand
    elif name == "shirt":
        q = p - sh; t = q @ u; r = np.linalg.norm(q - t[:, None] * u, axis=1)
        k = S(-.03, .085, t) * S(.045, -.015, q[:, 0]) * S(.15, .10, r)
        # The rolled end of the sleeve goes with the forearm
        e = p - el; near = S(.085, .068, np.linalg.norm(e - np.clip(e @ a, 0, .07)[:, None] * a, axis=1)) * S(.15, .22, t)
        k = np.maximum(k, near); fore = S(-.045, .045, e @ unit(u + a)) * near
        w[:, 0] = 1 - k; w[:, 1] = k * (1 - fore); w[:, 2] = k * fore
    return w


def grad(fn, p, e=.0007):
    p = p.astype(np.float32); g = np.stack([fn(p + V(*(e * np.eye(3)[i]))) - fn(p - V(*(e * np.eye(3)[i]))) for i in range(3)], 1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def one(name):
    f = build(); fn, lo, hi, step, paint, tris = parts(f)[name]
    pts, quads = mesh(fn, lo, hi, step)
    o = make_obj(name, pts, quads); reduce_to(o, tris)
    me = o.data; me.calc_loop_triangles()
    b = np.array([v.co[:] for v in me.vertices]); p = np.stack([b[:, 0], b[:, 2], -b[:, 1]], 1)
    idx = np.array([t.vertices[:] for t in me.loop_triangles])
    n = grad(fn, p)
    # However the mesh came out, every triangle turns the way its surface faces
    face = np.cross(p[idx[:, 1]] - p[idx[:, 0]], p[idx[:, 2]] - p[idx[:, 0]]); flip = np.einsum("ij,ij->i", face, n[idx].sum(1)) < 0
    idx[flip] = idx[flip][:, [0, 2, 1]]
    np.savez(f"{OUT}/drv_{name}.npz", p=p, n=n, c=np.asarray(paint(p.astype(np.float32)))[:, :3], w=weights(f, name, p), i=idx)
    print("PART", name, len(p), len(idx))


def shade(P, N, I):
    """How much of the sky each corner sees past the rest of the driver, the seat and the lever."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    c = fig_of(0, 1.94, .14); q = np.array([[x, c[1], z] for x in (-.25, .25) for z in (c[2] - .24, c[2] + .24)])
    P2 = np.vstack([P, q]); k = len(P); tri = np.vstack([I, [[k, k + 1, k + 2], [k + 1, k + 3, k + 2]]])
    t = BVHTree.FromPolygons(P2.tolist(), tri.tolist())
    rng = np.random.default_rng(3); d = rng.normal(size=(40, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True)
    out = np.ones(len(P))
    for i, (p, n) in enumerate(zip(P, N)):
        r = d + n * 1.02; r /= np.linalg.norm(r, axis=1, keepdims=True); o = Vector(p + n * .0025)
        out[i] = np.mean([t.ray_cast(o, Vector(v), .22)[0] is None for v in r])
    return out


def pack(public):
    f = build(); P, N, C, W, I, plain = [], [], [], [], [], []; at = 0
    for name in parts(f):
        z = np.load(f"{OUT}/drv_{name}.npz"); P.append(z["p"]); N.append(z["n"]); C.append(z["c"]); W.append(z["w"]); I.append(z["i"] + at); at += len(z["p"])
        # The forearm has few corners, so the dark of the sleeve would run down it in streaks: none is taken there
        el = f.limbs["arm", 1 if name.startswith("left") else -1][1]
        plain.append(smooth(.15, .12, np.linalg.norm(z["p"] - el, axis=1)) if name in ("left", "right") else np.zeros(len(z["p"])))
    P, N, C, W, I = map(np.vstack, (P, N, C, W, I))
    plain = np.concatenate(plain); sky = shade(P, N, I); sky = sky * (1 - plain) + .84 * plain
    C = np.clip(C * (.30 + .70 * sky)[:, None], 0, 1)
    lo, hi = P.min(0), P.max(0)
    w = np.round(W * 255).astype(int); w[np.arange(len(w)), w.argmax(1)] += 255 - w.sum(1)
    q = lambda a, t: np.ascontiguousarray(a, t).tobytes()
    blob = q(np.round((P - lo) / (hi - lo) * 65535), "<u2") + q(I, "<u2")
    blob += q(np.round(N * 127), "i1") + q(np.round(np.sqrt(C) * 255), "u1") + q(w, "u1")
    assert len(P) < 65536
    sh, el, wr, _, _ = f.limbs["arm", -1]; L = f.limb[-1]; r = lambda a: [round(float(x), 5) for x in a]
    meta = dict(count=len(P), tris=len(I), lo=r(lo), hi=r(hi), up=UP, back=BACK, shoulder=r(sh), elbow=r(el), wrist=r(wr), grip=r(GRIP))
    open(f"{public}/driver.bin.gzip", "wb").write(gzip.compress(blob, 9, mtime=0)); json.dump(meta, open(f"{public}/driver.json", "w"))
    print("PACKED", len(P), "corners", len(I), "triangles", len(blob), "->", os.path.getsize(f"{public}/driver.bin.gzip"), "bytes")
    look(P, C, I)


def look(P, C, I):
    """Pictures from the driver's eyes, to judge the figure without the game."""
    import math
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    me = bpy.data.meshes.new("d"); me.from_pydata(np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1).tolist(), [], I.tolist()); me.shade_smooth()
    a = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT"); a.data.foreach_set("color", np.concatenate([C, np.ones((len(C), 1))], 1).astype("f4").ravel())
    o = bpy.data.objects.new("d", me); S = bpy.context.scene; S.collection.objects.link(o)
    bpy.ops.mesh.primitive_cylinder_add(radius=.0145, depth=.123, location=(GRIP[0] - .005, -GRIP[2], GRIP[1]), rotation=(0, math.pi / 2, 0))
    S.render.engine = "BLENDER_WORKBENCH"; S.display.shading.color_type = "VERTEX"; S.display.shading.show_cavity = True; S.display.shading.light = "STUDIO"
    S.render.resolution_x, S.render.resolution_y = 1100, 800
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); S.collection.objects.link(cam); S.camera = cam; cam.data.clip_start = .02
    from mathutils import Vector
    b = lambda v: Vector((v[0], -v[2], v[1]))
    for name, eye, to, fov in (("down", fig_of(0, 2.66, -.06), fig_of(0.02, 2.0, -.36), 75), ("hand", fig_of(.02, 2.5, -.2), GRIP, 32), ("hand2", fig_of(.42, 2.3, -.75), GRIP, 32), ("side", fig_of(1.5, 2.3, -.9), fig_of(0, 2.0, -.15), 45), ("left", fig_of(-.1, 2.5, -.15), fig_of(-.14, 2.1, -.2), 50)):
        cam.location = b(eye); cam.rotation_euler = (b(to) - b(eye)).to_track_quat("-Z", "Y").to_euler(); cam.data.angle = math.radians(fov)
        S.render.filepath = f"{OUT}/look_{name}.png"; bpy.ops.render.render(write_still=True)


if WHAT == "part": one(ARG)
elif WHAT == "names": print("NAMES", *parts(build()))
else: pack(ARG)
