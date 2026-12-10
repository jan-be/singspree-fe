/**
 * Recording a voice comment (the watch page): the microphone through the
 * browser's own recorder, with a loudness meter while it runs. The microphone
 * is open only between start() and the recording's end.
 *
 * What comes out is whatever the browser records (WebM/Opus in Chrome and
 * Firefox, MP4/AAC in Safari); the backend re-encodes it (songSocial.ts).
 */

import { tvAppWithoutMic } from './tvApp';

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
/** Voice needs little: keeps 30 s far under the upload limit */
const BITS_PER_SECOND = 48_000;
/** How often the meter is read (ms) */
const METER_MS = 80;

// (the Fire TV app on a TV grants no microphone: recorded comments are listened to there, not made)
export const voiceNotesSupported = () =>
  typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && !tvAppWithoutMic();

export interface VoiceNote {
  blob: Blob;
  seconds: number;
  /** loudness 0..100 every METER_MS while it was recorded */
  levels: number[];
}

export interface VoiceNoteRecorder {
  /** end the recording and get it */
  stop(): Promise<VoiceNote>;
  /** end it and throw it away */
  cancel(): void;
}

/**
 * Start recording. `onLevel(level, seconds)` runs every METER_MS; after
 * `maxSeconds` the recording ends by itself (`onLimit` gets it). Rejects when
 * the microphone is refused or missing (the error's name says which).
 */
export async function recordVoiceNote({ maxSeconds, onLevel, onLimit }: {
  maxSeconds: number;
  onLevel?: (level: number, seconds: number) => void;
  onLimit?: (note: VoiceNote) => void;
}): Promise<VoiceNoteRecorder> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const type = TYPES.find(t => MediaRecorder.isTypeSupported?.(t));
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: BITS_PER_SECOND });
  } catch (e) {
    stream.getTracks().forEach(t => t.stop());
    throw e;
  }

  const chunks: Blob[] = [];
  const levels: number[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };

  // The meter: the loudest sample of each read
  const Ctx = window.AudioContext ?? window.webkitAudioContext;
  const ctx = Ctx ? new Ctx() : null;
  const analyser = ctx?.createAnalyser() ?? null;
  if (ctx && analyser) {
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
  }
  const samples = analyser ? new Float32Array(analyser.fftSize) : null;
  const startedAt = performance.now();
  const elapsed = () => (performance.now() - startedAt) / 1000;

  let ended = false;
  let done: Promise<VoiceNote> | null = null;
  const finish = () => (done ??= new Promise<VoiceNote>((resolve) => {
    const seconds = elapsed();
    ended = true;
    clearInterval(meter);
    recorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      ctx?.close().catch(() => {});
      resolve({ blob: new Blob(chunks, { type: recorder.mimeType || type || 'audio/webm' }), seconds, levels });
    };
    if (recorder.state !== 'inactive') recorder.stop(); else recorder.onstop?.(new Event('stop'));
  }));

  const meter = setInterval(() => {
    if (ended) return;
    let top = 0;
    if (analyser && samples) {
      analyser.getFloatTimeDomainData(samples);
      for (const v of samples) top = Math.max(top, Math.abs(v));
    }
    const level = Math.min(100, Math.round(top * 140));
    levels.push(level);
    const seconds = elapsed();
    onLevel?.(level, seconds);
    if (seconds >= maxSeconds) finish().then(note => onLimit?.(note));
  }, METER_MS);

  recorder.start();

  return {
    stop: finish,
    cancel() { finish().catch(() => {}); },
  };
}
