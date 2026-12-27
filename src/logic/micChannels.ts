/**
 * Two microphones in one input: a SingStar receiver, or an audio interface with
 * a microphone in each socket, is one stereo device to the browser, one singer
 * on the left channel and the other on the right. Each channel can be chosen
 * like a device of its own: its id is the device's with the channel behind it.
 * The channels of a device overlap with the whole of it, not with each other.
 */
export type MicChannel = 'left' | 'right';

/** An input as the microphone panel offers it: a device, or one channel of it */
export interface MicChoice {
  deviceId: string;
  groupId: string;
  label: string;
  channel?: MicChannel;
  /** a SingStar receiver's microphone: which receiver, counted from 1 (blue is its left channel, red its right) */
  singstar?: number;
}

const CHANNELS: readonly MicChannel[] = ['left', 'right'];
// (browsers make their ids of letters, digits, + / and =)
const MARK = '#';

/** The device and the channel an id means; no channel: the whole device */
export function parseMicId(id: string): { deviceId: string, channel?: MicChannel } {
  const channel = CHANNELS.find(c => id.endsWith(MARK + c));
  return channel ? { deviceId: id.slice(0, -channel.length - MARK.length), channel } : { deviceId: id };
}

export const channelId = (deviceId: string, channel: MicChannel): string => deviceId + MARK + channel;

/** Both would hear the same microphone: one device, and not one its left and the other its right channel */
export function micsOverlap(a: string, b: string): boolean {
  const x = parseMicId(a), y = parseMicId(b);
  return x.deviceId === y.deviceId && (!x.channel || !y.channel || x.channel === y.channel);
}

/** The other channel of the same device; null for a whole device */
export function otherChannel(id: string): string | null {
  const { deviceId, channel } = parseMicId(id);
  return channel ? channelId(deviceId, channel === 'left' ? 'right' : 'left') : null;
}

type Input = Pick<MediaDeviceInfo, 'deviceId' | 'groupId' | 'label'> & Partial<Pick<InputDeviceInfo, 'getCapabilities'>>;

// SingStar receivers, wired and wireless, by the USB id Chrome puts behind the name: on a Mac
// Chrome does not say that they have two channels
const SINGSTAR = /\(1415:00[02]0\)/;

/** The device says it has two channels (one that cannot say is taken to have one) */
const isStereo = (device: Input): boolean => {
  try { return (device.getCapabilities?.().channelCount?.max ?? 1) >= 2; } catch { return false; }
};

/**
 * The inputs to choose from (enumerateDevices): every device, and a stereo
 * one's channels behind it. A SingStar receiver is its two microphones only:
 * the whole of it would be heard as the blue one.
 */
export function micChoices(inputs: readonly Input[]): MicChoice[] {
  let receivers = 0;
  return inputs.flatMap((device): MicChoice[] => {
    const { deviceId, groupId, label } = device;
    const whole = { deviceId, groupId, label };
    // ('default' and 'communications' are second names of devices that are in the list themselves)
    if (!deviceId || deviceId === 'default' || deviceId === 'communications') return [whole];
    const channels = CHANNELS.map(channel => ({ ...whole, deviceId: channelId(deviceId, channel), channel }));
    if (SINGSTAR.test(label)) {
      const singstar = ++receivers;
      return channels.map(c => ({ ...c, singstar }));
    }
    return isStereo(device) ? [whole, ...channels] : [whole];
  });
}

/** A device chosen whole that is offered by its channels only (a SingStar receiver, from before it was): its left one, what was heard of it. Else the id as it is. */
export function offeredId<T extends string | null>(id: T, choices: readonly Pick<MicChoice, 'deviceId'>[]): T | string {
  if (!id || choices.some(d => d.deviceId === id)) return id;
  const left = channelId(id, 'left');
  return choices.some(d => d.deviceId === left) ? left : id;
}

/**
 * One channel of a stream as a mono stream of its own. The microphone is let go
 * of when its track is stopped, and a microphone that ends by itself ends it.
 */
export async function pickChannel(stream: MediaStream, channel: MicChannel): Promise<MediaStream> {
  const context = new AudioContext({ latencyHint: 'interactive' });
  const [input] = stream.getAudioTracks();
  const source = context.createMediaStreamSource(stream);
  const splitter = context.createChannelSplitter(2);
  const destination = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });
  source.connect(splitter).connect(destination, CHANNELS.indexOf(channel));
  const [track] = destination.stream.getAudioTracks();

  // Without a tap on the page yet the context waits for one
  const resume = () => { context.resume().catch(() => {}); };
  const gestures = ['pointerdown', 'keydown'] as const;
  const stopWaiting = () => { for (const g of gestures) window.removeEventListener(g, resume, true); };
  if (context.state !== 'running') {
    for (const g of gestures) window.addEventListener(g, resume, true);
    context.addEventListener('statechange', () => { if (context.state === 'running') stopWaiting(); });
    resume();
  }

  const stopTrack = track.stop.bind(track);
  const letGo = () => {
    stopTrack();
    stopWaiting();
    for (const t of stream.getTracks()) t.stop();
    source.disconnect(); // (names the source here too: an unreferenced one may be collected while it plays)
    if (context.state !== 'closed') context.close().catch(() => {});
  };
  track.stop = letGo;
  // (a made track never ends by itself, so it is told: micStream.ts whenTrackEnds)
  input.addEventListener('ended', () => { letGo(); track.dispatchEvent(new Event('ended')); }, { once: true });
  return destination.stream;
}
