# SPDX-License-Identifier: GPL-3.0-or-later
"""
Fetches and bakes REAL multi-source open geospatial scenery layers for the
Kochi Metro Blue Line corridor into compact, browser-ready streaming assets:

1. Copernicus GLO-30 DEM (© DLR and Airbus, AWS Open Data)
   -> public/data/dem_kochi.bin (Int16 metres * 10, compact elevation grid)
2. ESA WorldCover 10m 2021 v200 (AWS Open Data)
   -> public/data/worldcover_kochi.bin (Uint8 UN-FAO class codes)
3. Microsoft Global ML Building Footprints (ODbL, Azure Blob)
   -> public/data/ms_buildings.json (deduplicated against existing OSM footprints!)
4. Shared grid metadata
   -> public/data/geo_meta.json

All coordinates are projected to the exact same local-metre frame as `track_blue_line.json`
(origin: Aluva 10.1102298 N, 76.3493897 E; +X east, +Z south).
"""
import csv
import gzip
import json
import math
import subprocess
import sys
import urllib.request
from pathlib import Path
import numpy as np

ROOT = Path("/Users/siddharthshivkumar/Documents/tech-projects/kochi-metro-game")
TRACK_PATH = ROOT / "data/processed/track_blue_line.json"
OSM_PATH = ROOT / "public/data/osm_corridor.json"
OUT_DIR = ROOT / "public/data"
TMP_DIR = Path("/Users/siddharthshivkumar/.gemini/antigravity-cli/brain/fc7b55db-9834-4537-92ef-bb57cbc47bac/scratch/geo_tmp")

ALUVA_LAT = 10.1102298
ALUVA_LON = 76.3493897
EARTH_R = 6371000.0
COS_LAT0 = math.cos(math.radians(ALUVA_LAT))

# Wide bounding box wrapping Aluva -> Thrippunithura + surrounding Ernakulam / Vembanad / Kakkanad hills
MIN_LON, MAX_LON = 76.220, 76.440
MIN_LAT, MAX_LAT = 9.880, 10.165


def proj(lon: float, lat: float) -> tuple[float, float]:
    x = math.radians(lon - ALUVA_LON) * EARTH_R * COS_LAT0
    z = -math.radians(lat - ALUVA_LAT) * EARTH_R
    return (round(x, 1), round(z, 1))


def latlon_to_quadkey(lat: float, lon: float, zoom: int = 9) -> str:
    sin_lat = math.sin(math.radians(lat))
    n = 1 << zoom
    tx = int((lon + 180.0) / 360.0 * n)
    ty = int((0.5 - math.log((1.0 + sin_lat) / (1.0 - sin_lat)) / (4.0 * math.pi)) * n)
    qk = []
    for i in range(zoom, 0, -1):
        digit = 0
        mask = 1 << (i - 1)
        if tx & mask:
            digit += 1
        if ty & mask:
            digit += 2
        qk.append(str(digit))
    return "".join(qk)


def fetch_copernicus_dem() -> dict:
    print("1/3 Fetching Copernicus GLO-30 DEM via GDAL /vsicurl/...")
    t_n09 = "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N09_00_E076_00_DEM/Copernicus_DSM_COG_10_N09_00_E076_00_DEM.tif"
    t_n10 = "/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N10_00_E076_00_DEM/Copernicus_DSM_COG_10_N10_00_E076_00_DEM.tif"
    vrt_path = TMP_DIR / "dem.vrt"
    tif_path = TMP_DIR / "dem_kochi.tif"
    env = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif"}

    import os
    full_env = {**os.environ, **env}

    cols, rows = 220, 280
    subprocess.run(
        ["gdalbuildvrt", "-overwrite", str(vrt_path), t_n09, t_n10],
        check=True,
        env=full_env,
    )
    subprocess.run(
        [
            "gdalwarp", "-overwrite",
            "-te", str(MIN_LON), str(MIN_LAT), str(MAX_LON), str(MAX_LAT),
            "-ts", str(cols), str(rows),
            "-r", "bilinear",
            "-ot", "Float32",
            str(vrt_path), str(tif_path),
        ],
        check=True,
        env=full_env,
    )
    # Dump raw Float32 via gdal_translate to ENVI/BSQ flat bytes (no rasterio needed!)
    raw_path = TMP_DIR / "dem_kochi.flt"
    subprocess.run(
        ["gdal_translate", "-of", "EHdr", "-ot", "Float32", str(tif_path), str(raw_path)],
        check=True,
    )
    arr = np.fromfile(raw_path, dtype="<f4").reshape((rows, cols))
    # Clamp tiny negative sea noise to 0.0 and NaNs to 0.0
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    arr = np.clip(arr, -2.0, 400.0)
    print(f"    DEM shape={arr.shape}, min={arr.min():.1f}m, p50={np.median(arr):.1f}m, max={arr.max():.1f}m")

    # Pack as Int16 decimetres (0.1m accuracy!)
    dem_i16 = np.round(arr * 10.0).astype("<i2")
    out_bin = OUT_DIR / "dem_kochi.bin"
    dem_i16.tofile(out_bin)
    print(f"    Saved {out_bin} ({out_bin.stat().st_size / 1024:.1f} KB)")
    return {"cols": cols, "rows": rows, "scale": 0.1, "minElevM": round(float(arr.min()), 2), "maxElevM": round(float(arr.max()), 2)}


def fetch_esa_worldcover() -> dict:
    print("2/3 Fetching ESA WorldCover 10m 2021 v200 via GDAL /vsicurl/...")
    src = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N09E075_Map.tif"
    tif_path = TMP_DIR / "wc_kochi.tif"
    raw_path = TMP_DIR / "wc_kochi.bil"
    import os
    full_env = {**os.environ, "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif"}

    cols, rows = 352, 448
    subprocess.run(
        [
            "gdal_translate",
            "-projwin", str(MIN_LON), str(MAX_LAT), str(MAX_LON), str(MIN_LAT),
            "-outsize", str(cols), str(rows),
            "-r", "nearest",
            "-ot", "Byte",
            src, str(tif_path),
        ],
        check=True,
        env=full_env,
    )
    subprocess.run(["gdal_translate", "-of", "EHdr", "-ot", "Byte", str(tif_path), str(raw_path)], check=True)
    arr = np.fromfile(raw_path, dtype=np.uint8).reshape((rows, cols))
    vals, cnts = np.unique(arr, return_counts=True)
    stats = {int(v): int(c) for v, c in zip(vals, cnts)}
    print(f"    WorldCover shape={arr.shape}, classes={stats}")

    out_bin = OUT_DIR / "worldcover_kochi.bin"
    arr.tofile(out_bin)
    print(f"    Saved {out_bin} ({out_bin.stat().st_size / 1024:.1f} KB)")
    return {"cols": cols, "rows": rows, "classes": stats}


def simplify_ring(ring: list[tuple[float, float]]) -> list[tuple[float, float]]:
    if len(ring) <= 10:
        return ring
    step = max(1, len(ring) // 10)
    out = ring[::step]
    return out[:12]


def fetch_microsoft_buildings() -> dict:
    print("3/3 Fetching Microsoft Global ML Building Footprints (ODbL)...")
    track = json.loads(TRACK_PATH.read_text(encoding="utf-8"))
    sparse_pts = [(s["x"], s["z"]) for s in track["samples"][::8]]  # every 40m

    # Spatial grid index of existing OSM buildings (8m cells, direct overlap only — avoids carving 42m holes!)
    osm = json.loads(OSM_PATH.read_text(encoding="utf-8"))
    osm_cells = set()
    for _, _, _, flat in osm["buildings"]:
        n = len(flat) >> 1
        cx = sum(flat[0::2]) / n
        cz = sum(flat[1::2]) / n
        osm_cells.add((int(cx // 9), int(cz // 9)))

    # Build sparse spatial hash of track corridor (cell size 160m) for fast filtering up to 380m out
    track_grid: dict[tuple[int, int], list[tuple[int, float, float]]] = {}
    for i, (tx, tz) in enumerate(sparse_pts):
        gx, gz = int(tx // 160), int(tz // 160)
        for dx in range(-3, 4):
            for dz in range(-3, 4):
                track_grid.setdefault((gx + dx, gz + dz), []).append((i * 40, tx, tz))

    # Compute exact zoom-9 quadkeys covering ENTIRE Kochi corridor (west Ernakulam + east Aluva/Thrippunithura!)
    qks = set()
    for lat in (9.93, 10.02, 10.12):
        for lon in (76.26, 76.30, 76.33, 76.37):
            qks.add(latlon_to_quadkey(lat, lon, 9))
    print(f"    Kochi zoom-9 quadkeys: {sorted(qks)}")

    # Download manifest CSV
    manifest_url = "https://bfppub.blob.core.windows.net/$web/2026-07-24/dataset-links.csv"
    manifest_path = TMP_DIR / "ms_dataset_links.csv"
    if not manifest_path.exists():
        req = urllib.request.Request(manifest_url, headers={"User-Agent": "KochiMetroSimFanPrototype/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            manifest_path.write_bytes(r.read())

    matched_urls = []
    with manifest_path.open("r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            qk = str(row.get("QuadKey", "")).strip()
            loc = str(row.get("Location", "")).strip()
            if qk in qks and ("India" in loc or not matched_urls or qk in qks):
                matched_urls.append((loc, qk, row["Url"]))

    # Keep India rows first, dedup by Url
    seen_u = set()
    urls_to_fetch = []
    for loc, qk, u in matched_urls:
        if u not in seen_u and "India" in loc:
            seen_u.add(u)
            urls_to_fetch.append((loc, qk, u))
    if not urls_to_fetch:
        urls_to_fetch = matched_urls[:2]

    print(f"    Matched {len(urls_to_fetch)} Microsoft tile(s): {[(l, q) for l, q, _ in urls_to_fetch]}")

    buildings = []  # [sApprox, heightM, colorIdx, roofStyle, [x0,z0,...]]
    seen_ms_cells = set()
    MAX_KEEP = 11000

    for loc, qk, url in urls_to_fetch:
        tile_gz = TMP_DIR / f"ms_{qk}.csv.gz"
        if not tile_gz.exists():
            print(f"    Downloading {loc} {qk} -> {url}")
            req = urllib.request.Request(url, headers={"User-Agent": "KochiMetroSimFanPrototype/1.0"})
            with urllib.request.urlopen(req, timeout=180) as r, tile_gz.open("wb") as out:
                while True:
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    out.write(chunk)
        print(f"    Scanning {tile_gz.name} ({tile_gz.stat().st_size / (1024*1024):.1f} MB)...")

        scanned = 0
        kept_here = 0
        with gzip.open(tile_gz, "rt", encoding="utf-8", errors="ignore") as gz:
            for line in gz:
                scanned += 1
                if not line.strip():
                    continue
                try:
                    feat = json.loads(line)
                except Exception:
                    continue
                geom = feat.get("geometry")
                if not geom or geom.get("type") != "Polygon":
                    continue
                coords = geom["coordinates"][0]
                if len(coords) < 4:
                    continue
                # Quick bbox pre-check in degrees before projecting!
                lon0, lat0 = coords[0][0], coords[0][1]
                if lon0 < 76.265 or lon0 > 76.385 or lat0 < 9.930 or lat0 > 10.130:
                    continue

                pts = [proj(c[0], c[1]) for c in coords[:-1]]
                n = len(pts)
                if n < 3:
                    continue
                cx = sum(p[0] for p in pts) / n
                cz = sum(p[1] for p in pts) / n

                # Deduplicate against OSM buildings & already-kept MS footprints
                cell = (int(cx // 9), int(cz // 9))
                if cell in osm_cells or cell in seen_ms_cells:
                    continue

                candidates = track_grid.get((int(cx // 160), int(cz // 160)))
                if not candidates:
                    continue
                best_d2 = 1e18
                best_s = 0
                for s_val, tx, tz in candidates:
                    d2 = (cx - tx) ** 2 + (cz - tz) ** 2
                    if d2 < best_d2:
                        best_d2 = d2
                        best_s = s_val
                if best_d2 > 340.0 ** 2:
                    continue

                # Skip ultra-tiny sheds (< 4m x 4m) to keep browser draw super clean & fast!
                xs = [p[0] for p in pts]
                zs = [p[1] for p in pts]
                bw = max(xs) - min(xs)
                bd = max(zs) - min(zs)
                area_approx = bw * bd
                if area_approx < 26.0 or max(bw, bd) > 140.0:
                    continue

                props = feat.get("properties") or {}
                raw_h = props.get("height")
                if raw_h and float(raw_h) > 1.5:
                    h = max(3.6, min(48.0, float(raw_h)))
                else:
                    # Realistic Kochi urban/suburban height distribution based on footprint size & location
                    hseed = ((abs(int(cx * 73 + cz * 131)) % 100) / 100.0)
                    is_urban_core = 7000 <= best_s <= 23500
                    if area_approx > 450:
                        h = (13.0 if is_urban_core else 9.5) + hseed * (14.0 if is_urban_core else 7.0)
                    elif area_approx > 180:
                        h = (7.2 if is_urban_core else 6.4) + hseed * (9.5 if is_urban_core else 4.8)
                    else:
                        h = 4.2 + hseed * 4.4

                # Roof style: 1 = Kerala Mangalore-tile pitched roof for low-rise compact houses!
                roof_style = 1 if (h <= 8.2 and area_approx <= 220 and (abs(int(cx + cz)) % 3 != 0)) else 0
                cidx = abs(int(cx * 3 + cz * 7)) % 5

                ring = simplify_ring(pts)
                if len(ring) < 3:
                    continue
                flat = []
                for x, z in ring:
                    flat.extend([x, z])
                buildings.append([round(best_s), round(h, 1), cidx, roof_style, flat])
                seen_ms_cells.add(cell)
                kept_here += 1
                if len(buildings) >= MAX_KEEP:
                    break
        print(f"    Scanned {scanned} features, kept {kept_here} new deduplicated buildings (total {len(buildings)})")
        if len(buildings) >= MAX_KEEP:
            break

    out_path = OUT_DIR / "ms_buildings.json"
    payload = {
        "meta": {
            "source": "Microsoft Global ML Building Footprints (ODbL)",
            "count": len(buildings),
        },
        "buildings": buildings,
    }
    raw = json.dumps(payload, separators=(",", ":"))
    out_path.write_text(raw, encoding="utf-8")
    print(f"    Saved {out_path} ({len(raw) / 1024:.1f} KB)")
    return {"count": len(buildings), "sizeKB": round(len(raw) / 1024, 1)}


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    TMP_DIR.mkdir(parents=True, exist_ok=True)
    dem_info = fetch_copernicus_dem()
    wc_info = fetch_esa_worldcover()
    ms_info = fetch_microsoft_buildings()

    x_min, z_max = proj(MIN_LON, MIN_LAT)
    x_max, z_min = proj(MAX_LON, MAX_LAT)
    meta = {
        "sources": {
            "dem": "Copernicus GLO-30 DEM © DLR and Airbus",
            "worldcover": "ESA WorldCover 10m 2021 v200",
            "buildings_ms": "Microsoft Global ML Building Footprints (ODbL)",
            "osm": "© OpenStreetMap contributors (ODbL)",
            "weather": "Open-Meteo.com",
        },
        "bounds": {
            "minLon": MIN_LON,
            "maxLon": MAX_LON,
            "minLat": MIN_LAT,
            "maxLat": MAX_LAT,
            "xMin": x_min,
            "xMax": x_max,
            "zMin": z_min,
            "zMax": z_max,
        },
        "dem": dem_info,
        "worldcover": wc_info,
        "msBuildings": ms_info,
    }
    meta_path = OUT_DIR / "geo_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"ALL DONE! Wrote {meta_path}")


if __name__ == "__main__":
    main()
