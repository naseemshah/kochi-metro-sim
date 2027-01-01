# SPDX-License-Identifier: GPL-3.0-or-later
"""
Fetches REAL OpenStreetMap buildings (footprints + levels/heights), roads, rivers/canals,
and parks strictly along the 27.9 km Kochi Metro Blue Line corridor using the public
Overpass API, projects them into local metres matching `track_blue_line.json`,
and writes compact chunked JSON (`public/data/osm_corridor.json`) for 60 FPS streaming.

Roads are taken by their middle point, so some stop where the next one is left out. Afterwards run
`npx tsx scripts/mend-osm-roads.ts <overpass.json>`, which adds the missing pieces.
"""
import json
import math
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path("/Users/siddharthshivkumar/Documents/tech-projects/kochi-metro-game")
STATIONS_PATH = ROOT / "data/processed/stations.json"
TRACK_PATH = ROOT / "data/processed/track_blue_line.json"
OUT_PATH = ROOT / "public/data/osm_corridor.json"

ALUVA_LAT = 10.1102298
ALUVA_LON = 76.3493897
EARTH_R = 6371000.0
COS_LAT0 = math.cos(math.radians(ALUVA_LAT))

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
]


def proj(lon: float, lat: float) -> tuple[float, float]:
    x = math.radians(lon - ALUVA_LON) * EARTH_R * COS_LAT0
    z = -math.radians(lat - ALUVA_LAT) * EARTH_R
    return (round(x, 1), round(z, 1))


def fetch_overpass(query: str, label: str) -> dict:
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for url in OVERPASS_URLS:
        for attempt in range(2):
            try:
                req = urllib.request.Request(
                    url,
                    data=data,
                    headers={"User-Agent": "KochiMetroSimFanPrototype/1.0"},
                )
                with urllib.request.urlopen(req, timeout=65) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    print(f"[{label}] OK from {url}: {len(payload.get('elements', []))} elements")
                    return payload
            except Exception as e:
                last_err = e
                print(f"[{label}] Retry {url} ({attempt+1}): {e}")
                time.sleep(2.5)
    raise RuntimeError(f"Failed Overpass fetch for {label}: {last_err}")


def estimate_height(tags: dict) -> float:
    h_str = tags.get("height", "")
    if h_str:
        try:
            return max(3.5, min(65.0, float(str(h_str).replace("m", "").strip().split()[0])))
        except Exception:
            pass
    lvl_str = tags.get("building:levels", "")
    if lvl_str:
        try:
            return max(3.5, min(65.0, float(str(lvl_str).strip()) * 3.3))
        except Exception:
            pass
    btype = tags.get("building", "")
    if btype in ("commercial", "retail", "office", "mall", "hotel", "hospital"):
        return 14.0
    if btype in ("apartments",):
        return 18.0
    if btype in ("house", "residential", "detached", "semidetached_house"):
        return 7.2
    if btype in ("industrial", "warehouse", "shed"):
        return 9.0
    return 8.5


def point_to_track_dist_sq(px: float, pz: float, samples_sparse: list[tuple[float, float]]) -> tuple[float, int]:
    best_d2 = 1e18
    best_idx = 0
    for i, (tx, tz) in enumerate(samples_sparse):
        d2 = (px - tx) ** 2 + (pz - tz) ** 2
        if d2 < best_d2:
            best_d2 = d2
            best_idx = i
    return best_d2, best_idx


def main():
    stations = json.loads(STATIONS_PATH.read_text(encoding="utf-8"))
    track = json.loads(TRACK_PATH.read_text(encoding="utf-8"))
    # Sparse track samples every 40m for fast corridor filtering
    sparse_pts = [(s["x"], s["z"]) for s in track["samples"][::8]]

    # Group the 25 stations into 5 overlapping corridor segments for fast, reliable Overpass queries
    # Each bbox wraps 5 stations + 320m pad
    buildings_seen = set()
    roads_seen = set()
    waters_seen = set()
    parks_seen = set()

    buildings = []  # [sApprox, heightM, colorIdx, [x0,z0,x1,z1,...]]
    roads = []      # [sApprox, widthM, isMajor, [x0,z0,x1,z1,...]]
    waters = []     # [sApprox, [x0,z0,x1,z1,...]]
    parks = []      # [sApprox, [x0,z0,x1,z1,...]]

    # Pad ~0.0032 deg (~350m)
    pad = 0.0034
    for g_idx in range(0, len(stations), 5):
        sub = stations[g_idx : g_idx + 5]
        s_lat = min(s["lat"] for s in sub) - pad
        n_lat = max(s["lat"] for s in sub) + pad
        w_lon = min(s["lon"] for s in sub) - pad
        e_lon = max(s["lon"] for s in sub) + pad

        q = f"""
        [out:json][timeout:60];
        (
          way["building"]({s_lat:.5f},{w_lon:.5f},{n_lat:.5f},{e_lon:.5f});
          way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service)$"]({s_lat:.5f},{w_lon:.5f},{n_lat:.5f},{e_lon:.5f});
          way["natural"="water"]({s_lat:.5f},{w_lon:.5f},{n_lat:.5f},{e_lon:.5f});
          way["waterway"~"^(river|riverbank|canal)$"]({s_lat:.5f},{w_lon:.5f},{n_lat:.5f},{e_lon:.5f});
          way["leisure"="park"]({s_lat:.5f},{w_lon:.5f},{n_lat:.5f},{e_lon:.5f});
          way["landuse"~"^(grass|forest|orchard|meadow|recreation_ground)$"]({s_lat:.5f},{w_lon:.5f},{n_lat:.5f},{e_lon:.5f});
        );
        out geom;
        """
        payload = fetch_overpass(q, f"seg{g_idx//5 + 1}")
        for el in payload.get("elements", []):
            if el.get("type") != "way":
                continue
            wid = el["id"]
            tags = el.get("tags", {})
            geom = el.get("geometry", [])
            if len(geom) < 2:
                continue
            pts = [proj(p["lon"], p["lat"]) for p in geom]
            cx = sum(p[0] for p in pts) / len(pts)
            cz = sum(p[1] for p in pts) / len(pts)
            d2, near_i = point_to_track_dist_sq(cx, cz, sparse_pts)
            s_approx = round(near_i * 40)

            # Buildings: keep strictly within 220m of corridor (and exclude tiny < 3-point artifacts)
            if "building" in tags and wid not in buildings_seen:
                if d2 <= 220 ** 2 and len(pts) >= 4:
                    buildings_seen.add(wid)
                    # Strip duplicate closing vertex if present
                    ring = pts[:-1] if pts[0] == pts[-1] else pts
                    if len(ring) >= 3 and len(ring) <= 24:
                        h = round(estimate_height(tags), 1)
                        btype = tags.get("building", "")
                        if btype in ("commercial", "retail", "office", "mall", "hotel"):
                            cidx = 3
                        elif btype in ("apartments",):
                            cidx = 1
                        elif wid % 5 == 0:
                            cidx = 2
                        elif wid % 3 == 0:
                            cidx = 4
                        else:
                            cidx = 0
                        flat = []
                        for x, z in ring:
                            flat.extend([x, z])
                        buildings.append([s_approx, h, cidx, flat])
                continue

            # Roads: keep within 280m of corridor
            hw = tags.get("highway")
            if hw and wid not in roads_seen:
                if d2 <= 280 ** 2:
                    roads_seen.add(wid)
                    width = (
                        18.0 if hw in ("motorway", "trunk")
                        else 13.0 if hw == "primary"
                        else 10.0 if hw == "secondary"
                        else 7.5 if hw == "tertiary"
                        else 5.2 if hw in ("residential", "unclassified")
                        else 3.8
                    )
                    major = 1 if hw in ("motorway", "trunk", "primary", "secondary") else 0
                    flat = []
                    # Every other point of a long road, but always its last one, where it meets the next road
                    kept = pts[::2] + ([pts[-1]] if len(pts) % 2 == 0 else []) if len(pts) > 20 else pts
                    for x, z in kept:
                        flat.extend([x, z])
                    if len(flat) >= 4:
                        roads.append([s_approx, width, major, flat])
                continue

            # Waterways (Periyar River, Edappally/Perandoor/Chambakkara canals!)
            if (tags.get("natural") == "water" or tags.get("waterway") in ("riverbank", "river", "canal")) and wid not in waters_seen:
                if d2 <= 420 ** 2 and len(pts) >= 4 and pts[0] == pts[-1]:
                    waters_seen.add(wid)
                    ring = pts[:-1]
                    if len(ring) >= 3 and len(ring) <= 60:
                        flat = []
                        for x, z in ring:
                            flat.extend([x, z])
                        waters.append([s_approx, flat])
                continue

            # Parks & greenery patches
            if (tags.get("leisure") == "park" or tags.get("landuse") in ("grass", "forest", "orchard", "meadow", "recreation_ground")) and wid not in parks_seen:
                if d2 <= 320 ** 2 and len(pts) >= 4 and pts[0] == pts[-1]:
                    parks_seen.add(wid)
                    ring = pts[:-1]
                    if len(ring) >= 3 and len(ring) <= 45:
                        flat = []
                        for x, z in ring:
                            flat.extend([x, z])
                        parks.append([s_approx, flat])
        time.sleep(0.8)

    out = {
        "meta": {
            "source": "OpenStreetMap Overpass API (© OpenStreetMap contributors, ODbL)",
            "counts": {
                "buildings": len(buildings),
                "roads": len(roads),
                "waters": len(waters),
                "parks": len(parks),
            },
        },
        "buildings": buildings,
        "roads": roads,
        "waters": waters,
        "parks": parks,
    }
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(out, separators=(",", ":"))
    OUT_PATH.write_text(raw, encoding="utf-8")
    print(f"SAVED {OUT_PATH}: {len(raw)/1024:.1f} KB — {out['meta']['counts']}")


if __name__ == "__main__":
    main()
