// Thin wrapper around the SmartSpectra Node SDK.
// Turns the SDK's protobuf `metrics` packets into flat, de-duplicated samples:
//   { kind: 'breathing' | 'pulse' | 'talking' | 'blinking' | 'breathTrace', t, value, stable, confidence }
// `t` is seconds since the first sample of the session.
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import {
  SmartSpectraSDK,
  CameraSelection,
  MetricType,
  ValidationCode,
  SmartSpectraErrorCode,
  ProcessingStatus,
  PixelFormat,
  decodeMetrics,
} from '@smartspectra/node-sdk';

const VALIDATION_NAMES = Object.fromEntries(Object.entries(ValidationCode).map(([k, v]) => [v, k]));
const ERROR_NAMES = Object.fromEntries(Object.entries(SmartSpectraErrorCode).map(([k, v]) => [v, k]));
const STATUS_NAMES = Object.fromEntries(Object.entries(ProcessingStatus).map(([k, v]) => [v, k]));

export const DEFAULT_METRICS = [
  MetricType.CHEST_BREATHING,
  MetricType.BREATHING_RATE,
  MetricType.PULSE_RATE,
  MetricType.TALKING,
  MetricType.BLINKING,
];

/**
 * @param {object} opts
 * @param {string} opts.apiKey
 * @param {{type:'file', path:string, realtime:boolean, fps:number} | {type:'camera'}} opts.source
 * @param {number[]} [opts.metrics]
 * @param {boolean} [opts.telemetry]
 */
export function createSession({ apiKey, source, metrics = DEFAULT_METRICS, telemetry = false }) {
  const out = new EventEmitter();
  const sdk = new SmartSpectraSDK({
    apiKey,
    requestedMetrics: metrics,
    enableTelemetry: telemetry,
  });

  let t0 = null; // first timestamp (µs) seen in this session
  const seen = new Set(); // kind:timestamp, the SDK repeats recent samples in each packet
  // For a recorded take the SDK stamps samples with the video's own playback position,
  // so seconds = position in the take (lines up with the editor). For the camera we
  // count from the first sample.
  const toSec = (ts) => {
    const n = Number(ts);
    if (source.type === 'file' || source.type === 'ffmpeg') return n / 1e6;
    if (t0 === null) t0 = n;
    return (n - t0) / 1e6;
  };

  const push = (kind, m, valueKey = 'value') => {
    if (!m || m.timestamp === undefined || m.timestamp === null) return;
    const key = `${kind}:${m.timestamp}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.emit('sample', {
      kind,
      t: toSec(m.timestamp),
      tsUs: Number(m.timestamp),
      value: valueKey === 'detected' ? (m.detected ? 1 : 0) : Number(m[valueKey]),
      stable: Boolean(m.stable),
      confidence: m.confidence === undefined ? null : Number(m.confidence),
    });
  };

  sdk.on('metrics', (buf) => {
    const m = decodeMetrics(buf);
    if (Buffer.isBuffer(m)) return;
    for (const s of m.breathing?.rate ?? []) push('breathing', s);
    for (const s of m.breathing?.upperTrace ?? []) push('breathTrace', s);
    for (const s of m.cardio?.pulseRate ?? []) push('pulse', s);
    for (const s of m.face?.talking ?? []) push('talking', s, 'detected');
    for (const s of m.face?.blinking ?? []) push('blinking', s, 'detected');
  });

  sdk.on('validationStatus', (code, ts, hint) => {
    out.emit('validation', { code: VALIDATION_NAMES[code] ?? String(code), hint });
  });
  sdk.on('processingStatus', (status) => {
    const name = STATUS_NAMES[status] ?? String(status);
    out.emit('status', name);
    if (name === 'kIdle' && started) out.emit('end');
  });
  sdk.on('error', (code, message, retryable) => {
    out.emit('sdkError', { code: ERROR_NAMES[code] ?? String(code), message, retryable });
  });

  if (source.type === 'file') {
    // Real-time playback: one frame per frame interval, so the dashboard moves at the
    // speed the take was recorded. The SDK still measures frame rate from the video's
    // own timestamps, so the delay changes only playback speed.
    const interframeDelayMs = source.realtime ? Math.round(1000 / (source.fps || 30)) : 0;
    sdk.useFile(source.path, { interframeDelayMs });
  } else if (source.type === 'ffmpeg') {
    sdk.useCustomInput();
  } else {
    // --camera <id> picks a camera by the id SmartSpectraSDK.availableCameras() reports
    // (Windows and Linux cameras do not report front/back). Default: the system default camera.
    const cams = SmartSpectraSDK.availableCameras?.() ?? [];
    if (cams.length) console.log('Cameras: ' + cams.map((c) => `${c.id} (${c.name ?? c.label ?? 'camera'})`).join(', '));
    sdk.useCamera(source.id ? CameraSelection.byId(String(source.id)) : CameraSelection.default);
  }

  let started = false;
  let grabber = null;
  out.start = () => {
    sdk.start();
    started = true;
    if (source.type === 'ffmpeg') grabber = startGrabber(source, sdk, out);
  };
  out.stop = async () => {
    await grabber?.stop();
    await sdk.stopAsync();
    await sdk.destroy();
  };
  return out;
}

/**
 * Camera frames through ffmpeg, for cameras the SDK's own capture does not list (virtual
 * cameras such as a phone-as-webcam app on Windows show up only in DirectShow).
 * ffmpeg decodes the camera, SteadyTake pushes each frame to the SDK with sendFrame(), and the
 * same frames can be saved to `record` so a demo video lines up exactly with the numbers.
 * Timestamps are microseconds since the first frame, so sample time = position in the recording.
 * source: { type:'ffmpeg', input: ['-f','dshow','-i','video=Iriun Webcam'], width, height, fps, record?, ffmpeg? }
 */
function startGrabber(source, sdk, out) {
  const W = source.width || 1280;
  const H = source.height || 720;
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,fps=${source.fps || 30}`;
  const args = ['-hide_banner', '-loglevel', 'error', ...source.input];
  if (source.record) {
    args.push('-filter_complex', `[0:v]${fit},split=2[a][b]`, '-map', '[a]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
    args.push('-map', '[b]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-y', source.record);
  } else {
    args.push('-vf', fit, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
  }
  const p = spawn(source.ffmpeg || 'ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let stopping = false;
  const exited = new Promise((r) => p.on('exit', r));
  const frameBytes = W * H * 3;
  let pending = Buffer.alloc(0);
  let first = null;
  let lastTs = 0;
  p.stdout.on('data', (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= frameBytes) {
      const frame = pending.subarray(0, frameBytes);
      pending = pending.subarray(frameBytes);
      const now = process.hrtime.bigint();
      if (first === null) {
        first = now;
        out.emit('firstFrame', Date.now()); // wall clock of t = 0, to line up other recordings
      }
      let ts = Number((now - first) / 1000n) + 1;
      if (ts <= lastTs) ts = lastTs + 1;
      lastTs = ts;
      sdk.sendFrame(Buffer.from(frame), W, H, W * 3, PixelFormat.kRGB, ts);
    }
  });
  p.stderr.on('data', (d) => process.stderr.write(`[ffmpeg] ${d}`));
  p.on('exit', (code) => {
    if (code && !stopping) out.emit('sdkError', { code: 'kInputUnavailable', message: `ffmpeg camera input stopped (code ${code})`, retryable: false });
  });
  // 'q' on stdin lets ffmpeg finish the recording file properly
  return {
    stop: async () => {
      stopping = true;
      try {
        p.stdin.write('q');
      } catch {}
      await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
      if (p.exitCode === null) p.kill();
    },
  };
}
