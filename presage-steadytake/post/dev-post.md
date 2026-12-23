*This is a submission for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/challenges/presage-2026-12-09)*

## What I Built

You can hear when you stop *pausing*. You can't hear when you stop *breathing*. A camera can: your chest stops rising.

A host starts a point, speeds up, forgets to breathe, and lands the end of the sentence on empty lungs. **SteadyTake** catches that moment. It reads your chest through the SmartSpectra SDK while you talk, counts the seconds since your last breath-in, and marks every "Out of air" line in your editor.

**Try it in your browser, no key or camera: [https://kolesnichenko575-boop.github.io/steadytake/](https://kolesnichenko575-boop.github.io/steadytake/)** Press **4×**: the fast part starts turning red at about 1:05 of the take, some 16 seconds in.

Three things I found while building it:

1. **The SDK's visual `TALKING` signal caught only 5–13 % of my speech** on a phone at arm's length. So talking comes from the audio, and the chest trace, which the SDK reads well, became the main signal.
2. **On a take recorded after I stopped changing the breath detector, it found 5 of my 6 planned breath-ins** and flagged the one planned no-breath stretch. It also flagged one stretch I can't confirm (57–75 s).
3. **The SDK stays silent when it can't see enough chest.** Live, it gave no numbers at all while my face was too high in the frame ("Place more of the chest in view"). SteadyTake shows that hint on the dashboard, so you fix the shot before you record.

What it does, for podcasters, YouTubers, teachers recording lessons, and anyone who gets tense when the red light comes on:

- **live:** a counter of how long you have been talking since your last breath-in. Green, amber at 6 s ("land this sentence, then breathe"), red at 9 s ("out of air: pause and breathe in"). A green dot marks each breath-in on the timeline.
- **before you record:** a paced warm-up (in 5 s, out 5 s) next to your measured breathing rate.
- **after the take:** an HTML report and an **Audacity/Tenacity label track**. Give it a transcript and each marker quotes the line you ran out of air on.

Most breathing entries coach you while you sit still; SteadyTake works while you talk. [Mizzle](https://dev.to/ssudeepgowda55/mizzle-your-webcam-tells-the-call-youre-about-to-speak-2cca), a Round One winner, reads the breath you take *before* you speak; SteadyTake counts the seconds *while* you speak with no breath-in.

I built it for my own work: I turn podcast episodes into transcripts and show notes. It is a Node.js CLI with a local dashboard. No account, no cloud, no AI service.

![The counter turns red after 9 seconds of talking with no breath-in. Grey bars are talking, green dots are breath-ins found on the SmartSpectra chest trace.](https://raw.githubusercontent.com/kolesnichenko575-boop/podcast-transcript-api-examples/main/presage-steadytake/media/dashboard-out-of-air.jpg?v=2)

## Demo

### Live: one continuous take, iPhone as the webcam

{% embed https://youtu.be/b_5Bgkq9dJM %}

An iPhone runs as a plain webcam (Iriun), ffmpeg pipes the frames into the SDK with `sendFrame`, and a microphone silence detector answers only "is someone speaking right now?" (no audio is stored or sent). I followed an on-screen script: 5 slow breaths, fast talking with no breath, one deep breath, then normal talk.

The camera part is the live recording. The dashboard above it is replayed from the SDK samples saved in that same session (`takes/*.samples.jsonl`), because my screen recording caught my prompter instead. Same numbers, same timing, nothing edited.

In the fast part the counter **reached 9 s, turned red and stayed red until my deep breath at 45.5 s** reset it. How it did on every planned breath is in "Does it actually work?" below.

### A recorded take, 2.5 minutes

![SteadyTake in action: talking fast, the counter climbs to red, then a breath-in resets it](https://raw.githubusercontent.com/kolesnichenko575-boop/podcast-transcript-api-examples/main/presage-steadytake/media/steadytake.gif?v=2)

▶️ **[Full demo video, 2:37 (steadytake-demo.mp4)](https://github.com/kolesnichenko575-boop/podcast-transcript-api-examples/blob/main/presage-steadytake/media/steadytake-demo.mp4)**

A screen recording of the real dashboard while the SDK read a take I recorded of myself on my phone (`useFile()`, real-time speed). I followed a five-part script: sitting quietly, slow breathing (in 5 s, out 5 s), talking fast and barely pausing, short phrases with a breath after each, slow breathing again. In the fast part the counter **is red from about 1:05 to 1:08** of the take, until my next breath-in resets it.

**Live is stricter than the report.** A green dot marks where a breath-in started, but SteadyTake can count it only when the chest begins to fall again, a few seconds later. So the live counter also turns red near 1:15, 1:21 and 1:35, some of it in part 4, where my caption says "It stays green". It doesn't. After the take, with the whole trace in hand, the report marks only one stretch.

This is the label track for that take ([examples/demo-take.labels.txt](https://github.com/kolesnichenko575-boop/podcast-transcript-api-examples/blob/main/presage-steadytake/examples/demo-take.labels.txt)):

```text
56.20	65.70	Out of air on "…компьютер, открыл почту, посмотрел заказы": 10s of talking with no breath-in. Breathe before this line
84.80	92.50	Pulse up to 95 bpm (your median 76)
```

I spoke Russian; the quoted words mean "…computer, opened my mail, checked the orders".

![The report for the demo take: breath-ins as green ticks, and the Out of air marker quoting my words](https://raw.githubusercontent.com/kolesnichenko575-boop/podcast-transcript-api-examples/main/presage-steadytake/media/report.jpg)

## Does it actually work? I checked

The live take in the video was recorded on 15 December, after the breath detector (`lib/breaths.mjs`) was last changed on 14 December, so nothing in it was tuned on this take. The reference is the script I followed on screen; there is no second sensor.

| What the script asked for | What SteadyTake found |
| --- | --- |
| 5 slow breaths at the start | **4 of 5** breath-ins, at 7.5, 13.7, 20.5 and 27.2 s |
| talking fast with no breath (from 32 s) | **flagged**: 32–45 s, 13 s with no breath-in |
| one deep breath (45.5 s) | **found**, the counter reset to 0 |
| normal talk after that | **one extra flag**, 57–75 s, that I can't confirm |

One person, one take: a small check, not a study.

{% details Second check: the SDK's own breathing rate, part by part %}
`tools/validate.mjs` compares SteadyTake with the SDK's own numbers and with the audio track. This is the recorded demo take, and its samples are in the repo, so you can run the check yourself:

| Part of the take | Breath-ins found | SteadyTake rate | SDK `BREATHING_RATE` | SDK `TALKING` caught (vs audio) |
| --- | --- | --- | --- | --- |
| 1. sitting quietly | 3 | 15.9 /min | still settling | – |
| 2. slow breathing, aiming for 6 /min | 4 | 6.8 /min | 8.7 /min | – |
| 3. talking fast, barely pausing | 3 | 7.7 /min | 6.5 /min | 13 % of speech |
| 4. short phrases, a breath after each | 3 | 6.2 /min | 6.0 /min | 5 % of speech |
| 5. slow breathing again | 4 | 9.6 /min | 7.3 /min | – |
{% enddetails %}

What I take from it:

- **In the four parts where the SDK's own rate had settled, SteadyTake's rate is within 0.2–2.3 breaths a minute of it.** Both numbers come from the same SDK, so this is only a consistency check; the untouched take above is the real test.
- **In part 3 the longest stretch with no breath-in was 10 s**, the one "Out of air" marker in that take.
- **The breathing rate needs time to settle.** In the demo take the first number came at 11 s, and the SDK marked it stable only at 35 s. SteadyTake greys the number out whenever it isn't stable.

## Code

**Repo: [github.com/kolesnichenko575-boop/podcast-transcript-api-examples/tree/main/presage-steadytake](https://github.com/kolesnichenko575-boop/podcast-transcript-api-examples/tree/main/presage-steadytake)** (MIT). Setup instructions are in its README.

**For judges**

- **In your browser, no install:** [https://kolesnichenko575-boop.github.io/steadytake/](https://kolesnichenko575-boop.github.io/steadytake/) plays the SDK numbers from my demo take through the real dashboard.
- **With a free key and your camera:** get a key at physiology.presagetech.com, then `npm install` and `node steadytake.mjs live --mic default`.
- **Tests:** `npm test` runs 12 tests of the coaching logic, no key needed.

Your own recorded take, with markers that quote your words (Whisper runs locally):

```bash
python tools/transcribe.py my-take.mp4 my-take.words.json
node steadytake.mjs analyze my-take.mp4 --transcript my-take.words.json
```

## How It Responds to Human Signals

![Camera or take → SmartSpectra SDK (telemetry off) → SteadyTake → dashboard on 127.0.0.1, report, Audacity labels](https://raw.githubusercontent.com/kolesnichenko575-boop/podcast-transcript-api-examples/main/presage-steadytake/media/architecture.png?v=2)

| Signal | SDK metric | What SteadyTake does with it, live |
| --- | --- | --- |
| Chest movement | `CHEST_BREATHING` (`breathing.upperTrace`) | **finds each breath-in**; drives the main counter and the green dots |
| Talking | `TALKING` (+ the audio of a recorded take, or a microphone live) | decides *when* the counter runs: only while you speak; a real rest (2.5 s of silence) also resets it |
| Breathing rate | `BREATHING_RATE` | number and chart, grey until the SDK marks it `stable` |
| Pulse | `PULSE_RATE` | number and chart; after the take, stretches 10+ bpm above your own median |
| Picture checks | `validationStatus` | "hold still", "too dark"… shown live so you can fix the shot |

An "Out of air" marker is a stretch of at least 9 s with no breath-in while you were talking at least 70 % of the time. A quiet pause with no breathing is never flagged.

{% details The integration (lib/session.mjs) %}
```js
const sdk = new SmartSpectraSDK({ apiKey, enableTelemetry: false,
  requestedMetrics: [MetricType.CHEST_BREATHING, MetricType.BREATHING_RATE,
                     MetricType.PULSE_RATE, MetricType.TALKING] });
sdk.on('metrics', (buf) => {
  const m = decodeMetrics(buf);
  for (const s of m.breathing?.upperTrace ?? []) push('breathTrace', s); // -> breath-ins
  for (const s of m.face?.talking ?? []) push('talking', s, 'detected');
});
sdk.on('validationStatus', (code, ts, hint) => dashboard.hint(hint));
sdk.useFile(path, { interframeDelayMs: Math.round(1000 / fps) }); // or sdk.useCamera(...)
sdk.start();
```
{% enddetails %}

{% details How a chest trace becomes breath-ins (lib/breaths.mjs) %}
The chest trace has no fixed scale: the same breath gives different numbers for different people, cameras and shirts. So SteadyTake only ever compares you with yourself:

1. smooth the trace over 0.3 s;
2. measure the spread of **your own** last 20 s (90th minus 10th percentile);
3. a breath-in is a rise of at least 30 % of that spread, followed by a fall of the same size;
4. once it knows your usual breath, a rise smaller than 35 % of it is ignored, so a still chest while you talk does not produce fake breaths.

The same detector runs live (sample by sample) and after the take.
{% enddetails %}

## Prize Categories

**Best Accessibility or Wellbeing Use.**

Think of a teacher who records lessons and is hoarse by Friday. That is common: in a large US survey, 57.7 % of teachers had had a voice disorder at some point in their lives, against 28.8 % of non-teachers ([Roy et al., 2004](https://pubmed.ncbi.nlm.nih.gov/15157130/)). Voice coaches teach the same first habit, breathe before you run out, and SteadyTake lets that teacher practise it privately, with the camera they already have.

The Audacity labels mean nobody has to re-listen to the whole take: the speaker, or whoever edits for them, jumps straight to the lines that need a breath.

It compares you only with yourself, never with a population norm, and it never gives a score or a verdict about your body, only practice cues ("land this sentence, then breathe"). The thresholds are yours to change (`--amber 5 --red 8`).

### Accessible by design

- **Colour is never the only signal.** The counter is a large number, and under it a written cue changes with the colour: "Land this sentence, then breathe." at amber, "Out of air. Pause and breathe in." at red.
- **You don't have to watch the screen while you record.** The markers wait in the label track and the report, with the time and the words, for you or your editor to check afterwards.
- **The only control on the dashboard, the warm-up, is a normal button,** so it works from the keyboard.

### What it can't do (yet)

- **One person, one camera, one room.** So far I have tested it on one person: me.
- **It needs sound to know you are talking, your chest in the frame, and you fairly still.** Big head or arm movement shows up on the chest trace.
- **The live counter sees a breath late.** It can stay red for a few seconds after a breath-in has started. The report does not have this problem.
- **It can miss small breaths.** In the live take it flagged 57–75 s, where I talked a lot but may also have breathed lightly.
- **It is a practice tool, not a medical device.** It does not diagnose, treat or prevent anything.

## Consent and Data Handling

- **Who is measured:** only the person running it, on their own camera or recording. Guests on a video podcast must be asked first. The demo is my own video, with my face cropped out and the sound removed.
- **Camera:** opens only when you start live mode; the OS camera light stays on; Ctrl+C stops it.
- **Where frames go:** the SmartSpectra SDK processes them on your machine. SteadyTake uploads nothing. The SDK contacts Presage only to check the key, download models and count usage. SDK telemetry is **off** (`enableTelemetry: false`).
- **Storage:** only numbers (timestamps, rates, talking yes/no) in `./takes/` on your disk. No video or audio unless you ask (`--record`). No AI services in the app; the optional transcript is made by Whisper on your own machine.
- **Sharing:** none. The dashboard listens on `127.0.0.1` only.
- **Deletion:** delete `./takes/` to remove everything.
- **Not medical:** no diagnosis, no treatment claims. Practice feedback only.

## Agent Session

The code and this post were written by an AI coding agent (Claude) working for me. I recorded the takes, decided what the tool should do, and checked the results. The agent session is not attached because it includes my account setup.

---

**A question for you:** do you run out of air on long takes or lectures? What would you want marked in your editor: only the out-of-air lines, or also where you rushed? I read and answer every comment.
