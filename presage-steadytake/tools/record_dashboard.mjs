#!/usr/bin/env node
// Screen-records the real SteadyTake dashboard while a take runs, for the demo video.
// Needs Playwright (npm i playwright && npx playwright install chromium), not a SteadyTake dependency.
//   node tools/record_dashboard.mjs out-dir -- analyze my-take.mp4
//   node tools/record_dashboard.mjs out-dir -- replay takes/my-take.samples.jsonl
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const outDir = path.resolve(argv[0] ?? 'recording');
const rest = argv.slice(argv.indexOf('--') + 1);
const port = 8790;

const child = spawn(process.execPath, [path.join(here, '..', 'steadytake.mjs'), ...rest, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
// To line the take up with the recording: the first progress line "t=12.3s" printed at wall
// time W means the take's 0:00 played at about W - 12.3 s.
let take0 = null;
const ready = new Promise((res) => child.stdout.on('data', (d) => {
  const str = String(d);
  process.stdout.write(d);
  const m = /t=([\d.]+)s/.exec(str);
  if (m && take0 === null) take0 = Date.now() - Number(m[1]) * 1000;
  if (str.includes('Dashboard:')) res();
}));
const exited = new Promise((res) => child.on('exit', res));
await ready;
const browser = await chromium.launch();
const rec0 = Date.now();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: outDir, size: { width: 1280, height: 720 } } });
const page = await ctx.newPage();
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${port}/`);
console.log(`\n[record] page opened ${Date.now() - t0} ms after launch`);
await exited;
await page.waitForTimeout(2500); // keep the "take finished" card on screen
await ctx.close();
await browser.close();
console.log(`[record] video saved in ${outDir}`);
if (take0 !== null) console.log(`[record] OFFSET_SEC=${((take0 - rec0) / 1000).toFixed(2)} (take 0:00 in the recording)`);
