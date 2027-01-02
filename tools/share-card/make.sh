#!/bin/sh
# Takes the picture of card.html. Needs Google Chrome and ffmpeg; on another system, set CHROME to its path.
set -e
cd "$(dirname "$0")"
: "${CHROME:=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"$CHROME" --headless=new --user-data-dir="$tmp/profile" --allow-file-access-from-files --hide-scrollbars --window-size=1200,630 --virtual-time-budget=8000 --screenshot="$tmp/card.png" "file://$PWD/card.html"
ffmpeg -v error -y -i "$tmp/card.png" -q:v 3 -pix_fmt yuvj420p ../../public/pages/share.jpg
