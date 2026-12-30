#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Rebuilds the crowd. Needs Blender 5; pass a scratch folder for the intermediate files.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:?scratch folder}
BLENDER=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
mkdir -p "$OUT"
job() { "$BLENDER" -b -t 2 --python "$HERE/build_people.py" -- "$OUT" figure "$@" > "$OUT/log_$1.txt" 2>&1; }
job guard man_phone man_backpack &
job man_mundu man_office man_checks man_tee man_suitcase &
job woman_kurta woman_jeans woman_churidar &
job woman_saree woman_saree_bag woman_suitcase walk_man walk_student &
job walk_kurta walk_jeans sit_man sit_phone sit_woman &
wait
"$BLENDER" -b --python "$HERE/build_people.py" -- "$OUT" pack "$HERE/../../public/people" | grep PACKED
# Heads for close-ups. These need the packed figures, to know which triangles they replace
PUB="$HERE/../../public/people"
face() { "$BLENDER" -b -t 2 --python "$HERE/build_people.py" -- "$OUT" face "$PUB" "$@" > "$OUT/log_face_$1.txt" 2>&1; }
face man_phone man_backpack man_mundu &
face man_office man_checks man_tee &
face woman_saree woman_saree_bag woman_kurta &
face woman_jeans woman_churidar &
face sit_man sit_phone sit_woman &
wait
"$BLENDER" -b --python "$HERE/build_people.py" -- "$OUT" packfaces "$PUB" | grep PACKED
