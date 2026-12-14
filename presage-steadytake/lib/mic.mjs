// Live talking signal from a microphone, for live mode.
// The SDK's visual TALKING caught only 5-13 % of speech in my tests, so live mode can also listen
// to a microphone. ffmpeg's silencedetect runs on the live input; we keep only "speaking now: yes/no".
// No audio is stored or sent anywhere: ffmpeg writes to the null muxer.
import { spawn } from 'node:child_process';

/**
 * @param {string} device  microphone name as Windows lists it (ffmpeg -list_devices true -f dshow -i dummy),
 *                         or "default" on Linux (PulseAudio)
 */
export function createMic(device, { ffmpeg = 'ffmpeg', noiseDb = -35, minSilence = 0.3 } = {}) {
  const input =
    process.platform === 'win32'
      ? ['-f', 'dshow', '-i', `audio=${device}`]
      : process.platform === 'darwin'
        ? ['-f', 'avfoundation', '-i', `:${device}`]
        : ['-f', 'pulse', '-i', device];
  const p = spawn(ffmpeg, ['-hide_banner', '-nostdin', ...input, '-af', `silencedetect=n=${noiseDb}dB:d=${minSilence}`, '-f', 'null', '-'], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let silent = true; // until we hear something
  let heard = false;
  let buf = '';
  p.stderr.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const l of lines) {
      if (l.includes('silence_start')) silent = true;
      else if (l.includes('silence_end')) silent = false;
      else if (!heard && /Stream #0:0.*Audio/.test(l)) {
        heard = true;
        silent = false; // silencedetect reports silence only after minSilence of it
      } else if (/error|could not|cannot/i.test(l)) console.error(`\n[mic] ${l.trim()}`);
    }
  });
  p.on('exit', (code) => {
    if (code) console.error(`\n[mic] ffmpeg stopped (code ${code}); live talking falls back to the SDK only.`);
    silent = true;
  });
  return {
    speaking: () => (silent ? 0 : 1),
    stop: () => p.kill(),
  };
}
