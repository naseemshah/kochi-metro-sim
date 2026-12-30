#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Rebuilds the crowd. Needs Blender 5; pass a scratch folder for the intermediate files, and after
# it the names of the figures to rebuild if not all of them. JOBS figures are built at a time.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:?scratch folder}
shift
export HERE OUT
export BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
mkdir -p "$OUT"
[ $# -gt 0 ] || set -- sit_man sit_phone sit_woman sit_student sit_uncle sit_girl sit_aunty \
  guard man_phone man_backpack man_mundu man_office man_checks man_tee man_suitcase \
  woman_kurta woman_jeans woman_churidar woman_saree woman_saree_bag woman_suitcase \
  walk_man walk_student walk_kurta walk_jeans
export PUB="$HERE/../../public/people"
each() { xargs -P "${JOBS:-4}" -I{} sh -c "$1"; }
printf '%s\n' "$@" | each '"$BLENDER" -b -t 2 --python "$HERE/build_people.py" -- "$OUT" figure {} > "$OUT/log_{}.txt" 2>&1'
"$BLENDER" -b --python "$HERE/build_people.py" -- "$OUT" pack "$PUB" | grep PACKED
# Heads for close-ups. These need the packed figures, to know which triangles they replace
printf '%s\n' "$@" | grep -vE '^guard$|^walk_|_suitcase$' |
  each '"$BLENDER" -b -t 2 --python "$HERE/build_people.py" -- "$OUT" face "$PUB" {} > "$OUT/log_face_{}.txt" 2>&1'
"$BLENDER" -b --python "$HERE/build_people.py" -- "$OUT" packfaces "$PUB" | grep PACKED
