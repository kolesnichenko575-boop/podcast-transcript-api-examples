// Self-contained HTML report (inline SVG, no external scripts, nothing leaves the machine).
import { fmtTime } from './coach.mjs';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const COLORS = { 'no-breath': '#e03131', rushed: '#d9480f', 'long-run': '#e8a33d', 'breathing-up': '#1c7ed6', 'pulse-up': '#c2255c' };

function lineChart(points, { x0, w, dur, y, h, color, label, unit }) {
  const vals = points.map((p) => p.value).filter(Number.isFinite);
  if (!vals.length) return `<text x="${x0}" y="${y + h / 2}" class="muted">${label}: no data</text>`;
  // Scale to the 2nd-98th percentile so one glitch sample does not flatten the whole chart;
  // anything outside is drawn at the edge.
  const sorted = [...vals].sort((a, b) => a - b);
  const q = (f) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(f * (sorted.length - 1))))];
  const lo = Math.floor(q(0.02) - 2);
  const hi = Math.ceil(q(0.98) + 2);
  const X = (t) => x0 + (t / dur) * w;
  const Y = (v) => y + h - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * h;
  const segs = [];
  let cur = [];
  let curStable = null;
  for (const p of points) {
    if (curStable !== null && p.stable !== curStable) {
      segs.push({ stable: curStable, pts: cur });
      cur = cur.slice(-1);
    }
    curStable = p.stable;
    cur.push(p);
  }
  if (cur.length) segs.push({ stable: curStable, pts: cur });
  const paths = segs
    .map((s) => `<polyline fill="none" stroke="${color}" stroke-width="2" ${s.stable ? '' : 'stroke-dasharray="3 3" opacity="0.45"'} points="${s.pts.map((p) => `${X(p.t).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' ')}"/>`)
    .join('');
  return `<text x="${x0}" y="${y - 6}" class="lbl">${label} (${unit}) · dashed = SDK still settling</text>
  <line x1="${x0}" x2="${x0 + w}" y1="${y + h}" y2="${y + h}" stroke="#ddd"/>
  <text x="${x0 - 6}" y="${y + 4}" class="axis" text-anchor="end">${hi}</text>
  <text x="${x0 - 6}" y="${y + h}" class="axis" text-anchor="end">${lo}</text>${paths}`;
}

export function renderReport(notes, samples, name) {
  const W = 960;
  const x0 = 50;
  const w = W - x0 - 20;
  const dur = Math.max(notes.duration, 1);
  const X = (t) => x0 + (t / dur) * w;
  const bands = notes.markers
    .map((m) => `<rect x="${X(m.start)}" y="20" width="${Math.max(2, X(m.end) - X(m.start))}" height="330" fill="${COLORS[m.type]}" opacity="0.12"><title>${esc(m.label)}</title></rect>`)
    .join('');
  const talk = notes.talking.runs
    .map((r) => `<rect x="${X(r.start)}" y="40" width="${Math.max(1, X(r.end) - X(r.start))}" height="18" rx="3" fill="#495057"/>`)
    .join('');
  // green ticks: every breath-in SteadyTake found on the SDK's chest trace
  const breathTicks = (notes.breaths?.times ?? [])
    .map((t) => `<line x1="${X(t)}" x2="${X(t)}" y1="62" y2="74" stroke="#2f9e44" stroke-width="2"/>`)
    .join('');
  const ticks = [];
  const step = dur > 600 ? 60 : dur > 120 ? 30 : 10;
  for (let t = 0; t <= dur; t += step) ticks.push(`<text x="${X(t)}" y="368" class="axis" text-anchor="middle">${fmtTime(t)}</text>`);

  const svg = `<svg viewBox="0 0 ${W} 380" width="100%" role="img" aria-label="Timeline of talking, breathing rate and pulse">
  ${bands}
  <text x="${x0}" y="34" class="lbl">Talking (dark = talking, gaps = pauses; SDK TALKING signal, plus audio speech when the take has sound) · green ticks = breath-ins on the chest trace</text>${talk}${breathTicks}
  ${lineChart(samples.breathing, { x0, w, dur, y: 100, h: 100, color: '#1c7ed6', label: 'Breathing rate', unit: 'breaths/min' })}
  ${lineChart(samples.pulse, { x0, w, dur, y: 240, h: 100, color: '#c2255c', label: 'Pulse', unit: 'bpm' })}
  ${ticks.join('')}
</svg>`;

  const rows = notes.markers.length
    ? notes.markers.map((m) => `<tr><td><span class="dot" style="background:${COLORS[m.type]}"></span>${fmtTime(m.start)}–${fmtTime(m.end)}</td><td>${esc(m.label)}</td></tr>`).join('')
    : '<tr><td colspan="2">No markers: a steady take.</td></tr>';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SteadyTake · ${esc(name)}</title>
<style>
body{font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:1000px;margin:24px auto;padding:0 16px;color:#212529}
h1{font-size:22px;margin:0 0 4px}.muted{color:#868e96;font-size:12px}.lbl{font-size:12px;fill:#495057}.axis{font-size:11px;fill:#868e96}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}.card{border:1px solid #e9ecef;border-radius:10px;padding:10px 14px;min-width:150px}
.card b{display:block;font-size:22px}table{border-collapse:collapse;width:100%}td{border-top:1px solid #e9ecef;padding:8px 6px;vertical-align:top}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px}footer{margin-top:24px;color:#868e96;font-size:12px}
</style></head><body>
<h1>SteadyTake report: ${esc(name)}</h1>
<div class="muted">Measured with Presage SmartSpectra from the speaker's own video. Practice feedback only, not medical advice. Baselines are this speaker's own medians in this take.</div>
<div class="cards">
<div class="card">Length<b>${fmtTime(notes.duration)}</b></div>
<div class="card">Talking<b>${fmtTime(notes.talking.seconds)}</b></div>
<div class="card">Breath-ins seen<b>${notes.breaths?.count ?? '–'}</b></div>
<div class="card">Longest talking with no breath<b>${notes.breaths?.longestWithoutWhileTalking ? Math.round(notes.breaths.longestWithoutWhileTalking) + ' s' : '–'}</b></div>
<div class="card">Longest stretch without a pause<b>${Math.round(notes.talking.longestRun)} s</b></div>
<div class="card">Median breathing<b>${notes.breathing.median ?? '–'} /min</b></div>
<div class="card">Median pulse<b>${notes.pulse.median ?? '–'} bpm</b></div>
<div class="card">Markers<b>${notes.markers.length}</b></div>
</div>
${svg}
<h2>Markers</h2>
<table>${rows}</table>
<footer>Markers are also saved as an Audacity/Tenacity label track (<code>${esc(name)}.labels.txt</code>): File → Import → Labels.</footer>
</body></html>`;
}
