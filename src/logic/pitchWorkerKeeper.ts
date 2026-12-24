// pitchWorkerKeeper.ts: a pitch worker that crashes is started again.
//
// A worker that dies says so at most once ('error'), and one the browser took
// away (out of memory) says nothing: it only stops answering. Its WASM memory
// can break too, and then every answer is an error. In all three cases the
// singer got no pitch until they reloaded the page. A few tries, then the
// microphone's owner is told (onGiveUp).

import { createAttemptLimit } from './micStream';
import type { PitchWorkerRequest, PitchWorkerResponse } from './pitchModel';

/** The part of a Worker the keeper uses */
export type PitchWorkerLike = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

export interface PitchWorkerKeeper {
  /** to the worker; dropped while a new one loads */
  post(message: PitchWorkerRequest, transfer: Transferable[]): void;
  stop(): void;
}

// The scheduler sends the next window after a second without an answer
// (inferenceScheduler.ts), so this many are as many seconds of audio. Counted
// in windows, not time: a phone that slept has sent none.
const MAX_UNANSWERED = 5;
const MAX_ERRORS = 30; // answers in a row that are errors: about a second
const RETRY_WAIT_MS = 1000; // before the next try when a new worker does not load

/**
 * @param worker     the first worker, its model loaded
 * @param start      loads another one of the same kind
 * @param onAnswer   every answer to a window
 * @param onRestart  a new worker is ready (whatever the old one was sent is lost)
 * @param onGiveUp   it crashed too often, or no new one loads: no pitch any more
 * @param allow      whether one more try is allowed (three in ten minutes)
 */
export function createPitchWorkerKeeper({ worker, start, onAnswer, onRestart, onGiveUp, allow = createAttemptLimit(3, 10 * 60_000) }: {
  worker: PitchWorkerLike,
  start: () => Promise<PitchWorkerLike>,
  onAnswer: (data: Extract<PitchWorkerResponse, { type: 'detect' }>) => void,
  onRestart: () => void,
  onGiveUp: () => void,
  allow?: () => boolean,
}): PitchWorkerKeeper {
  let current: PitchWorkerLike | null = null; // null while a new one loads, and at the end
  let stopped = false;
  let unanswered = 0, errors = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const use = (w: PitchWorkerLike) => {
    current = w;
    unanswered = errors = 0;
    w.onmessage = ({ data }: MessageEvent<PitchWorkerResponse>) => {
      if (current !== w || data.type !== 'detect') return;
      unanswered = 0;
      errors = data.error ? errors + 1 : 0;
      onAnswer(data);
      if (errors >= MAX_ERRORS) crashed(data.error);
    };
    w.onerror = (e) => { if (current === w) crashed((e as ErrorEvent).message); };
  };

  const crashed = (why?: string) => {
    if (!current) return;
    console.warn('[pitch] the worker crashed:', why || 'no reason given');
    current.terminate();
    current = null;
    restart();
  };

  const restart = () => {
    if (!allow()) { onGiveUp(); return; }
    start().then((w) => {
      if (stopped) { w.terminate(); return; }
      use(w);
      onRestart();
    }, (e: unknown) => {
      console.warn('[pitch] no new worker:', e);
      if (!stopped) timer = setTimeout(restart, RETRY_WAIT_MS);
    });
  };

  use(worker);
  return {
    post(message, transfer) {
      if (!current) return;
      if (++unanswered > MAX_UNANSWERED) { crashed('it does not answer'); return; }
      current.postMessage(message, transfer);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      current?.terminate();
      current = null;
    },
  };
}
