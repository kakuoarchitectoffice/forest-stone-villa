#!/usr/bin/env bash
set -euo pipefail
dir=public/assets/videos
for width in 1280 1440; do
  input="$dir/villa_walkthrough-desktop-hq-$width-g8.mp4"
  output="$dir/villa_walkthrough-desktop-hq-$width-g4.mp4"
  ffmpeg -nostdin -v error -threads 2 -i "$input" -map 0:v:0 -an \
    -c:v libx264 -threads 3 -preset fast -crf 18 -pix_fmt yuv420p \
    -g 4 -keyint_min 4 -sc_threshold 0 -bf 0 -refs 1 -movflags +faststart "$output"
  probe() {
    ffprobe -v error -select_streams v:0 \
      -show_entries stream=width,height,r_frame_rate,nb_frames -of csv=p=0 "$1"
  }
  test "$(probe "$input")" = "$(probe "$output")"
  test "$(wc -c < "$output")" -le "$(wc -c < "$input")"
done
