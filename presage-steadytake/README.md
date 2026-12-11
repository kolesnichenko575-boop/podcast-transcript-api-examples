# SteadyTake: a take coach for podcasters, built on Presage SmartSpectra

Write-up on DEV: [SteadyTake: my camera tells me when I've been talking too long without a breath](https://dev.to/kolesnichenko575boop/steadytake-my-camera-tells-me-when-ive-been-talking-too-long-without-a-breath-42b9)

SteadyTake watches **your own** camera (or a take you recorded of yourself) through the
[Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra) and tells you,
live, when you have been talking too long without a pause. After the take it gives you a
report and an **Audacity/Tenacity label track** that marks the stretches where you rushed,
so you know where to add a beat, re-record a line or make a cut.

![SteadyTake demo](media/steadytake.gif)

Demo video (69 s, the speaker's own phone take, blurred for privacy before publishing): [media/steadytake-demo.mp4](media/steadytake-demo.mp4)

It uses four live signals from the SDK:

| Signal | SDK metric | What SteadyTake does with it |
| --- | --- | --- |
| Talking | `TALKING` (+ audio speech for recorded takes with sound) | Counts seconds since your last real pause (gaps over 0.8 s). Green, then amber at 15 s, red at 25 s: "Pause. One slow breath." |
| Breathing rate | `BREATHING_RATE` | Live number and chart; after the take, stretches 4+ breaths/min above **your own** median in that take. |
| Chest movement | `CHEST_BREATHING` | Live breathing wave, and a paced warm-up (in 5 s, out 5 s) before you hit record. |
| Pulse | `PULSE_RATE` | Live number and chart; after the take, stretches 10+ bpm above your own median. |

A long talking run that overlaps a breathing climb becomes a **"Rushed"** marker.
Only samples the SDK marks as `stable` are used for markers; unstable ones are drawn
dashed and labelled "settling".

> Practice feedback only. SteadyTake makes no medical claims and gives no diagnosis.
> All baselines are the speaker's own medians in the same take.

## Run it

Requirements: Node.js 20+ (24 recommended), Linux x64/ARM64 (glibc 2.35+), macOS Apple
Silicon or Windows x64, a free API key from
[physiology.presagetech.com](https://physiology.presagetech.com) (the free tier includes
about 50 minutes of measurement), and `ffprobe` (optional, to read the frame rate).

```bash
cd presage-steadytake
npm install
export SMARTSPECTRA_API_KEY=...        # never commit it

# Live, with your webcam. Open the dashboard at http://localhost:8787
node steadytake.mjs live

# Your own recorded take, played through the SDK in real time
node steadytake.mjs analyze my-take.mp4
```

Phone videos: convert to an upright 30 fps file first, so rotation metadata does not
confuse the face tracker:

```bash
ffmpeg -i phone.mov -vf "scale=-2:720,fps=30" -an my-take.mp4
```

Outputs, next to each other in `./takes/`:

- `<name>.report.html`: timeline of talking, breathing rate and pulse, with markers
- `<name>.labels.txt`: Audacity/Tenacity label track (File → Import → Labels)
- `<name>.notes.md`: plain-text take notes (paste into your episode doc)
- `<name>.notes.json`, `<name>.samples.jsonl`: everything the SDK emitted, for your own tools

Tests for the coaching logic (no camera or key needed): `npm test`.

Demo video: `tools/render_demo.py` puts the take and the live panel side by side, drawn
only from the samples the SDK emitted during the run.

## How it uses the SDK

- `lib/session.mjs`: `new SmartSpectraSDK({ requestedMetrics: [CHEST_BREATHING, BREATHING_RATE, PULSE_RATE, TALKING, BLINKING], enableTelemetry: false })`,
  then `useCamera(CameraSelection.default)` for live or `useFile(path, { interframeDelayMs })`
  for a recorded take at real-time speed. `metrics` packets are decoded with
  `decodeMetrics()`, de-duplicated by timestamp and streamed to the dashboard.
- `validationStatus` hints ("face too far", "too dark"…) are shown live so you can fix the shot.
- `lib/coach.mjs`: pure functions that turn samples into talking runs, climbs and markers.
- `public/index.html`: the live dashboard (Server-Sent Events, bound to 127.0.0.1 only).

## Consent and data handling

- **Who is measured:** only the person running it, on their own camera or their own
  recording. SteadyTake is not for measuring other people; do not run it on footage of
  anyone who has not agreed. Guests on a video podcast must be asked first.
- **Camera:** the live mode opens the camera only after you start it, and the OS camera
  indicator stays on while it runs. Ctrl+C stops it.
- **Where frames go:** video frames are processed by the SmartSpectra SDK on your
  machine. SteadyTake does not upload video. The SDK contacts Presage to check the API
  key and download its models; SDK telemetry (session summaries, no frames or vitals,
  per Presage's docs) is **turned off** here with `enableTelemetry: false`.
- **What is stored:** only numbers (timestamps, rates, talking yes/no) in `./takes/` on
  your disk. No video is copied. Nothing is sent to any other service.
- **Retention and deletion:** the files stay until you delete them; delete the
  `./takes/` folder to remove everything.
- **Dashboard:** served on `127.0.0.1` only, so it is not visible on your network.
- **No AI service:** SteadyTake does not send anything to an LLM.

## License

MIT for this folder. The SmartSpectra SDK has its own license.
