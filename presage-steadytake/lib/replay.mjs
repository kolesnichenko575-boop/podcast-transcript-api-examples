// Replays a saved session (<name>.samples.jsonl, written by `live` or `analyze`) through the
// same dashboard and report, at the speed it was recorded. No camera, no API key, no SDK:
// handy for judges, for trying the coaching thresholds, and for re-running reports.
import fs from 'node:fs';
import { EventEmitter } from 'node:events';

export function createReplay(file, { realtime = true } = {}) {
  const out = new EventEmitter();
  const samples = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .sort((a, b) => a.t - b.t);
  let timer = null;
  out.start = () => {
    out.emit('status', 'kRunning');
    const t0 = Date.now();
    let i = 0;
    const tick = () => {
      const now = realtime ? (Date.now() - t0) / 1000 : Infinity;
      while (i < samples.length && samples[i].t <= now) {
        const { sdkValue, ...s } = samples[i++];
        out.emit('sample', s);
      }
      if (i >= samples.length) {
        out.emit('status', 'kIdle');
        return out.emit('end');
      }
      timer = setTimeout(tick, 33);
    };
    // give the browser a moment to connect to the dashboard
    timer = setTimeout(tick, realtime ? 1500 : 0);
  };
  out.stop = async () => clearTimeout(timer);
  return out;
}
