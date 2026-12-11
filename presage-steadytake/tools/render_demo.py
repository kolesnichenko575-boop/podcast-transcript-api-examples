"""Render a side-by-side demo video: the take on the left, SteadyTake's live panel on the right.

The panel is drawn only from what the SmartSpectra SDK actually emitted during the run
(<name>.samples.jsonl), at the time each sample arrived, so the video shows the real live
signal, not a re-computed one.

    python3 render_demo.py take.mp4 takes/take.samples.jsonl takes/take.notes.json out.mp4 [--blur]

--blur heavily blurs the camera side, for sharing a demo without showing the speaker's face.
--captions FILE adds captions over the camera side: one per line, "start end text" (seconds, | = line break).

Needs: Pillow, ffmpeg on PATH.
"""
import json
import subprocess
import sys
from bisect import bisect_right

from PIL import Image, ImageDraw, ImageFont

video, samples_path, notes_path, out = sys.argv[1:5]
BLUR = "--blur" in sys.argv[5:]
CAPTIONS = []
if "--captions" in sys.argv:
    for line in open(sys.argv[sys.argv.index("--captions") + 1], encoding="utf-8"):
        if line.strip():
            a, b, text = line.strip().split(" ", 2)
            CAPTIONS.append((float(a), float(b), text))
H = 720
PW = 560  # panel width
FPS = 10

samples = {"breathing": [], "pulse": [], "talking": [], "breathTrace": []}
for line in open(samples_path):
    s = json.loads(line)
    if s["kind"] in samples:
        samples[s["kind"]].append(s)
for k in samples:
    samples[k].sort(key=lambda s: s["t"])
notes = json.load(open(notes_path))

dur = float(subprocess.check_output([
    "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video
]).decode().strip())


def font(size, bold=False):
    for p in ([
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]):
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            pass
    return ImageFont.load_default()


F_BIG, F_MID, F_SM, F_XS = font(72, True), font(26, True), font(20), font(15)
BG, TILE, FG, MUT = (15, 17, 21), (23, 26, 33), (241, 243, 245), (134, 142, 150)
OK, WARN, BAD, BR, PU = (64, 192, 87), (250, 176, 5), (250, 82, 82), (77, 171, 247), (240, 101, 149)

talk_t = [s["t"] for s in samples["talking"]]


def upto(kind, t):
    arr = samples[kind]
    i = bisect_right([s["t"] for s in arr], t)
    return arr[:i]


def talking_run(t):
    """Seconds since the last real pause (>0.8 s without talking), as the live CLI computes it."""
    arr = upto("talking", t)
    since, last = None, None
    for s in arr:
        if s["value"]:
            if since is None or (last is not None and s["t"] - last > 0.8):
                since = s["t"]
            last = s["t"]
        elif last is not None and s["t"] - last > 0.8:
            since = None
    if since is None or last is None or t - last > 0.8:
        return 0.0
    return t - since


def spark(d, box, pts, color, window=40, fixed=None):
    x0, y0, x1, y1 = box
    if len(pts) < 2:
        return
    tmax = pts[-1]["t"]
    vis = [p for p in pts if p["t"] >= tmax - window]
    vals = [p["value"] for p in vis]
    lo, hi = min(vals), max(vals)
    if fixed:
        lo, hi = min(lo, fixed[0]), max(hi, fixed[1])
    if hi - lo < 1e-6:
        hi, lo = hi + 1, lo - 1
    xy = [(x0 + (p["t"] - (tmax - window)) / window * (x1 - x0), y1 - (p["value"] - lo) / (hi - lo) * (y1 - y0)) for p in vis]
    d.line(xy, fill=color, width=3)


def panel(t):
    im = Image.new("RGB", (PW, H), BG)
    d = ImageDraw.Draw(im)
    d.text((24, 18), "SteadyTake", font=F_MID, fill=FG)
    d.text((24, 52), "live from Presage SmartSpectra", font=F_XS, fill=MUT)
    # talking run
    run = talking_run(t)
    col = BAD if run >= 25 else WARN if run >= 15 else OK
    cue = "Pause. One slow breath." if run >= 25 else "Land this point soon." if run >= 15 else "Good pace." if run >= 1 else "Listening…"
    d.rounded_rectangle((16, 84, PW - 16, 230), 14, fill=TILE)
    d.text((32, 94), "TALKING WITHOUT A PAUSE", font=F_XS, fill=MUT)
    d.text((32, 116), f"{run:4.0f} s", font=F_BIG, fill=col)
    d.text((32, 198), cue, font=F_SM, fill=FG)
    # breathing + pulse
    for i, (kind, label, unit, color, fixed) in enumerate([
        ("breathing", "BREATHING RATE", "/min", BR, (8, 20)),
        ("pulse", "PULSE", "bpm", PU, (60, 90)),
    ]):
        y = 244 + i * 170
        d.rounded_rectangle((16, y, PW - 16, y + 156), 14, fill=TILE)
        d.text((32, y + 10), label, font=F_XS, fill=MUT)
        pts = upto(kind, t)
        if pts:
            last = pts[-1]
            txt = f"{last['value']:.0f} {unit}"
            d.text((32, y + 34), txt, font=F_MID, fill=FG if last["stable"] else MUT)
            if not last["stable"]:
                d.text((32, y + 68), "settling…", font=F_XS, fill=MUT)
            spark(d, (200, y + 30, PW - 32, y + 140), pts, color, fixed=fixed)
        else:
            d.text((32, y + 34), "waiting…", font=F_SM, fill=MUT)
    # chest movement trace
    y = 584
    d.rounded_rectangle((16, y, PW - 16, H - 16), 14, fill=TILE)
    d.text((32, y + 8), "CHEST MOVEMENT", font=F_XS, fill=MUT)
    spark(d, (32, y + 32, PW - 32, H - 30), upto("breathTrace", t), BR, window=20)
    return im


import os
import tempfile

cap_filters = ""
tmpdir = tempfile.mkdtemp()
for i, (a, b, text) in enumerate(CAPTIONS):
    lines = text.split("|")
    for j, line in enumerate(lines):
        tf = os.path.join(tmpdir, f"cap{i}_{j}.txt")
        open(tf, "w", encoding="utf-8").write(line.strip())
        from_bottom = 40 + (len(lines) - 1 - j) * 30
        cap_filters += (
            f",drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:textfile={tf}:"
            f"fontsize=19:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=6:"
            f"x=(w-text_w)/2:y=h-{from_bottom}-text_h:enable='between(t,{a},{b})'"
        )

proc = subprocess.Popen([
    "ffmpeg", "-loglevel", "error", "-y",
    "-i", video,
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{PW}x{H}", "-r", str(FPS), "-i", "-",
    "-filter_complex", f"[0:v]scale=-2:{H},setsar=1,fps=30{',boxblur=luma_radius=40:luma_power=3:chroma_radius=20:chroma_power=2' if BLUR else ''}{cap_filters}[v];[1:v]fps=30[p];[v][p]hstack=inputs=2[out]",
    "-map", "[out]", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-t", f"{dur:.2f}", out,
], stdin=subprocess.PIPE)
n = int(dur * FPS) + 1
for i in range(n):
    proc.stdin.write(panel(i / FPS).tobytes())
proc.stdin.close()
proc.wait()
print("wrote", out, f"{dur:.1f}s", "markers:", len(notes["markers"]))
