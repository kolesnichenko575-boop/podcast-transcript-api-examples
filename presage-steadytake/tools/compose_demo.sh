#!/usr/bin/env bash
# Builds the demo video: the real dashboard recording on top, and under it the speaker's
# chest (cropped below the chin, so no face), the audio as a waveform (no sound) and captions.
#   tools/compose_demo.sh take.mp4 dashboard.webm OFFSET_SEC CROP captions.txt out.mp4
# OFFSET_SEC: seconds into the dashboard recording where the take's 0:00 is.
# CROP: ffmpeg crop=w:h:x:y of the take showing shoulders and chest only.
# captions.txt: lines "start end text" (seconds), "|" = new line.
set -euo pipefail
TAKE=$1; REC=$2; OFF=$3; CROP=$4; CAP=$5; OUT=$6
DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$TAKE")
FONT=$(fc-match -f '%{file}' 'DejaVu Sans:bold')
DT=""
while read -r a b txt; do
  [ -z "${a:-}" ] && continue
  t=$(printf '%s' "$txt" | sed "s/'/’/g; s/:/\\\\:/g; s/|/\n/g")
  DT="$DT,drawtext=fontfile=$FONT:text='$t':x=(w-text_w)/2:y=150:fontsize=26:line_spacing=6:fontcolor=white:box=1:boxcolor=0x000000@0.55:boxborderw=8:enable='between(t,$a,$b)'"
done < "$CAP"
ffmpeg -nostdin -y -loglevel error \
  -ss "$OFF" -t "$DUR" -i "$REC" \
  -i "$TAKE" \
  -filter_complex "
    [0:v]fps=30,scale=1280:720,setsar=1[top];
    [1:v]fps=30,crop=$CROP,scale=-2:240,crop=320:240,setsar=1[chest];
    [1:a]aformat=channel_layouts=mono,showwaves=s=960x110:mode=cline:rate=30:colors=0x4dabf7:scale=sqrt,setsar=1[wave];
    color=c=0x0f1115:s=960x240:r=30:d=$DUR[bg];
    [bg][wave]overlay=0:20:shortest=1$DT[mid];
    [chest][mid]hstack[bottom];
    [top][bottom]vstack,format=yuv420p[v]" \
  -map "[v]" -an -t "$DUR" -c:v libx264 -crf 26 -preset slow -movflags +faststart "$OUT"
echo "saved $OUT"
