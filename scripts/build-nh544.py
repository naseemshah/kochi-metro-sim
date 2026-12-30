# SPDX-License-Identifier: GPL-3.0-or-later
"""
The course of National Highway 544 between Aluva and Kalamassery, where it leaves the metro's viaduct:
beside Aluva station, round the Container Road junction past Muttom, and over the railway at Kalamassery.

    python3 scripts/build-nh544.py [saved-overpass-reply.json]

Without an argument it asks the public Overpass API. Writes src/world/nh544.json:
  rows   [s, southbound, northbound]: middle of each carriageway, in metres to the right of the driving
         track, every 10 m of chainage inside the three stretches
  roads  mapped roads that osm_corridor.json lacks between Muttom and Kalamassery, in its format
Map data (c) OpenStreetMap contributors, ODbL.

In the rest of this section the viaduct stands in the highway's median, so there the game draws the road
round the viaduct (src/world/roadPlan.ts). The rows run into that road at the ends of each stretch.
"""
import json
import math
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src/world/nh544.json"
LAT0, LON0, EARTH_R = 10.1102298, 76.3493897, 6371000.0
COS0 = math.cos(math.radians(LAT0))
BOX = "10.0500,76.3100,10.1160,76.3600"
KINDS = "motorway|trunk|trunk_link|primary|secondary|tertiary|unclassified|residential|service"
QUERY = f'[out:json][timeout:90];way["highway"~"^({KINDS})$"]({BOX});out tags geom;'

# Middle of a carriageway under the viaduct: see roadPlan.ts
CENTRE, WAY_MID = -1.85, 5.75
SOUTH, NORTH = CENTRE - WAY_MID, CENTRE + WAY_MID
# Each stretch, and how far from its ends the road has left the viaduct for its mapped course
STRETCHES = [(0, 1400, 0, (110, 170)), (5420, 6560, (150, 150), (160, 160)), (6880, 7720, (130, 90), (150, 150))]
STEP = 10
# Room between the middles of the carriageways: beside each other, and with the viaduct's columns between
APART_M, ASTRIDE_M = 11.6, 12.4

track = json.loads((ROOT / "public/data/track_blue_line.json").read_text())["samples"]


def project(q):
    x = math.radians(q["lon"] - LON0) * EARTH_R * COS0
    return x, -math.radians(q["lat"] - LAT0) * EARTH_R


def pose(s):
    i = min(len(track) - 2, int(s // 5))
    a, b, t = track[i], track[i + 1], s / 5 - i
    x, z, tx, tz = (a[k] + (b[k] - a[k]) * t for k in ("x", "z", "tx", "tz"))
    n = math.hypot(tx, tz)
    return x, z, tx / n, tz / n


def crossing(ways, s, want):
    """Right offset at which a carriageway running `want` (1 south, -1 north) passes chainage s."""
    x, z, tx, tz = pose(s)
    hits = []
    for pts in ways:
        for a, b in zip(pts, pts[1:]):
            fa, fb = ((p[0] - x) * tx + (p[1] - z) * tz for p in (a, b))
            if (fa < 0) != (fb < 0) and (1 if fb > fa else -1) == want:
                t = fa / (fa - fb)
                dx, dz = a[0] + (b[0] - a[0]) * t - x, a[1] + (b[1] - a[1]) * t - z
                hits.append(-dx * tz + dz * tx)
    return hits


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def blur(v, n):
    return [sum(v[max(0, min(len(v) - 1, i + k))] for k in range(-n, n + 1)) / (2 * n + 1) for i in range(len(v))]


# Both bridges over the railway at Kalamassery carry northbound traffic in a one-way trial, and southbound
# traffic goes round by HMT Junction. The game keeps to the lasting layout: the eastern one is southbound.
TURNED = {235999995, 925831370, 925831371, 1009907064}
# Side road beside the southbound carriageway past the Container Road junction, which bears the highway's number
SIDE_ROAD = 191523678


def course(elements):
    """The highway's own ways. From the Container Road junction on, its southbound side is mapped as a link."""
    out = []
    for e in elements:
        t = e.get("tags", {})
        if t.get("highway") == "trunk" and t.get("ref") == "NH544" and e["id"] != SIDE_ROAD:
            out.append([project(q) for q in e["geometry"]][:: -1 if e["id"] in TURNED else 1])
        elif t.get("highway") == "trunk_link" and "Kanyakumari" in t.get("name", ""):
            out.append([project(q) for q in e["geometry"]])
    return out


def rows_for(ways, stretch):
    lo, hi, first, last = stretch
    ss = list(range(lo, hi + 1, STEP))
    cols = []
    for k, (want, under) in enumerate(((1, SOUTH), (-1, NORTH))):
        raw, prev = [], None
        for s in ss:
            hits = [h for h in crossing(ways, s, want) if abs(h) < 60]
            if hits:
                prev = min(hits, key=lambda h: abs(h - (prev if prev is not None else h)))
            raw.append(prev if hits else None)
        # Straight on where a side is not mapped
        known = [i for i, r in enumerate(raw) if r is not None]
        for i, r in enumerate(raw):
            if r is None:
                a = max((k for k in known if k < i), default=known[0])
                b = min((k for k in known if k > i), default=known[-1])
                raw[i] = raw[a] + (raw[b] - raw[a]) * ((i - a) / (b - a) if b > a else 0)
        v = blur(blur(raw, 2), 1)
        for i, s in enumerate(ss):
            w = 1.0
            if first:
                w = min(w, smooth((s - lo) / first[k]))
            if last:
                w = min(w, smooth((hi - s) / last[k]))
            v[i] = under + (v[i] - under) * w
        cols.append(v)
    south, north = cols
    if lo == 0:
        # As drawn north of the station
        join_north(ss, south, north)
        # Its ramp stays beside the road under the viaduct
        south = blur([max(v, 11.0) if s <= 930 else v for s, v in zip(ss, south)], 1)
    need = []
    for s, a, b in zip(ss, south, north):
        near = smooth(1 - (abs(a - CENTRE) - 5.6) / 0.6)
        at_end = 1 if (lo > 0 and s - lo < 40) or hi - s < 40 else 0
        need.append(max(0.0, APART_M + (ASTRIDE_M - APART_M) * near - (b - a)) if not at_end else 0.0)
    push = blur([max(need[max(0, i - 2): i + 3]) for i in range(len(need))], 2)
    push = [p * smooth(((s - lo) / 60) if lo else 1) * smooth((hi - s) / 60) for s, p in zip(ss, push)]
    # Beside the viaduct both give way; under it only the northbound side can
    out = []
    for s, a, b, p in zip(ss, south, north, push):
        out.append([s, round(a, 2), round(b + p, 2)])
    return out


def join_north(ss, south, north):
    """Runs into the rows of aluva_north.json, which count along the first stretch of track."""
    rows = json.loads((ROOT / "public/data/aluva_north.json").read_text())["highway"]
    x0, z0, tx, tz = pose(0)
    for col, v in ((1, south), (2, north)):
        pts = [(x0 + tx * r[0] - tz * r[col], z0 + tz * r[0] + tx * r[col]) for r in rows]
        for i, s in enumerate(ss):
            w = 1 - smooth((s - 130) / 80)
            hit = crossing([pts], s, 1) if w > 0 else []
            if hit:
                v[i] += (hit[0] - v[i]) * w


WIDTHS = {"trunk": 9.0, "trunk_link": 6.5, "primary": 13.0, "secondary": 10.0, "tertiary": 7.5, "residential": 5.2, "unclassified": 5.2, "service": 3.8}


def missing_roads(elements, rows):
    known = {tuple(r[3][:2]) for r in json.loads((ROOT / "public/data/osm_corridor.json").read_text())["roads"]}
    near = [(i * 40, p["x"], p["z"]) for i, p in enumerate(track[::8]) if i * 40 < 8200]
    side = {r[0]: r for r in rows}
    out = []
    for e in elements:
        t = e.get("tags", {})
        kind = t.get("highway")
        if kind not in WIDTHS or len(e.get("geometry", [])) < 2:
            continue
        pts = [tuple(round(v, 1) for v in project(q)) for q in e["geometry"]]
        if pts[0] in known:
            continue
        cx, cz = (sum(p[k] for p in pts) / len(pts) for k in (0, 1))
        d2, s = min(((x - cx) ** 2 + (z - cz) ** 2, s) for s, x, z in near)
        if d2 > 280**2 or not (5300 < s < 6700 or (kind == "trunk_link" and 7400 < s < 7700)):
            continue
        # The highway itself comes from the rows
        off = 0
        for x, z in pts:
            q = min(track[:1560], key=lambda p: (p["x"] - x) ** 2 + (p["z"] - z) ** 2)
            r = -(x - q["x"]) * q["tz"] + (z - q["z"]) * q["tx"]
            row = side.get(round(q["s"] / STEP) * STEP, (0, SOUTH, NORTH))
            off = max(off, min(abs(r - row[1]), abs(r - row[2])))
        if kind.startswith("trunk") and off < 7:
            continue
        out.append([s, 7.0 if e["id"] == SIDE_ROAD else WIDTHS[kind], 1 if kind in ("trunk", "trunk_link", "primary", "secondary") else 0, [v for p in pts for v in p]])
    return sorted(out, key=lambda r: r[0])


def main():
    if len(sys.argv) > 1:
        elements = json.loads(Path(sys.argv[1]).read_text())["elements"]
    else:
        req = urllib.request.Request("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": QUERY}).encode(), headers={"User-Agent": "map-data-script/1.0"})
        with urllib.request.urlopen(req, timeout=120) as res:
            elements = json.loads(res.read())["elements"]
    elements = [e for e in elements if e["type"] == "way" and "geometry" in e]
    ways = course(elements)
    rows = [r for z in STRETCHES for r in rows_for(ways, z)]
    roads = missing_roads(elements, rows)
    body = ",\n".join("    " + json.dumps(r) for r in rows)
    lines = ",\n".join("    " + json.dumps(r) for r in roads)
    OUT.write_text(f'{{\n  "source": "OpenStreetMap contributors (ODbL)",\n  "rows": [\n{body}\n  ],\n  "roads": [\n{lines}\n  ]\n}}\n')
    print(f"{len(rows)} rows, {len(roads)} roads, {OUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
