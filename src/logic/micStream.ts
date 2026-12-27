// Opening the microphone's stream for the pitch pipeline (MicrophoneInput.ts).
// On its own so the rule for a remembered device that is gone can be tested
// without the pitch workers.

import { parseMicId, pickChannel, type MicChannel } from './micChannels';

/** The voice as it is: the pitch detector wants no echo cancellation, gain control or noise suppression */
const RAW_AUDIO = { echoCancellation: false, autoGainControl: false, noiseSuppression: false };

/**
 * A device asked for by its id is not there. Chrome says OverconstrainedError
 * while another microphone is plugged in and NotFoundError with none at all
 * (DevicesNotFoundError: the same, in old spelling).
 */
export const isDeviceGone = (e: unknown): boolean => {
  const name = typeof e === 'object' && e !== null && 'name' in e ? e.name : undefined;
  return name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'DevicesNotFoundError';
};

/** Access refused, in every spelling browsers use */
export const isDenied = (e: unknown): boolean => {
  const name = typeof e === 'object' && e !== null && 'name' in e ? e.name : undefined;
  return name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError';
};

/**
 * `max` tries within `windowMs`: true while one more is allowed (and counts
 * it). For what would otherwise start again and again: a microphone that comes
 * and goes, a pitch worker that crashes each time.
 */
export function createAttemptLimit(max: number, windowMs: number, now: () => number = () => performance.now()): () => boolean {
  let tries: number[] = [];
  return () => {
    const t = now();
    tries = tries.filter(at => t - at < windowMs);
    if (tries.length >= max) return false;
    tries.push(t);
    return true;
  };
}

/**
 * Calls `fn` once when the track ends by itself: unplugged, Bluetooth gone,
 * access withdrawn, a phone's system taking the microphone. Our own stop()
 * fires no 'ended', and an interruption that only mutes the track (an iPhone's
 * call, mostly) is none either: that one comes back. Returns a function that
 * stops listening.
 */
export function whenTrackEnds(track: Pick<MediaStreamTrack, 'readyState' | 'addEventListener' | 'removeEventListener'>, fn: () => void): () => void {
  if (track.readyState === 'ended') { // (while the pitch detector was still loading)
    const id = setTimeout(fn);
    return () => clearTimeout(id);
  }
  const ended = () => fn();
  track.addEventListener('ended', ended, { once: true });
  return () => track.removeEventListener('ended', ended);
}

/**
 * The microphone's stream: the device asked for, the browser's default without one.
 *   onDeviceGone: with it, a device that is gone (unplugged, the id of another
 *     browser profile) is no reason to fail: the default microphone is asked
 *     for once instead, and when that opens this is called, for the caller to
 *     forget the id. A second failure is the one thrown. Without it there is
 *     no second try (an extra microphone must not turn into a copy of the
 *     default one).
 *   afterLoss: the microphone just went away: whatever fails with the device
 *     then, access withheld aside, counts as gone (the browser may still list it)
 * A deviceId may mean one channel of a stereo device (micChannels.ts): the
 * stream is that channel alone then. The default in its place is a whole one.
 *   getUserMedia, pick: for tests.
 */
export async function openMicStream({ deviceId, onDeviceGone, afterLoss = false, getUserMedia = constraints => navigator.mediaDevices.getUserMedia(constraints), pick = pickChannel }: {
  deviceId?: string,
  onDeviceGone?: () => void,
  afterLoss?: boolean,
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
  pick?: (stream: MediaStream, channel: MicChannel) => Promise<MediaStream>,
} = {}): Promise<MediaStream> {
  if (!deviceId) return getUserMedia({ audio: RAW_AUDIO });
  const { deviceId: device, channel } = parseMicId(deviceId);
  try {
    if (!channel) return await getUserMedia({ audio: { ...RAW_AUDIO, deviceId: { exact: device } } });
    const both = await getUserMedia({ audio: { ...RAW_AUDIO, deviceId: { exact: device }, channelCount: { ideal: 2 } } });
    try {
      return await pick(both, channel);
    } catch (e) {
      both.getTracks().forEach(t => t.stop()); // no way to split it: let go of the microphone
      throw e;
    }
  } catch (e) {
    if (!onDeviceGone || !(isDeviceGone(e) || (afterLoss && !isDenied(e)))) throw e;
  }
  const stream = await getUserMedia({ audio: RAW_AUDIO });
  onDeviceGone();
  return stream;
}
