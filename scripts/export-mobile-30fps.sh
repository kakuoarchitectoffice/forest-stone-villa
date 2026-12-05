#!/usr/bin/env bash
set -euo pipefail
input="${1:?Usage: export-mobile-30fps.sh original-1280x720-30fps.mp4 [output.mp4]}"
output="${2:-public/assets/videos/villa-portrait-30-g5.mp4}"
mkdir -p "$(dirname "$output")"
ffmpeg -hide_banner -loglevel error -threads 2 -i "$input" -vf 'crop=600:720:340:0' -an \
  -c:v libx264 -preset fast -crf 19 -g 5 -keyint_min 5 -sc_threshold 0 -bf 0 -refs 1 \
  -profile:v high -level:v 3.1 -pix_fmt yuv420p -movflags +faststart -threads 4 "$output"
