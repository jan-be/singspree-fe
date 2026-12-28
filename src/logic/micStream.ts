// Opening the microphone's stream for the pitch pipeline (MicrophoneInput.ts).
// On its own so the rule for a remembered device that is gone can be tested
// without the pitch workers.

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

// Sony's USB ids, which Chrome and Edge put behind the name (0000 wired, 0020 wireless), and the names themselves for
// browsers that leave them out
const SINGSTAR = /\(1415:00[02]0\)|USBMIC|Wireless Mic #\d{6}/i;

/** Whether an input is a SingStar receiver, as far as its name (a device's or a track's label) tells: two microphones, one per channel */
export const isSingstar = (label: string): boolean => SINGSTAR.test(label);

const RED = '#red'; // (no browser has a # in a device id)

/** A receiver's red microphone, as a choice of its own wherever a microphone's id is kept. Its blue one has the input's id itself */
export const redMicOf = (deviceId: string): string => deviceId + RED;

/** The input a microphone's id is on, and whether it is the red one there */
export const inputOf = (micId: string): { deviceId: string, red: boolean } =>
  (micId.endsWith(RED) ? { deviceId: micId.slice(0, -RED.length), red: true } : { deviceId: micId, red: false });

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

/** An opened microphone: `channel`, where it is only one of the input's (a SingStar receiver's: 0 the blue one, 1 the red one) */
export interface OpenedMic {
  stream: MediaStream;
  channel?: 0 | 1;
}

/**
 * The microphone's stream: the one asked for (a device's id, or a receiver's red
 * microphone: redMicOf), the browser's default without one.
 *   onDeviceGone: with it, a device that is gone (unplugged, the id of another
 *     browser profile) is no reason to fail: the default microphone is asked
 *     for once instead, and when that opens this is called, for the caller to
 *     forget the id. A second failure is the one thrown. Without it there is
 *     no second try (an extra microphone must not turn into a copy of the
 *     default one).
 *   afterLoss: the microphone just went away: whatever fails with the device
 *     then, access withheld aside, counts as gone (the browser may still list it)
 *   getUserMedia: for tests.
 *
 * A SingStar receiver is one stereo input with a microphone on each channel. The
 * stream is the whole input, asked for in stereo, and its name counts for more
 * than the channels the browser states (Chrome on a Mac does not call it stereo).
 */
export async function openMicStream({ deviceId: micId, onDeviceGone, afterLoss = false, getUserMedia = constraints => navigator.mediaDevices.getUserMedia(constraints) }: {
  deviceId?: string,
  onDeviceGone?: () => void,
  afterLoss?: boolean,
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
} = {}): Promise<OpenedMic> {
  const STEREO = { ...RAW_AUDIO, channelCount: { ideal: 2 } };
  const open = async (audio: MediaTrackConstraints): Promise<OpenedMic> => {
    const stream = await getUserMedia({ audio });
    const track = stream.getAudioTracks()[0];
    if (!track || !isSingstar(track.label)) return { stream };
    // (only now is it known: as one microphone the browser may have mixed the two)
    const { deviceId: id } = track.getSettings();
    for (const t of stream.getTracks()) t.stop();
    return { stream: await getUserMedia({ audio: { ...STEREO, ...(id && { deviceId: { exact: id } }) } }), channel: 0 };
  };
  if (!micId) return open(RAW_AUDIO);
  const { deviceId, red } = inputOf(micId);
  try {
    if (red) return { stream: await getUserMedia({ audio: { ...STEREO, deviceId: { exact: deviceId } } }), channel: 1 };
    return await open({ ...RAW_AUDIO, deviceId: { exact: deviceId } });
  } catch (e) {
    if (!onDeviceGone || !(isDeviceGone(e) || (afterLoss && !isDenied(e)))) throw e;
  }
  const opened = await open(RAW_AUDIO);
  onDeviceGone();
  return opened;
}

/** One channel of a stereo input as a stream of its own (splitChannel) */
export interface SplitChannel {
  stream: MediaStream;
  /** the browser may hold the sound back until the page was tapped: tried again with every song */
  resume(): void;
  close(): void;
}

/** s: how much later the sound comes out of splitChannel (24-33 ms measured in Chrome 155) */
export const SPLIT_DELAY = 0.025;

/**
 * One channel of a stereo input as a stream of its own, for what takes a whole
 * track: the recording and the voice on the speakers. The pitch does not come
 * this way: it reads its channel from the input itself (micChunker.ts channelOf),
 * without the delay.
 */
export function splitChannel(input: MediaStream, channel: 0 | 1): SplitChannel {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const source = context.createMediaStreamSource(input);
  const splitter = context.createChannelSplitter(2);
  const out = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });
  source.connect(splitter);
  splitter.connect(out, channel);
  const resume = () => { if (context.state !== 'running' && context.state !== 'closed') context.resume().catch(() => {}); };
  resume();
  return {
    stream: out.stream,
    resume,
    close() {
      source.disconnect();
      for (const track of out.stream.getTracks()) track.stop();
      if (context.state !== 'closed') context.close().catch(() => {});
    },
  };
}
