#!/usr/bin/env bash
# Builds the LIVE demo video: the screen recording of the live dashboard on top (cropped to the
# browser window), and under it the camera frames SteadyTake recorded (--record), cropped below
# the chin, plus captions. The two recordings are lined up by wall clock:
#   FIRST_FRAME_EPOCH_MS (printed by steadytake) and the screen recording's start time.
#   tools/compose_live.sh screen.mkv cam.mp4 SCREEN_START_MS FIRST_FRAME_MS CROP_SCREEN CROP_CAM captions.txt out.mp4 [intro.png]
# CROP_SCREEN: crop=w:h:x:y of the dashboard window in the screen recording.
# CROP_CAM: crop=w:h:x:y of the camera frames showing shoulders and chest only (no face).
# captions.txt: lines "start end text" in seconds of the output video, "|" = new line.
set -euo pipefail
SCR=$1; CAM=$2; S0=$3; C0=$4; CS=$5; CC=$6; CAP=$7; OUT=$8; INTRO=${9:-}
# Line the two recordings up by wall clock. Whichever started first is trimmed.
OFF=$(python3 -c "print(max(0,($C0-$S0)/1000))")    # skip in the screen recording
SKIPC=$(python3 -c "print(max(0,($S0-$C0)/1000))")  # skip in the camera recording
DUR=$(python3 -c "print($(ffprobe -v error -show_entries format=duration -of csv=p=0 "$CAM")-$SKIPC)")
FONT=$(fc-match -f '%{file}' 'DejaVu Sans:bold')
DT=""; CAPDIR=$(mktemp -d); i=0
while read -r a b txt; do
  [ -z "${a:-}" ] && continue
  IFS='|' read -ra LINES <<< "$txt"; n=0
  for line in "${LINES[@]}"; do
    i=$((i+1)); n=$((n+1)); printf '%s' "$line" > "$CAPDIR/c$i.txt"
    y=$((40 + n * 46))
    DT="$DT,drawtext=fontfile=$FONT:textfile=$CAPDIR/c$i.txt:x=(w-text_w)/2:y=$y:fontsize=32:fontcolor=white:box=1:boxcolor=0x000000@0.55:boxborderw=6:enable='between(t,$a,$b)'"
  done
done < "$CAP"
LBL="drawtext=fontfile=$FONT:text='LIVE  iPhone as webcam -> SmartSpectra SDK -> SteadyTake':x=14:y=10:fontsize=18:fontcolor=0xff6b6b"
ffmpeg -nostdin -y -loglevel error \
  -ss "$OFF" -t "$DUR" -i "$SCR" -ss "$SKIPC" -i "$CAM" \
  -filter_complex "
    [0:v]fps=30,crop=$CS,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x0f1115,setsar=1[top];
    [1:v]fps=30,crop=$CC,scale=320:240:force_original_aspect_ratio=increase,crop=320:240,setsar=1[chest];
    color=c=0x0f1115:s=960x240:r=30:d=$DUR,$LBL$DT[mid];
    [chest][mid]hstack[bottom];
    [top][bottom]vstack,format=yuv420p[v]" \
  -map "[v]" -an -t "$DUR" -c:v libx264 -crf 26 -preset slow -movflags +faststart "$OUT"
if [ -n "$INTRO" ]; then
  ffmpeg -nostdin -y -loglevel error -loop 1 -t 4 -framerate 30 -i "$INTRO" -i "$OUT" \
    -filter_complex "[0:v]scale=1280:960,setsar=1,format=yuv420p[a];[1:v]setsar=1[b];[a][b]concat=n=2:v=1[v]" \
    -map "[v]" -c:v libx264 -crf 26 -preset slow -movflags +faststart "${OUT%.mp4}.intro.mp4"
  mv "${OUT%.mp4}.intro.mp4" "$OUT"
fi
echo "saved $OUT (screen skipped ${OFF}s, camera skipped ${SKIPC}s)"
