// Optional second opinion on "is the speaker talking?" for recorded takes that have sound.
// The SDK's TALKING signal reads the mouth; on a close-up phone selfie it can miss speech.
// ffmpeg's silencedetect gives speech spans from the audio track; SteadyTake merges both.
import { spawnSync } from 'node:child_process';

export function speechFromAudio(file, { noiseDb = -35, minSilence = 0.6, step = 0.1 } = {}) {
  // ffmpeg writes everything we need to stderr
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-i', file, '-map', '0:a:0', '-af', `silencedetect=noise=${noiseDb}dB:d=${minSilence}`, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) return null; // no ffmpeg, or no audio track
  const log = r.stderr;
  const dur = Number((/Duration: (\d+):(\d+):([\d.]+)/.exec(log) || []).slice(1).reduce((a, x, i) => a + Number(x) * [3600, 60, 1][i], 0));
  if (!dur || !/Stream #\S+: Audio/.test(log)) return null;
  const silences = [];
  let start = null;
  for (const m of log.matchAll(/silence_(start|end): ([\d.]+)/g)) {
    if (m[1] === 'start') start = Number(m[2]);
    else if (start !== null) { silences.push([start, Number(m[2])]); start = null; }
  }
  if (start !== null) silences.push([start, dur]);
  const out = [];
  for (let t = 0; t <= dur; t += step) {
    const silent = silences.some(([a, b]) => t >= a && t <= b);
    out.push({ kind: 'speech', t: Math.round(t * 1000) / 1000, value: silent ? 0 : 1, stable: true, confidence: null });
  }
  return out;
}
