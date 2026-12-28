# SPDX-License-Identifier: GPL-3.0-or-later
"""Sculpts, reduces and bakes the crowd.

    Blender -b --python build_people.py -- <out_dir> figure <name> [<name> ...]
    Blender -b --python build_people.py -- <out_dir> pack <public_dir>

`figure` writes one .npz plus its baked images; `pack` joins them into people.bin, people.json and
the two texture sheets the game loads. `run.sh` does the lot.
"""
import json
import os
import sys
import time

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cast import CAST, make, parts  # noqa: E402
from sculpt import mesh  # noqa: E402

TILE = 512
DENSITY = {"head": 3.0, "hair": 1.15, "arm1": 1.25, "arm-1": 1.25, "cap": 1.5, "chest": 0.8}


def to_blender(p):
    return np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)


def from_blender(p):
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)


def make_obj(name, pts, quads, col=None):
    me = bpy.data.meshes.new(name)
    q = np.asarray(quads).astype("i4")
    me.vertices.add(len(pts))
    me.vertices.foreach_set("co", to_blender(pts).astype("f4").ravel())
    me.loops.add(q.size)
    me.loops.foreach_set("vertex_index", q.ravel())
    me.polygons.add(len(q))
    me.polygons.foreach_set("loop_start", np.arange(len(q), dtype="i4") * 4)
    me.update(calc_edges=True)
    if col is not None:
        a = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        a.data.foreach_set("color", np.concatenate([col, np.ones((len(col), 1))], 1).astype("f4").ravel())
    me.shade_smooth()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def select(objs, active):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


def reduce_to(o, tris):
    m = o.modifiers.new("d", "DECIMATE")
    m.use_collapse_triangulate = True
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    m.ratio = min(1, tris / n)
    select([o], o)
    bpy.ops.object.modifier_apply(modifier="d")


def unwrap(o, name, fig):
    """Heads get one cylindrical island with the seam at the back; everything else is split by angle."""
    me = o.data
    if name == "head":
        uv = me.uv_layers.new(name="UVMap")
        co = np.empty(len(me.vertices) * 3, "f4")
        me.vertices.foreach_get("co", co)
        p = from_blender(co.reshape(-1, 3)) / fig.scale
        q = (p - fig.head_at) @ fig.head_rot
        a = np.arctan2(q[:, 0], q[:, 2] + 0.02)
        for poly in me.polygons:
            ang = np.array([a[v] for v in poly.vertices])
            if ang.max() - ang.min() > np.pi:
                ang = np.where(ang < 0, ang + 2 * np.pi, ang)
            for li, v, t in zip(poly.loop_indices, poly.vertices, ang):
                uv.data[li].uv = (t * 0.078, q[v, 1])
        return
    select([o], o)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")


def uv_scale(o, target):
    """Sets how many UV units a metre of surface gets."""
    me = o.data
    me.calc_loop_triangles()
    uv = np.empty(len(me.loops) * 2, "f4")
    me.uv_layers.active.data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    t = np.array([lt.loops for lt in me.loop_triangles])
    a, b, c = uv[t[:, 0]], uv[t[:, 1]], uv[t[:, 2]]
    ua = np.abs((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]).sum() / 2
    sa = sum(lt.area for lt in me.loop_triangles)
    uv = uv * (target * np.sqrt(sa / max(ua, 1e-9)))
    me.uv_layers.active.data.foreach_set("uv", uv.astype("f4").ravel())


def drop_hidden(objs):
    """Deletes faces that cannot be seen from any side: linings, caps, skin under clothes and hair.

    A face counts as seen if any of seven points on it is, and every face touching a seen one is
    kept as well, so no gap can open where one layer meets the next.
    """
    import bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    verts, tris = [], []
    for o in objs:
        base = len(verts)
        verts += [v.co.copy() for v in o.data.vertices]
        tris += [tuple(base + i for i in p.vertices) for p in o.data.polygons]
    tree = BVHTree.FromPolygons(verts, tris)
    n = 96
    k = np.arange(n) + 0.5
    ph, y = np.pi * (1 + 5 ** 0.5) * k, 1 - 2 * k / n
    r = np.sqrt(1 - y * y)
    dirs = [Vector(d) for d in np.stack([np.cos(ph) * r, np.sin(ph) * r, y], 1)]
    mix = [(1, 1, 1), (8, 1, 1), (1, 8, 1), (1, 1, 8), (5, 5, 1), (1, 5, 5), (5, 1, 5)]
    for o in objs:
        co = o.data.vertices
        seen_verts = set()
        for p in o.data.polygons:
            a, b, c = (co[i].co for i in p.vertices[:3])
            out = [d for d in dirs if d.dot(p.normal) > 0.03]
            for u, v, w in mix:
                start = (a * u + b * v + c * w) / (u + v + w) + p.normal * 0.0008
                if any(tree.ray_cast(start, d, 1.5)[0] is None for d in out):
                    seen_verts.update(p.vertices)
                    break
        gone = [p.index for p in o.data.polygons if not any(i in seen_verts for i in p.vertices)]
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in gone], context="FACES")
        bm.to_mesh(o.data)
        bm.free()


COVERS = {"shirt": ("trousers", "mundu", "chest"), "top": ("trousers", "chest"), "kurta": ("leggings", "chest"), "saree": ("foot1", "foot-1"),
          "mundu": ("foot1", "foot-1"), "trousers": ("foot1", "foot-1"), "leggings": ("foot1", "foot-1")}


def tears(name, low, seated):
    """Finds inner faces that poke through the garment over them once the meshes are reduced.

    A tucked-in shirt and a sitter's lap are meant to show the trousers, so those pairs are skipped.
    Where the cloth lies directly beneath such a face, the face goes. Returns how many remain.
    """
    import bmesh
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    bad = 0
    for outer, inners in COVERS.items():
        o = low.get(outer)
        if not o:
            continue
        o.data.calc_loop_triangles()
        ov = [v.co.copy() for v in o.data.vertices]
        tree = BVHTree.FromPolygons(ov, [tuple(t.vertices) for t in o.data.loop_triangles])
        hem = min(v.z for v in ov) + 0.03
        for inner in inners:
            i = low.get(inner)
            if not i or (outer == "shirt" and "belt" in low) or (seated and inner == "trousers"):
                continue
            n, poke = 0, []
            top = 1.33
            for t in i.data.polygons:
                c, nn = t.center, Vector((t.normal.x, t.normal.y, 0))
                if not hem < c.z < top or nn.length < 0.6 or (outer == "kurta" and abs(c.x) > 0.09 and abs(c.y) < 0.05):
                    continue
                if tree.ray_cast(c, nn.normalized(), 0.15)[0] is None:
                    if tree.ray_cast(c, -nn.normalized(), 0.03)[0] is None:
                        n += 1
                    else:
                        poke.append(t.index)
            if poke:
                bm = bmesh.new()
                bm.from_mesh(i.data)
                bm.faces.ensure_lookup_table()
                bmesh.ops.delete(bm, geom=[bm.faces[k] for k in poke], context="FACES")
                bm.to_mesh(i.data)
                bm.free()
            if n:
                print("TEAR", name, inner, "through", outer, n, flush=True)
                bad += n
    return bad


def bake_setup():
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.use_denoising = False
    s.render.bake.use_selected_to_active = True
    s.render.bake.cage_extrusion = 0.008
    s.render.bake.max_ray_distance = 0.020
    s.render.bake.margin = 6
    s.render.bake.use_pass_direct = False
    s.render.bake.use_pass_indirect = False
    s.render.bake.use_pass_color = True


def build(name, out):
    t0 = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fig, garments = make(name)
    src = bpy.data.materials.new("src")
    src.use_nodes = True
    v = src.node_tree.nodes.new("ShaderNodeVertexColor")
    v.layer_name = "Col"
    src.node_tree.links.new(v.outputs[0], src.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    hi, lo = [], []
    for pname, fn, bb, step, paint, tint, tris in parts(fig, garments):
        pts, quads = mesh(fn, bb[0], bb[1], step)
        if len(pts) < 8:
            print("EMPTY", name, pname)
            continue
        col = np.clip(paint(pts.astype("f4"), fig), 0, 1)
        h = make_obj("hi_" + pname, pts * fig.scale, quads, col)
        h.data.materials.append(src)
        hi.append(h)
        l = make_obj("lo_" + pname, pts * fig.scale, quads)
        reduce_to(l, tris)
        a = l.data.attributes.new("tint", "FLOAT", "POINT")
        a.data.foreach_set("value", np.full(len(l.data.vertices), float(tint), "f4"))
        g = l.data.attributes.new("gloss", "FLOAT", "POINT")
        g.data.foreach_set("value", np.full(len(l.data.vertices), 1.0 if pname == "hair" or pname.startswith("shoe") else 0.0, "f4"))
        lo.append(l)
    holes = tears(name, {o.name[3:]: o for o in lo}, fig.sit)
    drop_hidden(lo)
    for l in [o for o in lo if not len(o.data.polygons)]:
        lo.remove(l)
        bpy.data.objects.remove(l)
    for l in lo:
        unwrap(l, l.name[3:], fig)
        l.data.uv_layers.active.name = "UVMap"
        uv_scale(l, DENSITY.get(l.name[3:], 1.0))
    select(lo, lo[0])
    bpy.ops.object.join()
    low = bpy.context.view_layer.objects.active
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin=0.006, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    low.data.shade_smooth()
    t1 = time.time()

    m = bpy.data.materials.new("low")
    m.use_nodes = True
    node = m.node_tree.nodes.new("ShaderNodeTexImage")
    m.node_tree.nodes.active = node
    low.data.materials.clear()
    low.data.materials.append(m)
    bake_setup()
    bpy.context.scene.world = bpy.data.worlds.new("w")
    img = {}
    for kind, samples in (("DIFFUSE", 2), ("NORMAL", 2), ("AO", 20)):
        im = bpy.data.images.new(kind, TILE, TILE, alpha=False, float_buffer=True)
        im.colorspace_settings.name = "Non-Color"
        node.image = im
        bpy.context.scene.cycles.samples = samples
        select(hi + [low], low)
        bpy.ops.object.bake(type=kind)
        px = np.empty(TILE * TILE * 4, "f4")
        im.pixels.foreach_get(px)
        img[kind] = px.reshape(TILE, TILE, 4)[..., :3].copy()

    lods = []
    for ratio in (1.0, 0.17):
        o = low
        if ratio < 1:
            o = low.copy()
            o.data = low.data.copy()
            bpy.context.collection.objects.link(o)
            reduce_to(o, int(sum(len(p.vertices) - 2 for p in low.data.polygons) * ratio))
        me = o.data
        me.calc_loop_triangles()
        n = len(me.loops)
        vi = np.empty(n, "i4")
        me.loops.foreach_get("vertex_index", vi)
        co = np.empty(len(me.vertices) * 3, "f4")
        me.vertices.foreach_get("co", co)
        no = np.empty(n * 3, "f4")
        me.corner_normals.foreach_get("vector", no)
        uv = np.empty(n * 2, "f4")
        me.uv_layers.active.data.foreach_get("uv", uv)
        ti = np.empty(len(me.vertices), "f4")
        me.attributes["tint"].data.foreach_get("value", ti)
        gl = np.empty(len(me.vertices), "f4")
        me.attributes["gloss"].data.foreach_get("value", gl)
        P = from_blender(co.reshape(-1, 3))[vi]
        N = from_blender(no.reshape(-1, 3))
        rows = np.concatenate([P, N, uv.reshape(-1, 2), ti[vi, None], gl[vi, None]], 1).astype("f4")
        key = np.round(rows * np.array([2e4] * 3 + [60] * 3 + [4096] * 2 + [1, 1])).astype("i8")
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        tri = inv.reshape(-1)[np.array([lt.loops for lt in me.loop_triangles])]
        lods.append((rows[first], tri))
    bones = {}
    for (kind, s), v in fig.limbs.items():
        bones[f"{kind}{'L' if s == 1 else 'R'}"] = [list(map(float, np.array(j) * fig.scale)) for j in v[:3]]
    np.savez_compressed(os.path.join(out, name + ".npz"), v0=lods[0][0], t0=lods[0][1], v1=lods[1][0], t1=lods[1][1],
                        diff=img["DIFFUSE"].astype("f2"), norm=img["NORMAL"].astype("f2"), ao=img["AO"][..., 0].astype("f2"),
                        meta=json.dumps({"walk": bool(fig.rest), "sit": bool(fig.sit), "floor": float(fig.floor * fig.scale), "hip": float(0.895 * fig.scale), "bones": bones, "neck": list(map(float, fig.neck * fig.scale))}))
    print(f"BUILT {name} tears {holes} hi {len(lods[0][1])} tris lo {len(lods[1][1])} sculpt {t1 - t0:.0f}s bake {time.time() - t1:.0f}s", flush=True)


def srgb(x):
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)


def pack(out, public):
    n = 5
    rows = (len(CAST) + n - 1) // n
    colour = np.zeros((rows * TILE, n * TILE, 4), "f4")
    normal = np.zeros((rows * TILE, n * TILE, 4), "f4")
    colour[..., 3] = normal[..., 3] = 1
    normal[..., :3] = (0.5, 0.5, 1)
    blob, index = bytearray(), {"people": []}

    def put(a):
        while len(blob) % 4:
            blob.append(0)
        at = len(blob)
        blob.extend(a.tobytes())
        return at

    for i, name in enumerate(CAST):
        d = np.load(os.path.join(out, name + ".npz"))
        cx, cy = i % n, i // n
        s = (slice(cy * TILE, (cy + 1) * TILE), slice(cx * TILE, (cx + 1) * TILE))
        ao = np.clip(d["ao"].astype("f4"), 0, 1)
        colour[s][..., :3] = srgb(np.clip(d["diff"].astype("f4") * (0.30 + 0.70 * ao[..., None] ** 1.15), 0, 1))
        normal[s][..., :3] = np.clip(d["norm"].astype("f4"), 0, 1)
        meta = json.loads(str(d["meta"]))
        entry = {"name": name, **meta, "lod": []}
        for k in (0, 1):
            v, t = d[f"v{k}"], d[f"t{k}"]
            uv = (v[:, 6:8] + [cx, cy]) / [n, rows]
            entry["lod"].append({
                "count": len(v), "tris": len(t),
                "pos": put(np.round(v[:, :3] / 2 * 32767).astype("<i2")),
                "nor": put(np.concatenate([np.round(v[:, 3:6] * 127), np.zeros((len(v), 1))], 1).astype("i1")),
                "uv": put(np.round(np.clip(uv, 0, 1) * 65535).astype("<u2")),
                "mask": put(np.round(v[:, 8:10] * 255).astype("u1")),
                "idx": put(t.astype("<u2")),
            })
        index["people"].append(entry)
    os.makedirs(public, exist_ok=True)
    open(os.path.join(public, "people.bin"), "wb").write(bytes(blob))
    json.dump(index, open(os.path.join(public, "people.json"), "w"), separators=(",", ":"))
    for fname, a, q in (("people_colour.webp", colour, 88), ("people_normal.webp", normal, 86)):
        im = bpy.data.images.new(fname, n * TILE, rows * TILE, alpha=False)
        im.colorspace_settings.name = "Non-Color"
        im.pixels.foreach_set(a.ravel())
        im.filepath_raw = os.path.join(public, fname)
        im.file_format = "WEBP"
        im.save(quality=q)
    print("PACKED", len(blob) // 1024, "kB")


args = sys.argv[sys.argv.index("--") + 1:]
if args[1] == "figure":
    for who in args[2:]:
        build(who, args[0])
else:
    pack(args[0], args[2])
