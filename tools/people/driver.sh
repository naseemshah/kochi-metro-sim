#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Rebuilds the driver of the player's train. Needs Blender 5; pass a scratch folder, and after it the names of the parts to rebuild if not all.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:?scratch folder}
shift
export HERE OUT
export BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
mkdir -p "$OUT"
[ $# -gt 0 ] || set -- right left shirt trousers belt shoe1 shoe-1 \
  rightnail0 rightnail1 rightnail2 rightnail3 rightnail4 leftnail0 leftnail1 leftnail2 leftnail3 leftnail4
printf '%s\n' "$@" | xargs -P "${JOBS:-4}" -I{} sh -c '"$BLENDER" -b -t 2 --python "$HERE/driver.py" -- "$OUT" part {} > "$OUT/log_{}.txt" 2>&1'
"$BLENDER" -b --python "$HERE/driver.py" -- "$OUT" pack "$HERE/../../public/people" | grep PACKED
