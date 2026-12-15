#!/usr/bin/env node
// SteadyTake: a take coach for podcasters and video creators, built on Presage SmartSpectra.
//
//   steadytake live                 live camera: dashboard tells you when to pause and breathe
//   steadytake analyze take.mp4     your own recorded take, played through the SDK in real time
//   steadytake replay take.samples.jsonl   replay a saved session (no camera, no API key)
//
// Options: --port 8787  --out ./takes  --fast (file as fast as possible)  --no-dashboard
// API key: SMARTSPECTRA_API_KEY environment variable (never put it in code).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildNotes, toLabelTrack, toMarkdownNotes } from './lib/coach.mjs';
import { renderReport } from './lib/report.mjs';
import { speechFromAudio } from './lib/audio.mjs';
import { createBreathDetector } from './lib/breaths.mjs';
import { createReplay } from './lib/replay.mjs';
import { createMic } from './lib/mic.mjs';
import { loadWords } from './lib/transcript.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

if (!['live', 'analyze', 'replay'].includes(cmd) || (cmd !== 'live' && !args[1])) {
  console.log('Usage:\n  steadytake live [--mic "<microphone>"] [--camera <id> | --dshow "<camera>" [--record take.mp4]] [--port 8787] [--out ./takes]\n  steadytake analyze <your-take.mp4> [--transcript words.json] [--fast] [--port 8787] [--out ./takes]\n  steadytake replay <take.samples.jsonl> [--fast]   (no camera, no API key)');
  process.exit(1);
}
const apiKey = process.env.SMARTSPECTRA_API_KEY;
if (!apiKey && cmd !== 'replay') {
  console.error('Set SMARTSPECTRA_API_KEY (free key at https://physiology.presagetech.com).');
  process.exit(1);
}

const video = cmd === 'analyze' ? path.resolve(args[1]) : null;
const replayFile = cmd === 'replay' ? path.resolve(args[1]) : null;
const outDir = path.resolve(flag('out', './takes'));
const port = Number(flag('port', 8787));
const realtime = !flag('fast', false);
// Coaching thresholds: seconds of talking since the last breath-in. Conversational speech
// usually takes a breath every few seconds; past ~9 s most voices start to thin out.
const amber = Number(flag('amber', 6));
const red = Number(flag('red', 9));
const restSec = 2.5; // a silence this long is a real rest, even if no breath-in was seen
// What starts the counter. 'talking': only while you speak (needs a talking signal: the audio of a
// recorded take, or the SDK's TALKING). 'breath': time since your last breath-in, talking or not.
// Live mode defaults to 'breath' because the SDK's visual TALKING caught only 5-13 % of speech in
// my tests and many desktops have no microphone; any breath-in resets the counter.
// Live talking from a microphone: --mic "<device name>" (needs ffmpeg). With a mic, live mode
// works like a recorded take; without one it falls back to the breath-only counter.
const micName = cmd === 'live' ? flag('mic', null) : null;
const mic = micName ? createMic(String(micName), { ffmpeg: String(flag('ffmpeg', 'ffmpeg')), noiseDb: Number(flag('mic-db', -35)) }) : null;
if (mic) console.log(`Microphone: ${micName} (talking = SDK TALKING or sound on the mic; nothing is recorded).`);
const gate = String(flag('gate', cmd === 'live' && !mic ? 'breath' : 'talking'));
if (!['talking', 'breath'].includes(gate)) {
  console.error('--gate must be talking or breath');
  process.exit(1);
}
const name = replayFile ? path.basename(replayFile).replace(/\.samples\.jsonl$/, '') + '.replay' : video ? path.basename(video, path.extname(video)) : `live-${new Date().toISOString().replace(/[:.]/g, '-')}`;
fs.mkdirSync(outDir, { recursive: true });

function probeFps(file) {
  try {
    const r = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', file]).toString().trim();
    const [a, b] = r.split('/').map(Number);
    return b ? a / b : a || 30;
  } catch {
    return 30; // ffprobe is optional
  }
}

// ---------- live dashboard (Server-Sent Events) ----------
const clients = new Set();
const broadcast = (ev, data) => {
  const msg = `event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
};
let server = null;
if (!flag('no-dashboard', false)) {
  server = http.createServer((req, res) => {
    if (req.url === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: hello\ndata: ${JSON.stringify({ mode: cmd, name, amber, red, gate })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.url === '/' || req.url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(here, 'public', 'index.html')));
    }
    res.writeHead(404).end();
  });
  // Bound to localhost only: the dashboard shows live vitals and is not for the network.
  server.listen(port, '127.0.0.1', () => console.log(`Dashboard: http://localhost:${port}`));
}

// ---------- session ----------
const samples = { breathing: [], pulse: [], talking: [], talkingSdk: [], blinking: [], breathTrace: [] };
// Recorded takes with sound: audio speech detection backs up the SDK's visual TALKING signal.
const speech = video && !flag('no-audio', false) ? speechFromAudio(video) : null;
const speechAt = (t) => {
  if (!speech) return 0;
  const i = Math.min(speech.length - 1, Math.max(0, Math.round(t / 0.1)));
  return speech[i].value;
};
if (speech) console.log(`Audio track found: talking = SDK TALKING or speech in the audio.`);
const raw = fs.createWriteStream(path.join(outDir, `${name}.samples.jsonl`));
const session = replayFile
  ? createReplay(replayFile, { realtime })
  : (await import('./lib/session.mjs')).createSession({
      apiKey,
      source: video
        ? { type: 'file', path: video, realtime, fps: probeFps(video) }
        : flag('dshow', null)
          ? {
              // --dshow "<camera name>": read the camera through ffmpeg (Windows DirectShow), e.g. a phone-as-webcam app
              type: 'ffmpeg',
              input: ['-f', 'dshow', '-rtbufsize', '256M', '-i', `video=${flag('dshow')}`],
              ffmpeg: String(flag('ffmpeg', 'ffmpeg')),
              record: flag('record', null) ? path.resolve(String(flag('record'))) : null,
            }
          : { type: 'camera', id: flag('camera', null) },
    });
const breathDetector = createBreathDetector();
let lastBreathT = null; // start of your last breath-in, from the chest trace

let talkingSince = null; // how long since the last real pause (gaps over 0.8 s)
let speakingSince = null; // start of the current speaking stretch (only a rest of restSec ends it)
let lastTalkT = null;
let firstT = null;
session.on('sample', (s0) => {
  let s = s0;
  if (s0.kind === 'talking') {
    samples.talkingSdk.push(s0);
    s = { ...s0, value: s0.value || (mic ? mic.speaking() : speechAt(s0.t)), sdkValue: s0.value };
  }
  samples[s.kind]?.push(s);
  if (firstT === null) firstT = s.t;
  raw.write(JSON.stringify(s) + '\n');
  if (s.kind === 'talking') {
    if (s.value) {
      if (talkingSince === null || (lastTalkT !== null && s.t - lastTalkT > 0.8)) talkingSince = s.t;
      if (speakingSince === null || (lastTalkT !== null && s.t - lastTalkT > restSec)) speakingSince = s.t;
      lastTalkT = s.t;
    } else if (lastTalkT !== null) {
      if (s.t - lastTalkT > 0.8) talkingSince = null;
      if (s.t - lastTalkT > restSec) speakingSince = null;
    }
  }
  if (s.kind === 'breathTrace') {
    const b = breathDetector.push(s);
    if (b) {
      lastBreathT = b.start;
      broadcast('breath', b);
    }
  }
  const run = talkingSince === null ? 0 : s.t - talkingSince;
  // The main number: how long you have been talking since the chest trace last showed a breath-in.
  // A short gap between words does not reset it: only a breath-in (or a real rest) does.
  const noBreath =
    gate === 'breath'
      ? lastBreathT === null
        ? 0 // nothing to measure from until the first breath-in is seen
        : Math.max(0, s.t - lastBreathT)
      : speakingSince === null
        ? 0
        : Math.max(0, s.t - Math.max(speakingSince, lastBreathT ?? speakingSince));
  if (s.kind !== 'breathTrace') broadcast('sample', { ...s, run, noBreath });
  else broadcast('trace', { t: s.t, value: s.value });
  if (s.kind === 'breathing' || s.kind === 'pulse') {
    process.stdout.write(`\r t=${s.t.toFixed(1)}s ${s.kind === 'breathing' ? 'breathing' : 'pulse    '} ${s.value.toFixed(1)}${s.stable ? '' : ' (settling)'}   talking-run ${run.toFixed(0)}s      `);
  }
});
let lastHint = '';
session.on('validation', (v) => {
  broadcast('validation', v);
  if (v.code !== 'kOk' && v.hint !== lastHint) console.log(`\n[camera] ${v.code}: ${v.hint}`);
  lastHint = v.hint;
});
session.on('status', (st) => broadcast('status', st));
session.on('firstFrame', (ms) => console.log(`\nFIRST_FRAME_EPOCH_MS=${ms}`));
session.on('sdkError', (e) => {
  console.error(`\n[SmartSpectra] ${e.code}: ${e.message}`);
  broadcast('sdkError', e);
  if (!e.retryable) finish(1);
});
session.on('end', () => finish(0));
process.on('SIGINT', () => finish(0));

let finished = false;
async function finish(code) {
  if (finished) return;
  finished = true;
  mic?.stop();
  try {
    await session.stop();
  } catch {}
  raw.end();
  // --transcript words.json (tools/transcribe.py or a Deepgram response): markers name the line
  const words = flag('transcript', null) ? loadWords(path.resolve(String(flag('transcript')))) : null;
  const notes = buildNotes(samples, { noBreathSec: red, airGate: gate, words });
  const base = path.join(outDir, name);
  fs.writeFileSync(`${base}.notes.json`, JSON.stringify(notes, null, 2));
  fs.writeFileSync(`${base}.labels.txt`, toLabelTrack(notes));
  fs.writeFileSync(`${base}.notes.md`, toMarkdownNotes(notes, `Take notes: ${name}`));
  fs.writeFileSync(`${base}.report.html`, renderReport(notes, samples, name));
  broadcast('done', notes);
  console.log(`\n\n${toMarkdownNotes(notes, `Take notes: ${name}`)}`);
  console.log(`Saved: ${base}.report.html, .labels.txt (Audacity label track), .notes.md, .notes.json`);
  setTimeout(() => {
    server?.close();
    process.exit(code);
  }, 500);
}

session.start();
// --seconds N: stop by itself after N seconds (handy where Ctrl+C is awkward, e.g. a scripted demo)
if (flag('seconds', null)) setTimeout(() => finish(0), Number(flag('seconds')) * 1000);
console.log(replayFile ? `Replaying ${path.basename(replayFile)} (saved SDK samples, no camera, no key)…` : video ? `Reading ${path.basename(video)} ${realtime ? 'in real time' : 'as fast as possible'}…` : 'Camera on. Ctrl+C to stop.');
