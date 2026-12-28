#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/kochi-satellite.XXXXXX")"
trap 'rm -rf "$work"' EXIT

tile_fl="https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/43/P/FL/2026/11/S2C_43PFL_20261123_0_L2A"
tile_fm="https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/43/P/FM/2026/11/S2C_43PFM_20261123_0_L2A"

for band in B04 B03 B02; do
  gdalbuildvrt -q "$work/${band}.vrt" \
    "/vsicurl/${tile_fl}/${band}.tif" \
    "/vsicurl/${tile_fm}/${band}.tif"
done
gdalbuildvrt -q -separate "$work/rgb.vrt" \
  "$work/B04.vrt" "$work/B03.vrt" "$work/B02.vrt"
gdalwarp -q -overwrite -of VRT \
  -t_srs EPSG:4326 -te_srs EPSG:4326 \
  -te 76.22 9.88 76.75 10.165 -ts 6000 3200 \
  -r bilinear -srcnodata 0 -dstnodata 0 \
  "$work/rgb.vrt" "$work/crop.vrt"
gdal_translate --config GDAL_PAM_ENABLED NO -q -of VRT -ot Byte \
  -scale_1 0 3500 0 255 -scale_2 0 3500 0 255 -scale_3 0 3500 0 255 \
  "$work/crop.vrt" "$work/crop_byte.vrt"
gdal2tiles.py -q --profile=mercator --xyz --zoom=9-14 --tilesize=256 \
  --tiledriver=JPEG --jpeg-quality=88 --webviewer=none \
  "$work/crop_byte.vrt" "$work/tiles"

tile_dir="$root/public/data/kochimetro_satellite_tiles"
rm -rf "$tile_dir"
mv "$work/tiles" "$tile_dir"
