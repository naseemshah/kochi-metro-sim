#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Main-line railway beside the metro: tracks, stations and platforms from OpenStreetMap (ODbL).

Usage: python3 scripts/build-railway-data.py [saved_overpass_response.json]
Writes public/data/railway.json in the game's local metres (+x east, +z south, origin Aluva).
"""
import json
import math
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
QUERY = """[out:json][timeout:90];
(
way["railway"="rail"](9.93,76.27,10.125,76.375);
node["railway"~"station|halt"](9.93,76.27,10.125,76.375);
way["railway"~"platform|station"](9.93,76.27,10.125,76.375);
way["public_transport"="platform"]["train"](9.93,76.27,10.125,76.375);
way["building"="train_station"](9.93,76.27,10.125,76.375);
);
out geom;"""
REACH_M = 900

src = (ROOT / "scripts/build-track-data.ts").read_text()


def const(name):
    return float(re.search(rf"const {name}\s*=\s*([0-9.]+)", src).group(1))


LON0, LAT0, R = const("ALUVA_LON"), const("ALUVA_LAT"), 6371000.0
COS0 = math.cos(math.radians(LAT0))


def local(lon, lat):
    return (math.radians(lon - LON0) * R * COS0, -math.radians(lat - LAT0) * R)


if len(sys.argv) > 1:
    osm = json.loads(Path(sys.argv[1]).read_text())
else:
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": QUERY}).encode(),
        headers={"User-Agent": "osm-corridor-script/1.0"},
    )
    osm = json.loads(urllib.request.urlopen(req, timeout=120).read())

track = json.loads((ROOT / "public/data/track_blue_line.json").read_text())["samples"]
coarse = track[::6]


def nearest(x, z):
    best = min(coarse, key=lambda p: (p["x"] - x) ** 2 + (p["z"] - z) ** 2)
    return math.hypot(best["x"] - x, best["z"] - z), best["s"]


lines, platforms, stations, buildings = [], [], [], []
seen = set()
for el in osm["elements"]:
    key = (el["type"], el["id"])
    if key in seen:
        continue
    seen.add(key)
    tags = el.get("tags", {})
    if el["type"] == "node":
        x, z = local(el["lon"], el["lat"])
        d, s = nearest(x, z)
        stations.append({"name": tags.get("name:en") or tags.get("name", ""), "x": round(x, 1), "z": round(z, 1), "s": round(s), "d": round(d)})
        continue
    pts = [local(p["lon"], p["lat"]) for p in el["geometry"]]
    near = min(nearest(*p)[0] for p in pts[:: max(1, len(pts) // 12)] + [pts[-1]])
    if near > REACH_M:
        continue
    flat = [round(v, 1) for p in pts for v in p]
    if tags.get("railway") == "rail":
        run, part = [], []
        # Keep only the stretch that can be seen from the metro
        for p in pts:
            if nearest(*p)[0] <= REACH_M:
                part.append(p)
            elif part:
                run.append(part)
                part = []
        if part:
            run.append(part)
        for part in run:
            if len(part) > 1:
                lines.append({
                    "b": 1 if tags.get("bridge") else 0,
                    "y": 1 if tags.get("service") else 0,
                    "p": [round(v, 1) for q in part for v in q],
                })
    elif tags.get("building") == "train_station" or tags.get("railway") == "station":
        buildings.append({"name": tags.get("name:en") or tags.get("name", ""), "p": flat})
    else:
        platforms.append({"area": 1 if pts[0] == pts[-1] and len(pts) > 3 else 0, "ref": tags.get("ref", ""), "p": flat})

out = {
    "source": "OpenStreetMap contributors (ODbL)",
    "lines": lines,
    "platforms": platforms,
    "stations": [s for s in stations if s["d"] <= REACH_M],
    "buildings": buildings,
}
path = ROOT / "public/data/railway.json"
path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False))
print(f"{len(lines)} track pieces, {len(platforms)} platforms, {len(buildings)} buildings, {path.stat().st_size // 1024} kB")
for s in sorted(stations, key=lambda s: s["s"]):
    print(s)
