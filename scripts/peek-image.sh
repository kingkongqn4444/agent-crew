#!/bin/bash
# Make a small JPEG preview to Read instead of a full-size image (big images cost thousands of tokens and stay in context).
#   peek-image.sh <image> [maxPx=768] [crop WxH+X+Y]   -> prints the preview path
set -eu
src="$1"; max="${2:-768}"; crop="${3:-}"
dir="${AGENT_CREW_TMP:-${TMPDIR:-/tmp}/agent-crew}/peek"; mkdir -p "$dir"
base="$(basename "${src%.*}")"; out="$dir/${base}-${max}${crop:+-c}.jpg"
if command -v magick >/dev/null 2>&1; then
  if [ -n "$crop" ]; then magick "$src" -crop "$crop" +repage -resize "${max}x${max}>" -quality 72 "$out"
  else magick "$src" -resize "${max}x${max}>" -quality 72 "$out"; fi
elif command -v sips >/dev/null 2>&1 && [ -z "$crop" ]; then
  sips -s format jpeg -s formatOptions 72 -Z "$max" "$src" --out "$out" >/dev/null
else
  echo "peek-image: install ImageMagick (magick) for crops / non-macOS" >&2; exit 1
fi
echo "$out"
