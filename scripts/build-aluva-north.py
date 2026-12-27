# SPDX-License-Identifier: GPL-3.0-or-later
"""
The land beyond the Aluva end of the line, as far as the Marthanda Varma Bridge on NH 544 and its
northern approach: the Periyar's banks, the two carriageways, side roads and buildings.

    python3 scripts/build-aluva-north.py [saved-overpass-reply.json]

Without an argument it asks the public Overpass API. Writes public/data/aluva_north.json.
Map data (c) OpenStreetMap contributors, ODbL.

Positions are in the game's local metres (x east, z south). Inside this script most of the work is
done in (a, r): metres along the first stretch of track from its northern end, and to its right.
"""
import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public/data/aluva_north.json"
LAT0, LON0, EARTH_R = 10.1102298, 76.3493897, 6371000.0
COS0 = math.cos(math.radians(LAT0))
QUERY = """[out:json][timeout:60];
(way["highway"~"^(motorway|trunk|trunk_link|primary|primary_link|secondary|tertiary|tertiary_link|unclassified|residential|service|footway|path|pedestrian)$"](10.1085,76.340,10.1240,76.3600);
way["building"](10.1085,76.340,10.1240,76.3600);
way["natural"="water"](10.105,76.335,10.130,76.370);
relation["natural"="water"](10.105,76.335,10.130,76.370);
way["leisure"](10.1085,76.340,10.1240,76.3600););out geom;"""

track = json.loads((ROOT / "public/data/track_blue_line.json").read_text())["samples"]
P0, P1 = track[0], track[4]
_l = math.hypot(P1["x"] - P0["x"], P1["z"] - P0["z"])
TX, TZ = (P1["x"] - P0["x"]) / _l, (P1["z"] - P0["z"]) / _l
RX, RZ = -TZ, TX


def to_ar(q):
    x = math.radians(q["lon"] - LON0) * EARTH_R * COS0
    z = -math.radians(q["lat"] - LAT0) * EARTH_R
    dx, dz = x - P0["x"], z - P0["z"]
    return dx * TX + dz * TZ, dx * RX + dz * RZ


def to_world(pts):
    out = []
    for a, r in pts:
        out += [round(P0["x"] + TX * a + RX * r, 1), round(P0["z"] + TZ * a + RZ * r, 1)]
    return out


# The river is cut out of the ground inside this box; beyond it the land-cover map takes over.
A0, A1, R0, R1 = -700.0, 420.0, -820.0, 640.0
CELL = 3.0
# The mapped outline is the water's edge; the top of the bank stands this far back from it.
BANK_M = 6.0


def fill(rings, ga, gr):
    """Even-odd fill of closed rings over the grid."""
    inside = np.zeros((len(ga), len(gr)), bool)
    for ring in rings:
        p = np.asarray(ring)
        q = np.roll(p, -1, axis=0)
        for (a0, r0), (a1, r1) in zip(p, q):
            if a0 == a1:
                continue
            rows = np.nonzero((a0 > ga) != (a1 > ga))[0]
            for i in rows:
                r = r0 + (r1 - r0) * (ga[i] - a0) / (a1 - a0)
                inside[i] ^= gr < r
    return inside


def distance(mask):
    """Metres to the nearest cell of the mask, close enough for a few cells around it."""
    n = int(BANK_M / CELL) + 3
    d = np.where(mask, 0.0, 99.0)
    for i in range(-n, n + 1):
        for k in range(-n, n + 1):
            s = math.hypot(i, k) * CELL
            pad = np.pad(mask, n)
            sh = pad[n + i:n + i + mask.shape[0], n + k:n + k + mask.shape[1]]
            d = np.where(sh & (s < d), s, d)
    return d


def contours(f, ga, gr, level):
    """Marching squares; `f` below `level` is inside. Returns closed rings."""
    nxt = {}
    def cut(i0, k0, i1, k1):
        t = (level - f[i0, k0]) / (f[i1, k1] - f[i0, k0])
        return round(ga[i0] + (ga[i1] - ga[i0]) * t, 3), round(gr[k0] + (gr[k1] - gr[k0]) * t, 3)
    for i in range(len(ga) - 1):
        for k in range(len(gr) - 1):
            c = [(i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)]
            v = [f[p] < level for p in c]
            if all(v) or not any(v):
                continue
            starts, ends = [], []
            for e in range(4):
                a, b = c[e], c[(e + 1) % 4]
                if v[e] != v[(e + 1) % 4]:
                    (ends if v[e] else starts).append(cut(*a, *b) if a < b else cut(*b, *a))
            for s, e in zip(starts, ends):
                nxt.setdefault(e, []).append(s)
    rings = []
    while nxt:
        first = next(iter(nxt))
        ring, p = [first], first
        while True:
            opts = nxt[p]
            q = opts.pop()
            if not opts:
                del nxt[p]
            if q == first or q not in nxt:
                break
            ring.append(q)
            p = q
        rings.append(ring)
    return rings


def simplify(ring, step):
    """Even spacing along the ring, lightly rounded."""
    p = np.asarray(ring)
    seg = np.hypot(*(np.roll(p, -1, axis=0) - p).T)
    t = np.concatenate([[0], np.cumsum(seg)])
    n = max(8, int(t[-1] / step))
    at = np.arange(n) * t[-1] / n
    q = np.vstack([p, p[:1]])
    out = np.stack([np.interp(at, t, q[:, 0]), np.interp(at, t, q[:, 1])], 1)
    for _ in range(2):
        out = out * 0.5 + (np.roll(out, 1, axis=0) + np.roll(out, -1, axis=0)) * 0.25
    # The box's own sides stay straight, so that the cut meets the map outside it
    return [(float(np.clip(a, A0, A1)), float(np.clip(r, R0, R1))) for a, r in out]


def main():
    if len(sys.argv) > 1:
        data = json.loads(Path(sys.argv[1]).read_text())
    else:
        req = urllib.request.Request(
            "https://overpass-api.de/api/interpreter",
            data=urllib.parse.urlencode({"data": QUERY}).encode(),
            headers={"User-Agent": "osm-geometry-reader/1.0"},
        )
        data = json.loads(urllib.request.urlopen(req, timeout=90).read())
    ways = {e["id"]: e for e in data["elements"] if e["type"] == "way"}

    # --- River -------------------------------------------------------------------------------
    ga = np.arange(A0 - 30, A1 + 30, CELL)
    gr = np.arange(R0 - 30, R1 + 30, CELL)
    wet = np.zeros((len(ga), len(gr)), bool)
    for e in data["elements"]:
        t = e.get("tags", {})
        if t.get("natural") != "water":
            continue
        if e["type"] == "way":
            wet |= fill([[to_ar(q) for q in e["geometry"]]], ga, gr)
        else:
            wet |= fill([[to_ar(q) for q in m["geometry"]] for m in e["members"] if m.get("geometry")], ga, gr)
    d = distance(wet)
    box = np.maximum.reduce([A0 - ga[:, None] + 0 * gr, ga[:, None] - A1 + 0 * gr, R0 - gr + 0 * ga[:, None], gr - R1 + 0 * ga[:, None]])
    f = np.maximum(d - BANK_M, box)
    river = [simplify(r, 7.0) for r in contours(f, ga, gr, 0.0) if len(r) > 12]

    # --- Highway: right offset of each carriageway for every 10 m along ------------------------
    def chain(ids):
        pts = [to_ar(q) for i in ids for q in ways[i]["geometry"]]
        pts.sort()
        a = np.array([p[0] for p in pts])
        r = np.array([p[1] for p in pts])
        at = np.arange(-630, 261, 10)
        v = np.interp(at, a, r)
        for _ in range(3):
            v[1:-1] = v[1:-1] * 0.5 + (v[:-2] + v[2:]) * 0.25
        return at, v

    corridor = json.loads((ROOT / "public/data/osm_corridor.json").read_text())
    at, south = chain([495106961, 914378939, 255394017, 1010024778, 255394020, 1089787101, 1136764520])
    _, north = chain([255398264, 1015079039, 255394016, 1010024781, 1011198754, 585756179, 1136764521])
    highway = [[int(a), round(float(s), 1), round(float(n), 1)] for a, s, n in zip(at, south, north)]

    # --- Side roads and buildings --------------------------------------------------------------
    known = {tuple(r[3][:2]) for r in corridor["roads"]}
    have = {tuple(b[3][:2]) for b in corridor["buildings"]}
    width = {"trunk_link": 7.0, "primary": 13.0, "primary_link": 7.0, "secondary": 8.0, "tertiary": 6.5, "tertiary_link": 6.0,
             "residential": 5.2, "unclassified": 5.2, "service": 3.8}
    roads, buildings, pitches = [], [], []
    for e in ways.values():
        t = e.get("tags", {})
        pts = [to_ar(q) for q in e.get("geometry", [])]
        if not pts:
            continue
        ca = sum(p[0] for p in pts) / len(pts)
        cr = sum(p[1] for p in pts) / len(pts)
        if not (A0 < ca < 90 and -430 < cr < 470):
            continue
        s = round(max(-620, min(0, ca)))
        w = to_world(pts)
        if t.get("highway") in width and tuple(w[:2]) not in known:
            roads.append([s, width[t["highway"]], 1 if width[t["highway"]] > 9 else 0, w])
        elif "building" in t and tuple(w[:2]) not in have:
            ring = w[:-2]
            if 6 <= len(ring) <= 48:
                kind = t["building"]
                levels = t.get("building:levels")
                h = float(levels) * 3.3 if levels and levels.isdigit() else 14.0 if kind in ("commercial", "hotel", "office", "retail") else 18.0 if kind == "apartments" else 7.2
                tint = 3 if kind in ("commercial", "retail", "office", "hotel") else 1 if kind == "apartments" else e["id"] % 5 if e["id"] % 5 != 3 else 0
                buildings.append([s, round(h, 1), tint, ring])
        elif t.get("leisure") == "pitch":
            pitches.append(w[:-2])

    out = {
        "source": "OpenStreetMap Overpass API (© OpenStreetMap contributors, ODbL)",
        "river": [to_world(r) for r in river],
        "highway": highway,
        "roads": roads,
        "buildings": buildings,
        "pitches": pitches,
    }
    OUT.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
    print(f"{OUT.name}: {OUT.stat().st_size / 1024:.0f} KB,", {k: len(v) for k, v in out.items() if k != "source"},
          "ring points", [len(r) for r in river])


main()
