import { test } from 'node:test';
import assert from 'node:assert/strict';
import { talkingRuns, climbs, buildNotes, toLabelTrack, median } from '../lib/coach.mjs';

const series = (from, to, step, f) => { const o = []; for (let t = from; t <= to + 1e-9; t += step) o.push({ t: +t.toFixed(2), ...f(t) }); return o; };

test('median', () => { assert.equal(median([3, 1, 2]), 2); assert.equal(median([1, 2, 3, 4]), 2.5); assert.equal(median([]), null); });

test('short gaps merge, real pauses split', () => {
  const talk = [
    ...series(0, 10, 0.2, () => ({ value: 1 })),
    { t: 10.4, value: 0 }, // 0.4 s gap: a breath between words
    ...series(10.6, 20, 0.2, () => ({ value: 1 })),
    ...series(20.2, 23, 0.2, () => ({ value: 0 })), // 3 s pause
    ...series(23.2, 30, 0.2, () => ({ value: 1 })),
  ];
  const runs = talkingRuns(talk);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].start, 0);
  assert.equal(runs[0].end, 20);
});

test('climbs use only stable samples and the take median', () => {
  const br = [...series(0, 40, 1, () => ({ value: 14, stable: true })), ...series(41, 50, 1, () => ({ value: 22, stable: true })), { t: 51, value: 40, stable: false }];
  const { base, spans } = climbs(br, 4, 6);
  assert.equal(base, 14);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].peak, 22);
});

test('long talking run plus breathing climb becomes a "rushed" marker', () => {
  const talking = [...series(0, 40, 0.5, () => ({ value: 1 })), ...series(40.5, 45, 0.5, () => ({ value: 0 }))];
  const breathing = [...series(0, 25, 1, () => ({ value: 13, stable: true })), ...series(26, 39, 1, () => ({ value: 21, stable: true })), ...series(40, 80, 1, () => ({ value: 13, stable: true }))];
  const notes = buildNotes({ talking, breathing, pulse: [], blinking: [] });
  assert.equal(notes.markers.length, 1);
  assert.equal(notes.markers[0].type, 'rushed');
  assert.match(toLabelTrack(notes), /^0\.00\t40\.00\tRushed/);
});

test('steady take has no markers', () => {
  const talking = series(0, 60, 0.5, (t) => ({ value: Math.floor(t / 10) % 2 === 0 ? 1 : 0 }));
  const breathing = series(0, 60, 1, () => ({ value: 12, stable: true }));
  const pulse = series(0, 60, 1, () => ({ value: 70, stable: true }));
  const notes = buildNotes({ talking, breathing, pulse, blinking: [] });
  assert.equal(notes.markers.length, 0);
  assert.equal(notes.breathing.median, 12);
});
