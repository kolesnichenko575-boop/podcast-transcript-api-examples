#!/usr/bin/env bash
# Builds the demo video: the real dashboard recording on top, and under it the speaker's
# chest (cropped below the chin, so no face), the audio as a waveform (no sound) and captions.
#   tools/compose_demo.sh take.mp4 dashboard.webm OFFSET_SEC CROP captions.txt out.mp4 [intro.png]
# OFFSET_SEC: seconds into the dashboard recording where the take's 0:00 is.
# CROP: ffmpeg crop=w:h:x:y of the take showing shoulders and chest only.
# captions.txt: lines "start end text" (seconds), "|" = new line.
set -euo pipefail
TAKE=$1; REC=$2; OFF=$3; CROP=$4; CAP=$5; OUT=$6; INTRO=${7:-}
DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$TAKE")
FONT=$(fc-match -f '%{file}' 'DejaVu Sans:bold')
DT=""
CAPDIR=$(mktemp -d)
i=0
while read -r a b txt; do
  [ -z "${a:-}" ] && continue
  # one drawtext per line ("|" splits lines); a newline inside drawtext shows as a box glyph
  IFS='|' read -ra LINES <<< "$txt"
  n=0
  for line in "${LINES[@]}"; do
    i=$((i+1)); n=$((n+1))
    printf '%s' "$line" > "$CAPDIR/c$i.txt"
    y=$((100 + n * 44))
    DT="$DT,drawtext=fontfile=$FONT:textfile=$CAPDIR/c$i.txt:x=(w-text_w)/2:y=$y:fontsize=32:fontcolor=white:box=1:boxcolor=0x000000@0.55:boxborderw=6:enable='between(t,$a,$b)'"
  done
done < "$CAP"
LBL="drawtext=fontfile=$FONT:text='audio waveform (sound removed)':x=12:y=6:fontsize=16:fontcolor=0x868e96"
ffmpeg -nostdin -y -loglevel error \
  -ss "$OFF" -t "$DUR" -i "$REC" \
  -i "$TAKE" \
  -filter_complex "
    [0:v]fps=30,scale=1280:720,setsar=1[top];
    [1:v]fps=30,crop=$CROP,scale=-2:240,crop=320:240,setsar=1[chest];
    [1:a]aformat=channel_layouts=mono,volume=3,showwaves=s=960x100:mode=cline:rate=30:colors=0x4dabf7:scale=sqrt:draw=full,setsar=1[wave];
    color=c=0x0f1115:s=960x240:r=30:d=$DUR[bg];
    [bg][wave]overlay=0:30:shortest=1,$LBL$DT[mid];
    [chest][mid]hstack[bottom];
    [top][bottom]vstack,format=yuv420p[v]" \
  -map "[v]" -an -t "$DUR" -c:v libx264 -crf 26 -preset slow -movflags +faststart "$OUT"
if [ -n "$INTRO" ]; then
  # a 5-second title card first, then the run
  ffmpeg -nostdin -y -loglevel error -loop 1 -t 5 -framerate 30 -i "$INTRO" -i "$OUT" \
    -filter_complex "[0:v]scale=1280:960,setsar=1,format=yuv420p[a];[1:v]setsar=1[b];[a][b]concat=n=2:v=1[v]" \
    -map "[v]" -c:v libx264 -crf 26 -preset slow -movflags +faststart "${OUT%.mp4}.intro.mp4"
  mv "${OUT%.mp4}.intro.mp4" "$OUT"
fi
echo "saved $OUT"
