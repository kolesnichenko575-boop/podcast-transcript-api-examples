// Breath-ins from the SDK's chest breathing trace (CHEST_BREATHING -> breathing.upperTrace).
//
// The trace has no fixed scale: the same breath gives different numbers for different
// people, cameras and clothes. So every threshold here is relative to the speaker's own
// recent trace (the spread of the last `windowSec` seconds), never a fixed number.
//
// Works the same offline (a whole take) and live (feed samples one by one).

export const BREATH_DEFAULTS = {
  smoothSec: 0.3, // moving average, removes frame-to-frame jitter
  windowSec: 20, // trailing window for the speaker's own scale
  rel: 0.3, // a rise must be this share of the recent spread (p90 - p10) to count
  minGapSec: 1.2, // two breath-ins closer than this are one breath
  minAmpShare: 0.35, // once a few breaths are known, a breath-in must be at least this share of your usual one
};

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];

/** Online detector. push({t, value}) returns a breath {start, peak, amp} when one completes. */
export function createBreathDetector(opts = {}) {
  const o = { ...BREATH_DEFAULTS, ...opts };
  const raw = []; // for smoothing
  const win = []; // smoothed values in the trailing window
  let mode = 'rise';
  let lo = null; // {t, v} lowest point since the last peak
  let hi = null; // {t, v} highest point of the current rise
  let lastPeak = -Infinity;
  const amps = []; // your last few breath-ins, so wobble on a still chest is not a breath

  return {
    push({ t, value }) {
      if (!Number.isFinite(value)) return null;
      raw.push({ t, value });
      while (raw.length && t - raw[0].t > o.smoothSec) raw.shift();
      const v = raw.reduce((a, p) => a + p.value, 0) / raw.length;
      win.push({ t, v });
      while (win.length && t - win[0].t > o.windowSec) win.shift();
      if (win.length < 10 || t - win[0].t < Math.min(5, o.windowSec / 2)) {
        if (!lo || v < lo.v) lo = { t, v };
        return null; // not enough of your own trace yet to know your scale
      }
      const s = win.map((p) => p.v).sort((a, b) => a - b);
      const h = Math.max(1e-6, o.rel * (quantile(s, 0.9) - quantile(s, 0.1)));
      if (mode === 'rise') {
        if (!lo || v < lo.v) lo = { t, v };
        if (v > lo.v + h) {
          mode = 'peak';
          hi = { t, v };
        }
        return null;
      }
      if (v > hi.v) hi = { t, v };
      if (v < hi.v - h) {
        const breath = { start: lo.t, peak: hi.t, amp: hi.v - lo.v };
        mode = 'rise';
        lo = { t, v };
        if (breath.peak - lastPeak < o.minGapSec) return null;
        if (amps.length >= 3) {
          const usual = [...amps].sort((a, b) => a - b)[Math.floor(amps.length / 2)];
          if (breath.amp < o.minAmpShare * usual) return null;
        }
        amps.push(breath.amp);
        if (amps.length > 8) amps.shift();
        lastPeak = breath.peak;
        return breath;
      }
      return null;
    },
  };
}

/** Offline: all breath-ins in a take. */
export function detectBreaths(trace, opts = {}) {
  const d = createBreathDetector(opts);
  const out = [];
  for (const p of [...trace].sort((a, b) => a.t - b.t)) {
    const b = d.push(p);
    if (b) out.push(b);
  }
  return out;
}

/**
 * Stretches where you kept talking with no breath-in for at least `minSec`.
 * talking: [{t, value 0/1}], breaths: [{start, peak}]. A stretch is counted only if you
 * were talking for most of it (`talkShare`), so a quiet pause is never "out of air".
 */
export function breathlessRuns(talking, breaths, { minSec = 12, talkShare = 0.7, step = 0.1 } = {}) {
  const pts = [...talking].sort((a, b) => a.t - b.t);
  if (!pts.length) return [];
  const end = pts[pts.length - 1].t;
  const ins = [0, ...breaths.map((b) => b.start), end].sort((a, b) => a - b);
  const talkingAt = (() => {
    let i = 0;
    return (t) => {
      while (i + 1 < pts.length && pts[i + 1].t <= t) i++;
      return pts[i].value ? 1 : 0;
    };
  })();
  const runs = [];
  for (let k = 0; k + 1 < ins.length; k++) {
    const a = ins[k];
    const b = ins[k + 1];
    if (b - a < minSec) continue;
    // trim to the talking inside the gap: a quiet stretch at either end is not "out of air"
    let first = null;
    let last = null;
    let talk = 0;
    for (let t = a; t < b; t += step) {
      if (talkingAt(t)) {
        talk++;
        if (first === null) first = t;
        last = t + step;
      }
    }
    if (first === null || last - first < minSec) continue;
    if (talk * step >= talkShare * (last - first)) runs.push({ start: first, end: last, seconds: last - first });
  }
  return runs;
}
