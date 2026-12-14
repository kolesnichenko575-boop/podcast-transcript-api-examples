// Word-level transcript, so an "Out of air" marker can name the line you ran out on.
// Accepts the output of tools/transcribe.py (local faster-whisper: {words:[{start,end,word}]})
// or a Deepgram pre-recorded response (results.channels[0].alternatives[0].words).
import fs from 'node:fs';

export function loadWords(file) {
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const raw = d.words ?? d.results?.channels?.[0]?.alternatives?.[0]?.words ?? [];
  return raw
    .map((w) => ({ start: Number(w.start), end: Number(w.end), word: String(w.punctuated_word ?? w.word ?? '').trim() }))
    .filter((w) => w.word && Number.isFinite(w.start))
    .sort((a, b) => a.start - b.start);
}

/**
 * The words you were saying as the air ran out: the last `tailSec` seconds of a breathless
 * stretch, at most `maxWords` words (the start is cut with "…").
 */
export function phraseAt(words, start, end, { tailSec = 5, maxWords = 12 } = {}) {
  if (!words?.length) return null;
  const from = Math.max(start, end - tailSec);
  const picked = words.filter((w) => w.end > from && w.start < end + 0.3);
  if (!picked.length) return null;
  const cut = picked.length > maxWords;
  const text = picked.slice(-maxWords).map((w) => w.word).join(' ').replace(/[,;:]+$/, '');
  return (cut || picked[0].start > from + 0.5 || words.some((w) => w.start < picked[0].start && w.end > start) ? '…' : '') + text;
}
