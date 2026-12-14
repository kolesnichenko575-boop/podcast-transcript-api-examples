#!/usr/bin/env node
// Checks SteadyTake against what really happened in a take.
//   node tools/validate.mjs takes/<name>.samples.jsonl [segments.json]
// segments.json: [{ "from": 20, "to": 50, "label": "paced 6/min", "paced": 6 }, ...]
// Prints, per segment: breath-ins found on the SDK chest trace, the rate they imply, the SDK's own
// BREATHING_RATE, and (for recorded takes with sound) how well the SDK's TALKING agrees with the audio.
import fs from 'node:fs';
import { detectBreaths } from '../lib/breaths.mjs';
import { median } from '../lib/coach.mjs';

const [file, segFile] = process.argv.slice(2);
if (!file) { console.log('Usage: node tools/validate.mjs <take.samples.jsonl> [segments.json]'); process.exit(1); }
const S = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const by = (k) => S.filter((s) => s.kind === k).sort((a, b) => a.t - b.t);
const trace = by('breathTrace'), rate = by('breathing'), talk = by('talking');
const end = Math.max(...S.map((s) => s.t));
const segs = segFile ? JSON.parse(fs.readFileSync(segFile, 'utf8')) : [{ from: 0, to: end, label: 'whole take' }];
const breaths = detectBreaths(trace);
const r1 = (x) => (x == null ? '–' : Math.round(x * 10) / 10);

const rows = segs.map((g) => {
  const inSeg = (t) => t >= g.from && t < g.to;
  const b = breaths.filter((x) => inSeg(x.start));
  // rate from breath-to-breath intervals inside the segment (not edges)
  const iv = b.slice(1).map((x, i) => x.start - b[i].start);
  const ours = iv.length ? 60 / median(iv) : null;
  const sdk = median(rate.filter((x) => inSeg(x.t) && x.stable).map((x) => x.value));
  const tk = talk.filter((x) => inSeg(x.t));
  const hasAudio = tk.some((x) => 'sdkValue' in x);
  let agree = null, recall = null;
  if (hasAudio && tk.length) {
    agree = tk.filter((x) => (x.sdkValue ? 1 : 0) === (x.value ? 1 : 0)).length / tk.length;
    const sp = tk.filter((x) => x.value);
    recall = sp.length ? sp.filter((x) => x.sdkValue).length / sp.length : null;
  }
  return { segment: g.label, from: g.from, to: g.to, breathIns: b.length, ourRate: r1(ours), sdkRate: r1(sdk), paced: g.paced ?? '–',
    talkingShare: tk.length ? r1((100 * tk.filter((x) => x.value).length) / tk.length) : '–',
    sdkTalkingRecall: recall == null ? '–' : r1(100 * recall), sdkTalkingAgree: agree == null ? '–' : r1(100 * agree) };
});
console.table(rows);
console.log(JSON.stringify({ file, breathsTotal: breaths.length, rows }, null, 1));
