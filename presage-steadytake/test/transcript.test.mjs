import test from 'node:test';
import assert from 'node:assert/strict';
import { phraseAt } from '../lib/transcript.mjs';
import { buildNotes } from '../lib/coach.mjs';

const words = 'so the thing about this episode is that we kept going and going without a single pause at all'
  .split(' ')
  .map((w, i) => ({ start: 50 + i * 0.5, end: 50.4 + i * 0.5, word: w }));

test('phraseAt returns the last words before the air ran out', () => {
  const p = phraseAt(words, 50, 59.5);
  assert.ok(p.startsWith('…'));
  assert.ok(p.endsWith('at all'), p);
  assert.ok(p.split(' ').length <= 12);
});

test('no transcript, no phrase', () => {
  assert.equal(phraseAt([], 1, 2), null);
});

test('an out-of-air marker names the line when a transcript is given', () => {
  const s = { talking: [], breathTrace: [], breathing: [], pulse: [] };
  for (let t = 0; t <= 80; t += 0.1) {
    s.talking.push({ t, value: t > 48 && t < 62 ? 1 : 0 });
    // breathing every 4 s, except a still chest from 46 to 62 s
    const v = t > 46 && t < 62 ? 0 : Math.sin((2 * Math.PI * t) / 4);
    s.breathTrace.push({ t, value: v });
  }
  const n = buildNotes(s, { words });
  const m = n.markers.find((x) => x.type === 'no-breath');
  assert.ok(m, 'marker');
  assert.ok(m.phrase && m.label.includes(m.phrase), m.label);
});
