#!/usr/bin/env bash
set -euo pipefail
dir=public/assets/videos
for width in 1280 1440; do
  input="$dir/villa_walkthrough-desktop-hq-$width-g8.mp4"
  output="$dir/villa_walkthrough-desktop-hq-$width-g3.mp4"
  # Keep the original frame size/count; short groups and no B-frames make
  # backward and forward seeks cheaper than regular playback encodes.
  ffmpeg -nostdin -v error -threads 2 -i "$input" -map 0:v:0 -an \
    -c:v libx264 -threads 3 -preset fast -crf 15 -pix_fmt yuv420p \
    -g 3 -keyint_min 3 -sc_threshold 0 -bf 0 -movflags +faststart "$output"
  probe() {
    ffprobe -v error -select_streams v:0 \
      -show_entries stream=width,height,r_frame_rate,nb_frames -of csv=p=0 "$1"
  }
  test "$(probe "$input")" = "$(probe "$output")"
done
