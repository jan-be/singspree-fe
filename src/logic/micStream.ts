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

/** The second microphone of an input that has only one (openMicStream's channel) */
export const isOneChannel = (e: unknown): boolean => typeof e === 'object' && e !== null && 'name' in e && e.name === 'OneChannelError';

// Sony's USB ids, which Chrome and Edge put behind the name (0000 wired, 0020 wireless), and the wired one's own name
const SINGSTAR = /\(1415:00[02]0\)|USBMIC/i;

/** Whether an input is a SingStar receiver, as far as its name (a device's or a track's label) tells: two microphones, one per channel */
export const isSingstar = (label: string): boolean => SINGSTAR.test(label);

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
 *   channel: one microphone of a SingStar receiver, which is one stereo input:
 *     0 the blue one, 1 the red one. The stream is the whole input, asked for in
 *     stereo; the red one of an input that is not fails (isOneChannel). A
 *     receiver known by its name is always asked for in stereo, and its name
 *     counts for more than the channels the browser states (Chrome on a Mac does
 *     not call it stereo).
 *   getUserMedia: for tests.
 */
export async function openMicStream({ deviceId, onDeviceGone, afterLoss = false, channel, getUserMedia = constraints => navigator.mediaDevices.getUserMedia(constraints) }: {
  deviceId?: string,
  onDeviceGone?: () => void,
  afterLoss?: boolean,
  channel?: 0 | 1,
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
} = {}): Promise<MediaStream> {
  const STEREO = { ...RAW_AUDIO, channelCount: { ideal: 2 } };
  const raw = channel === undefined ? RAW_AUDIO : STEREO;
  const open = async (audio: MediaTrackConstraints) => {
    const stream = await getUserMedia({ audio });
    const track = stream.getAudioTracks()[0];
    if (track && isSingstar(track.label)) {
      if (channel !== undefined) return stream;
      // (only now is it known: as one microphone the browser may have mixed the two)
      const { deviceId: id } = track.getSettings();
      for (const t of stream.getTracks()) t.stop();
      return getUserMedia({ audio: { ...STEREO, ...(id && { deviceId: { exact: id } }) } });
    }
    if (channel !== 1 || track?.getSettings().channelCount !== 1) return stream;
    for (const t of stream.getTracks()) t.stop();
    throw Object.assign(new Error('the input has one channel'), { name: 'OneChannelError' });
  };
  if (!deviceId) return open(raw);
  try {
    return await open({ ...raw, deviceId: { exact: deviceId } });
  } catch (e) {
    if (!onDeviceGone || !(isDeviceGone(e) || (afterLoss && !isDenied(e)))) throw e;
  }
  const stream = await open(raw);
  onDeviceGone();
  return stream;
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
