import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBreaths, breathlessRuns } from '../lib/breaths.mjs';
import { buildNotes } from '../lib/coach.mjs';

// A chest trace like the SDK's: ~30 samples/s, arbitrary scale, a little jitter and drift.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
const trace = (from, to, f) => { const o = []; for (let t = from; t < to; t += 1 / 30) o.push({ t: +t.toFixed(3), value: f(t) + 0.03 * rnd() + 0.002 * t }); return o; };

test('counts slow breaths (6/min) and normal breaths (15/min), whatever the scale', () => {
  const slow = detectBreaths(trace(0, 60, (t) => 40 * Math.sin((2 * Math.PI * t) / 10)));
  assert.ok(slow.length >= 5 && slow.length <= 6, `slow: ${slow.length}`);
  const normal = detectBreaths(trace(0, 60, (t) => 0.2 * Math.sin((2 * Math.PI * t) / 4)));
  assert.ok(normal.length >= 13 && normal.length <= 15, `normal: ${normal.length}`);
});

test('no breath-ins while the chest is still (held breath or talking on one breath)', () => {
  const b = detectBreaths(trace(0, 50, (t) => (t < 20 ? Math.sin((2 * Math.PI * t) / 4) : 0)));
  assert.equal(b.filter((x) => x.start > 21).length, 0);
});

test('a long talking stretch with no breath-in becomes an "out of air" marker', () => {
  // breathe normally 0-20 s, then talk 20-40 s with the chest still, then breathe again
  const f = (t) => (t >= 20 && t < 40 ? 0 : Math.sin((2 * Math.PI * t) / 4));
  const breathTrace = trace(0, 60, f);
  const talking = []; for (let t = 0; t <= 60; t += 0.2) talking.push({ t: +t.toFixed(1), value: t >= 20 && t < 41 ? 1 : 0 });
  const breaths = detectBreaths(breathTrace);
  const runs = breathlessRuns(talking, breaths, { minSec: 12 });
  assert.equal(runs.length, 1);
  assert.ok(runs[0].seconds > 15);
  const notes = buildNotes({ talking, breathTrace, breathing: [], pulse: [], blinking: [] });
  assert.ok(notes.markers.some((m) => m.type === 'no-breath'));
});

test('a quiet pause with no breathing is never "out of air"', () => {
  const breathTrace = trace(0, 60, (t) => (t >= 20 && t < 40 ? 0 : Math.sin((2 * Math.PI * t) / 4)));
  const talking = []; for (let t = 0; t <= 60; t += 0.2) talking.push({ t: +t.toFixed(1), value: 0 });
  assert.equal(breathlessRuns(talking, detectBreaths(breathTrace)).length, 0);
});
