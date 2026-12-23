# SteadyTake: a take coach that watches your chest, not your words

Built on the [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra).
Write-up on DEV: [SteadyTake: my camera tells me when I've been talking too long without a breath](https://dev.to/kolesnichenko575boop/steadytake-my-camera-tells-me-when-ive-been-talking-too-long-without-a-breath-42b9)

You can hear when you stop *pausing*. You can't hear when you stop *breathing*. A camera can:
your chest stops rising. SteadyTake watches **your own** camera (or a take you recorded of
yourself) and counts, live, **how long you have been talking since your last breath-in**,
taken from the SDK's chest-movement trace. After the take it writes a report and an
**Audacity/Tenacity label track** with an "Out of air" marker on every stretch where you
ran your lungs empty, so you know which line to re-record or where to add a breath.

![SteadyTake: the counter turns red after 9 s of talking with no breath-in](media/dashboard-out-of-air.jpg)

Demo video (2:37: a 5-second title card, then a screen recording of this dashboard while the SDK read my own phone take;
face cropped and sound removed before publishing): [media/steadytake-demo.mp4](media/steadytake-demo.mp4)

## Try it in one minute, no key, no camera

```bash
cd presage-steadytake
npm install
node steadytake.mjs replay examples/demo-take.samples.jsonl --transcript examples/demo-take.words.json
# open http://localhost:8787
```

`replay` streams the numbers the SDK emitted during my demo run (numbers only, no video)
through the same coaching code and dashboard, at the speed they were recorded, then writes
the report and label track. The originals from that run are in [examples/](examples/).
With `--transcript`, the "Out of air" marker quotes the words I was saying when the air ran out
(I spoke Russian in the take: *"…компьютер, открыл почту, посмотрел заказы"* = "…computer,
opened my mail, checked the orders").

## Run it on yourself

Requirements: Node.js 20+ (24 recommended), Linux x64/ARM64 (glibc 2.35+), macOS Apple
Silicon or Windows x64, a free API key from
[physiology.presagetech.com](https://physiology.presagetech.com) (the free tier includes
about 50 minutes of measurement), and `ffmpeg`/`ffprobe` (optional: frame rate and audio).

```bash
export SMARTSPECTRA_API_KEY=...        # never commit it

node steadytake.mjs live --mic default         # your webcam + mic, dashboard at http://localhost:8787
node steadytake.mjs analyze my-take.mp4      # a take you recorded, played through the SDK in real time
node steadytake.mjs live --amber 5 --red 8   # stricter thresholds (defaults 6 s and 9 s)
npm test                                     # coaching logic, no key needed
```

### Name the line you ran out of air on

Give `analyze` a word-level transcript and every "Out of air" marker quotes the words you
were saying when the air ran out, so the label in Audacity reads like
`Out of air on "…and that is why we never paused": 10s of talking with no breath-in`.

```bash
pip install faster-whisper numpy
python tools/transcribe.py my-take.mp4 my-take.words.json        # local Whisper, nothing uploaded
node steadytake.mjs analyze my-take.mp4 --transcript my-take.words.json
```

A Deepgram pre-recorded response (with word timings) works as `--transcript` too.

### Live, with a phone as the webcam (no webcam or no microphone on your PC)

Live mode needs a talking signal: the SDK's visual `TALKING` alone caught only 5–13 % of my
speech, so give it a microphone with `--mic`. A phone-as-webcam app gives you both. On
Windows with [Iriun Webcam](https://iriun.com) (free; it appears as a DirectShow camera and a
microphone):

```powershell
ffmpeg -list_devices true -f dshow -i dummy           # names of cameras and microphones
node steadytake.mjs live --dshow "Iriun Webcam" --mic "<microphone name or its @device_... id>" --record take.mp4
```

`--dshow` reads the camera through ffmpeg and hands each frame to the SDK with
`sendFrame()`; `--record` saves the same frames, so a demo video lines up with the numbers to
the frame. `--seconds 60` stops by itself. Without `--mic`, live mode counts seconds since your
last breath-in, talking or not (`--gate breath`).

Phone videos: convert to an upright 30 fps file first, so rotation metadata does not
confuse the face tracker: `ffmpeg -i phone.mov -vf "scale=-2:720,fps=30" my-take.mp4`.
Sit still, face and chest in the frame, light in front of you.

Outputs, in `./takes/`:

- `<name>.report.html`: timeline of talking, breath-ins, breathing rate and pulse, with markers
- `<name>.labels.txt`: Audacity/Tenacity label track (File → Import → Labels)
- `<name>.notes.md`: plain-text take notes (paste into your episode doc)
- `<name>.samples.jsonl`: everything the SDK emitted, for `replay`, `tools/validate.mjs` or your own tools

## What it does with each signal

| Signal | SDK metric | What SteadyTake does with it |
| --- | --- | --- |
| Chest movement | `CHEST_BREATHING` (`breathing.upperTrace`) | **Finds each breath-in** (green dots). Drives the main counter "talking since your last breath": amber at 6 s, red at 9 s. |
| Talking | `TALKING`, plus speech in the audio track for recorded takes | Decides when the counter runs: only while you speak. A real rest (2.5 s of silence) also resets it. |
| Breathing rate | `BREATHING_RATE` | Live number and chart, grey until the SDK marks it `stable`. |
| Pulse | `PULSE_RATE` | Live number and chart; after the take, stretches 10+ bpm above your own median. |
| Picture checks | `validationStatus` | Hints such as "hold still" or "too dark" shown live. |

### From a chest trace to breath-ins (`lib/breaths.mjs`)

The trace has no fixed scale: the same breath gives different numbers for different people,
cameras and shirts. So every threshold is relative to you:

1. smooth the trace over 0.3 s;
2. measure the spread of **your own** last 20 s (90th minus 10th percentile);
3. a breath-in is a rise of at least 30 % of that spread followed by a fall of the same size;
4. once a few breaths are known, a rise smaller than 35 % of your usual one is ignored, so a
   still chest while you talk does not produce fake breaths.

An "Out of air" marker is a stretch of at least 9 s with no breath-in during which you were
talking at least 70 % of the time. A quiet pause with no breathing is never flagged.

![How it fits together](media/architecture.png)

## Does it work? Checking it against what really happened

I recorded the demo take to a script, so I know what happened in each part. Run the check yourself:

```bash
node tools/validate.mjs examples/demo-take.samples.jsonl examples/demo-take.segments.json
```

| Part of the take | Breath-ins found | SteadyTake rate | SDK `BREATHING_RATE` | SDK `TALKING` caught (vs audio) |
| --- | --- | --- | --- | --- |
| 1. sitting quietly (3–20 s) | 3 | 15.9 /min | still settling | – |
| 2. slow breathing, aiming for 6 /min (20–51 s) | 4 | 6.8 /min | 8.7 /min | – |
| 3. talking fast, barely pausing (52–81 s) | 3 | 7.7 /min | 6.5 /min | 13 % of speech |
| 4. short phrases, a breath after each (85–112 s) | 3 | 6.2 /min | 6.0 /min | 5 % of speech |
| 5. slow breathing again (112–151 s) | 4 | 9.6 /min | 7.3 /min | – |

What this says, honestly:
- In the four parts where the SDK's own rate had settled, SteadyTake's rate is within
  0.2–2.3 breaths a minute of it, and both land near the 6 a minute I was aiming for in part 2. I paced myself
  by counting in my head, so part 5 is probably me, not the tool.
- In part 3 the longest stretch of talking with no breath-in was 10 s, and it is the one
  "Out of air" marker in the take (0:56–1:06).
- **The SDK's visual `TALKING` signal caught only 5–13 % of my speech** on a phone at arm's
  length (4 % on an earlier close-up). That is why, for recorded takes with sound, talking
  also comes from the audio, and why the main signal is the chest, which the SDK reads well.
  Live mode uses the SDK signal, plus a microphone when you pass `--mic`.

Limits: one person, one camera, one room. Sit still: big head or arm movement shows up on
the chest trace. It is a practice tool, not a measuring instrument.

## How the demo video was made

**Live take** ([narrated, 2:26](https://youtu.be/s67RkGwI7g4); [silent original, 86 s](https://youtu.be/b_5Bgkq9dJM)): one continuous take with an
iPhone as the webcam and microphone (Iriun Webcam), `live --record`. The camera part is that
live recording. The dashboard part is `tools/record_dashboard.mjs` replaying the SDK samples
saved during that same take, because my screen recording of the session caught a prompt
window on top of the dashboard. Nothing in the numbers was edited. `tools/compose_live.sh`
lines the two up by the first camera frame.

**Recorded take:**

- `tools/record_dashboard.mjs`: runs `analyze` on the take and screen-records the real
  dashboard with Playwright (not a SteadyTake dependency).
- `tools/compose_demo.sh`: puts the recording on top, and below it the take cropped to
  shoulders and chest (the SDK read the full frame), the audio as a waveform (no sound),
  and captions.

## How it uses the SDK

- `lib/session.mjs`: `new SmartSpectraSDK({ requestedMetrics: [CHEST_BREATHING, BREATHING_RATE, PULSE_RATE, TALKING, BLINKING], enableTelemetry: false })`,
  then `useCamera(CameraSelection.default)` for live or `useFile(path, { interframeDelayMs })`
  for a recorded take at real-time speed. `metrics` packets are decoded with
  `decodeMetrics()` and de-duplicated by timestamp.
- `lib/breaths.mjs`: breath-ins from the chest trace (online and offline).
- `lib/coach.mjs`: pure functions that turn samples into talking runs, climbs and markers.
- `lib/replay.mjs`: replays a saved session without the SDK.
- `public/index.html`: the live dashboard (Server-Sent Events, bound to 127.0.0.1 only).

## Consent and data handling

- **Who is measured:** only the person running it, on their own camera or their own
  recording. SteadyTake is not for measuring other people; do not run it on footage of
  anyone who has not agreed. Guests on a video podcast must be asked first.
- **Camera:** the live mode opens the camera only after you start it, and the OS camera
  indicator stays on while it runs. Ctrl+C stops it.
- **Where frames go:** video frames are processed by the SmartSpectra SDK on your
  machine. SteadyTake does not upload video. The SDK contacts Presage to check the API
  key, download its models and count usage; SDK telemetry is **turned off** here with
  `enableTelemetry: false`.
- **What is stored:** only numbers (timestamps, rates, talking yes/no) in `./takes/` on
  your disk. Video is saved only if you pass `--record`. Nothing is sent to any other service.
- **Retention and deletion:** the files stay until you delete them; delete the
  `./takes/` folder to remove everything.
- **The example files** in `examples/` are numbers from my own take, published with my consent.
- **No AI service:** SteadyTake does not send anything to an LLM.
- **Not medical:** no diagnosis, no treatment claims, no medical decisions. Practice feedback only.

## License

MIT for this folder. The SmartSpectra SDK has its own license.
