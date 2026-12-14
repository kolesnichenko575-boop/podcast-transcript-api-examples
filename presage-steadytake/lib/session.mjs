// Thin wrapper around the SmartSpectra Node SDK.
// Turns the SDK's protobuf `metrics` packets into flat, de-duplicated samples:
//   { kind: 'breathing' | 'pulse' | 'talking' | 'blinking' | 'breathTrace', t, value, stable, confidence }
// `t` is seconds since the first sample of the session.
import { EventEmitter } from 'node:events';
import {
  SmartSpectraSDK,
  CameraSelection,
  MetricType,
  ValidationCode,
  SmartSpectraErrorCode,
  ProcessingStatus,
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
    if (source.type === 'file') return n / 1e6;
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
  } else {
    // --camera <id> picks a camera by the id SmartSpectraSDK.availableCameras() reports
    // (Windows and Linux cameras do not report front/back). Default: the system default camera.
    const cams = SmartSpectraSDK.availableCameras?.() ?? [];
    if (cams.length) console.log('Cameras: ' + cams.map((c) => `${c.id} (${c.name ?? c.label ?? 'camera'})`).join(', '));
    sdk.useCamera(source.id ? CameraSelection.byId(String(source.id)) : CameraSelection.default);
  }

  let started = false;
  out.start = () => {
    sdk.start();
    started = true;
  };
  out.stop = async () => {
    await sdk.stopAsync();
    await sdk.destroy();
  };
  return out;
}
