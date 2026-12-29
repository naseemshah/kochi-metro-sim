#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/kochi-satellite.XXXXXX")"
trap 'rm -rf "$work"' EXIT

tile_fl="https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/43/P/FL/2026/11/S2C_43PFL_20261123_0_L2A"
tile_fm="https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/43/P/FM/2026/11/S2C_43PFM_20261123_0_L2A"

# Zoom 14 tiles 11660-11672 by 7725-7738: the most the map shows with the lines in the middle.
# At this zoom a tile pixel is about 9.4 m, as fine as Sentinel-2 gets (10 m).
# When changing these, change the bounds given to SatelliteMapModal in src/main.ts too.
extent=(8482675.65097572 1108031.1620219164 8514473.454742353 1142274.9506936744)

pids=()
for band in B04 B03 B02; do
  (
    gdalbuildvrt -q "$work/${band}.vrt" \
      "/vsicurl/${tile_fl}/${band}.tif" \
      "/vsicurl/${tile_fm}/${band}.tif"
    # Straight onto the pixels of the tiles, so the picture is resampled only once
    gdalwarp -q -t_srs EPSG:3857 -te "${extent[@]}" -ts 3328 3584 \
      -r cubic -srcnodata 0 -dstnodata 0 \
      "$work/${band}.vrt" "$work/${band}.tif"
  ) &
  pids+=($!)
done
for pid in "${pids[@]}"; do wait "$pid"; done
gdalbuildvrt -q -separate "$work/rgb.vrt" \
  "$work/B04.tif" "$work/B03.tif" "$work/B02.tif"
gdal_translate --config GDAL_PAM_ENABLED NO -q -of VRT -ot Byte \
  -scale_1 0 3500 0 255 -scale_2 0 3500 0 255 -scale_3 0 3500 0 255 \
  "$work/rgb.vrt" "$work/rgb_byte.vrt"
gdal2tiles.py -q --profile=mercator --xyz --zoom=10-14 --tilesize=256 --processes=4 \
  --tiledriver=JPEG --jpeg-quality=88 --webviewer=none \
  "$work/rgb_byte.vrt" "$work/tiles"

# Rounding gives a blank column and row past the edge
rm -rf "$work/tiles/14/11673"
rm -f "$work"/tiles/14/*/7739.jpg

tile_dir="$root/public/data/kochimetro_satellite_tiles"
rm -rf "$tile_dir"
mv "$work/tiles" "$tile_dir"
