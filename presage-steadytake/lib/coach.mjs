// Pure analysis: turns SmartSpectra samples into "take notes" a host can act on.
// No medical meaning. Everything is relative to the speaker's own median in the same take.
import { detectBreaths, breathlessRuns } from './breaths.mjs';
import { phraseAt } from './transcript.mjs';

export const DEFAULTS = {
  mergeGapSec: 0.8, // talking gaps shorter than this are breaths between words, not pauses
  longRunSec: 25, // talking this long with no real pause gets a "pause here" marker
  climbBreathing: 4, // breaths/min above the take's median
  climbPulse: 10, // beats/min above the take's median
  minClimbSec: 6, // how long a climb must last to be worth a marker
  noBreathSec: 9, // talking this long with no breath-in on the chest trace: "out of air"
};

export const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const round = (x, d = 1) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);

/** Talking detections (value 0/1 over time) -> [{start, end}] talking runs. */
export function talkingRuns(talking, { mergeGapSec = DEFAULTS.mergeGapSec } = {}) {
  const pts = [...talking].sort((a, b) => a.t - b.t);
  const runs = [];
  let cur = null;
  for (const p of pts) {
    if (p.value) {
      if (cur && p.t - cur.end <= mergeGapSec) cur.end = p.t;
      else {
        if (cur) runs.push(cur);
        cur = { start: p.t, end: p.t };
      }
    } else if (cur && p.t - cur.end > mergeGapSec) {
      runs.push(cur);
      cur = null;
    }
  }
  if (cur) runs.push(cur);
  return runs.filter((r) => r.end - r.start >= 0.5);
}

/** Stretches where a stable rate stays above (median + delta) for at least minSec. */
export function climbs(samples, delta, minSec) {
  const stable = samples.filter((s) => s.stable && Number.isFinite(s.value)).sort((a, b) => a.t - b.t);
  const base = median(stable.map((s) => s.value));
  if (base === null) return { base: null, spans: [] };
  const spans = [];
  let cur = null;
  for (const s of stable) {
    if (s.value >= base + delta) {
      if (!cur) cur = { start: s.t, end: s.t, peak: s.value };
      cur.end = s.t;
      cur.peak = Math.max(cur.peak, s.value);
    } else if (cur) {
      spans.push(cur);
      cur = null;
    }
  }
  if (cur) spans.push(cur);
  return { base, spans: spans.filter((c) => c.end - c.start >= minSec) };
}

const overlaps = (a, b) => a.start < b.end && b.start < a.end;
export const fmtTime = (t) => {
  const s = Math.max(0, Math.round(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * @param {{breathing:any[], pulse:any[], talking:any[], blinking:any[]}} s
 * @returns report object (also what the HTML report and markers file are built from)
 */
export function buildNotes(s, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const runs = talkingRuns(s.talking ?? [], o);
  const br = climbs(s.breathing ?? [], o.climbBreathing, o.minClimbSec);
  const pr = climbs(s.pulse ?? [], o.climbPulse, o.minClimbSec);

  const breaths = detectBreaths(s.breathTrace ?? []);
  // airGate 'breath' (live default): any stretch with no breath-in counts, talking or not,
  // measured from the first breath-in seen.
  const breathOnly = o.airGate === 'breath';
  const airTalking = breathOnly ? (s.breathTrace ?? []).filter((p) => breaths.length && p.t >= breaths[0].start).map((p) => ({ t: p.t, value: 1 })) : s.talking ?? [];
  const airless = s.breathTrace?.length ? breathlessRuns(airTalking, breaths, { minSec: o.noBreathSec, talkShare: breathOnly ? 0 : 0.7 }) : [];

  const markers = [];
  for (const a of airless) {
    const phrase = o.words ? phraseAt(o.words, a.start, a.end) : null;
    markers.push({
      phrase,
      start: a.start,
      end: a.end,
      type: 'no-breath',
      label: phrase
        ? `Out of air on "${phrase}": ${Math.round(a.seconds)}s of talking with no breath-in. Breathe before this line`
        : breathOnly
        ? `Out of air: ${Math.round(a.seconds)}s with no breath-in. Add a breath here`
        : `Out of air: ${Math.round(a.seconds)}s of talking with no breath-in. Add a breath before this line ends`,
    });
  }
  for (const r of runs) {
    const len = r.end - r.start;
    if (len < o.longRunSec) continue;
    if (airless.some((a) => overlaps(a, r))) continue; // already marked as "out of air
    const fast = br.spans.find((c) => overlaps(c, r));
    markers.push({
      start: r.start,
      end: r.end,
      type: fast ? 'rushed' : 'long-run',
      label: fast
        ? `Rushed: ${Math.round(len)}s without a pause, breathing up to ${round(fast.peak, 0)}/min (your median ${round(br.base, 0)})`
        : `${Math.round(len)}s without a pause: a good place for a beat or a cut`,
    });
  }
  for (const c of br.spans) {
    if (markers.some((m) => m.type === 'rushed' && overlaps(m, c))) continue;
    markers.push({
      start: c.start,
      end: c.end,
      type: 'breathing-up',
      label: `Breathing up to ${round(c.peak, 0)}/min (your median ${round(br.base, 0)})`,
    });
  }
  for (const c of pr.spans) {
    markers.push({
      start: c.start,
      end: c.end,
      type: 'pulse-up',
      label: `Pulse up to ${round(c.peak, 0)} bpm (your median ${round(pr.base, 0)})`,
    });
  }
  markers.sort((a, b) => a.start - b.start);

  const allT = Object.values(s).flat().map((x) => x.t);
  const duration = allT.length ? Math.max(...allT) : 0;
  const talkSec = runs.reduce((a, r) => a + (r.end - r.start), 0);
  const blinkCount = countRises(s.blinking ?? []);
  const stableShare = (arr) => (arr?.length ? arr.filter((x) => x.stable).length / arr.length : null);

  return {
    duration: round(duration),
    talking: { runs: runs.map((r) => ({ start: round(r.start), end: round(r.end) })), seconds: round(talkSec), longestRun: round(Math.max(0, ...runs.map((r) => r.end - r.start))) },
    breathing: { median: round(br.base), stableShare: round(stableShare(s.breathing), 2), samples: s.breathing?.length ?? 0 },
    pulse: { median: round(pr.base), stableShare: round(stableShare(s.pulse), 2), samples: s.pulse?.length ?? 0 },
    blinks: blinkCount,
    breaths: { count: breaths.length, times: breaths.map((b) => round(b.start)), longestWithoutWhileTalking: round(Math.max(0, ...airless.map((a) => a.seconds))) },
    markers: markers.map((m) => ({ ...m, start: round(m.start), end: round(m.end) })),
  };
}

function countRises(arr) {
  let n = 0;
  let prev = 0;
  for (const p of [...arr].sort((a, b) => a.t - b.t)) {
    if (p.value && !prev) n++;
    prev = p.value;
  }
  return n;
}

/** Audacity / Tenacity label track: start<TAB>end<TAB>label, seconds. Also imports into many editors. */
export function toLabelTrack(notes) {
  return notes.markers.map((m) => `${m.start.toFixed(2)}\t${m.end.toFixed(2)}\t${m.label}`).join('\n') + '\n';
}

/** YouTube/podcast-style chapter-ish list for show notes drafts. */
export function toMarkdownNotes(notes, title = 'Take notes') {
  const lines = [`# ${title}`, ''];
  lines.push(`- Length: ${fmtTime(notes.duration)}, talking ${fmtTime(notes.talking.seconds)}, longest stretch without a pause ${Math.round(notes.talking.longestRun)}s`);
  if (notes.breathing.median !== null) lines.push(`- Your median breathing rate in this take: ${notes.breathing.median}/min`);
  if (notes.breaths?.count) lines.push(`- Breath-ins seen on the chest trace: ${notes.breaths.count}${notes.breaths.longestWithoutWhileTalking ? `; longest talking stretch with no breath-in ${Math.round(notes.breaths.longestWithoutWhileTalking)}s` : ''}`);
  if (notes.pulse.median !== null) lines.push(`- Your median pulse in this take: ${notes.pulse.median} bpm`);
  lines.push('', '## Markers', '');
  if (!notes.markers.length) lines.push('No markers: steady take.');
  for (const m of notes.markers) lines.push(`- ${fmtTime(m.start)}–${fmtTime(m.end)} ${m.label}`);
  lines.push('', '_Wellness and practice feedback only, not medical advice._', '');
  return lines.join('\n');
}
