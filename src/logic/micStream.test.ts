import { describe, it, expect, vi } from 'vitest';
import { isOneChannel, isSingstar, openMicStream } from './micStream';

const err = (name: string) => Object.assign(new Error(name), { name });
const RAW = { echoCancellation: false, autoGainControl: false, noiseSuppression: false };
const DEFAULT_MIC = { id: 'default microphone', getAudioTracks: () => [] } as unknown as MediaStream;
const USB_MIC = { id: 'usb microphone', getAudioTracks: () => [] } as unknown as MediaStream;

/**
 * A browser's getUserMedia: `byId` is what asking for a device by id gives,
 * `byDefault` what asking for no device in particular gives (an Error rejects)
 */
const browser = ({ byId, byDefault }: { byId?: MediaStream | Error, byDefault?: MediaStream | Error }) =>
  vi.fn(async (constraints: MediaStreamConstraints) => {
    const audio = constraints.audio;
    const answer = typeof audio === 'object' && audio.deviceId ? byId : byDefault;
    if (!answer || answer instanceof Error) throw answer ?? err('TypeError');
    return answer;
  });

it('a SingStar receiver is told by its name, any other microphone is none', () => {
  for (const label of ['Wireless Mic #012000304 (1415:0020)', 'USBMIC Serial# 012345678 (1415:0000)', 'Default - USBMIC Serial# 012345678']) expect(isSingstar(label), label).toBe(true);
  for (const label of ['Webcam C920 (046d:082d)', 'Microphone (Realtek High Definition Audio)', 'USB Microphone (1415:2000)', '']) expect(isSingstar(label), label).toBe(false);
});

describe('openMicStream', () => {
  it('no device chosen: the default microphone, raw, asked for once', async () => {
    const getUserMedia = browser({ byDefault: DEFAULT_MIC });
    const onDeviceGone = vi.fn();
    expect(await openMicStream({ onDeviceGone, getUserMedia })).toBe(DEFAULT_MIC);
    expect(getUserMedia.mock.calls).toEqual([[{ audio: RAW }]]);
    expect(onDeviceGone).not.toHaveBeenCalled();
  });

  it('a chosen device that is there: that one exactly, nothing forgotten', async () => {
    const getUserMedia = browser({ byId: USB_MIC, byDefault: DEFAULT_MIC });
    const onDeviceGone = vi.fn();
    expect(await openMicStream({ deviceId: 'usb', onDeviceGone, getUserMedia })).toBe(USB_MIC);
    expect(getUserMedia.mock.calls).toEqual([[{ audio: { ...RAW, deviceId: { exact: 'usb' } } }]]);
    expect(onDeviceGone).not.toHaveBeenCalled();
  });

  it('a remembered device that is gone: the default microphone opens instead, and the caller hears of it', async () => {
    for (const name of ['OverconstrainedError', 'NotFoundError', 'DevicesNotFoundError']) {
      const getUserMedia = browser({ byId: err(name), byDefault: DEFAULT_MIC });
      const onDeviceGone = vi.fn();
      expect(await openMicStream({ deviceId: 'unplugged', onDeviceGone, getUserMedia })).toBe(DEFAULT_MIC);
      expect(getUserMedia.mock.calls).toEqual([
        [{ audio: { ...RAW, deviceId: { exact: 'unplugged' } } }],
        [{ audio: RAW }],
      ]);
      expect(onDeviceGone).toHaveBeenCalledTimes(1);
    }
  });

  it('the default fails too: its error is the one thrown, after one second try, and the device stays remembered', async () => {
    for (const second of ['NotFoundError', 'NotAllowedError']) {
      const getUserMedia = browser({ byId: err('OverconstrainedError'), byDefault: err(second) });
      const onDeviceGone = vi.fn();
      await expect(openMicStream({ deviceId: 'unplugged', onDeviceGone, getUserMedia })).rejects.toMatchObject({ name: second });
      expect(getUserMedia).toHaveBeenCalledTimes(2);
      expect(onDeviceGone).not.toHaveBeenCalled();
    }
  });

  it('any other failure of the chosen device is no reason to try the default', async () => {
    for (const name of ['NotAllowedError', 'NotReadableError', 'AbortError']) {
      const getUserMedia = browser({ byId: err(name), byDefault: DEFAULT_MIC });
      const onDeviceGone = vi.fn();
      await expect(openMicStream({ deviceId: 'usb', onDeviceGone, getUserMedia })).rejects.toMatchObject({ name });
      expect(getUserMedia).toHaveBeenCalledTimes(1);
      expect(onDeviceGone).not.toHaveBeenCalled();
    }
  });

  it('just after a loss any failure but a refusal falls back: the browser may still list the device', async () => {
    const getUserMedia = browser({ byId: err('NotReadableError'), byDefault: DEFAULT_MIC });
    const onDeviceGone = vi.fn();
    expect(await openMicStream({ deviceId: 'usb', onDeviceGone, afterLoss: true, getUserMedia })).toBe(DEFAULT_MIC);
    expect(onDeviceGone).toHaveBeenCalledTimes(1);
    const refused = browser({ byId: err('NotAllowedError'), byDefault: DEFAULT_MIC });
    await expect(openMicStream({ deviceId: 'usb', onDeviceGone, afterLoss: true, getUserMedia: refused })).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('no microphone at all and none chosen: asked once', async () => {
    const getUserMedia = browser({ byDefault: err('NotFoundError') });
    await expect(openMicStream({ onDeviceGone: vi.fn(), getUserMedia })).rejects.toMatchObject({ name: 'NotFoundError' });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('without onDeviceGone (an extra microphone) a device that is gone fails as it is', async () => {
    const getUserMedia = browser({ byId: err('OverconstrainedError'), byDefault: DEFAULT_MIC });
    await expect(openMicStream({ deviceId: 'unplugged', getUserMedia })).rejects.toMatchObject({ name: 'OverconstrainedError' });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });
});

describe('a SingStar receiver: two microphones on one stereo input', () => {
  /** an input with this many channels (undefined: a browser that does not say) */
  const input = (channelCount?: number, label = 'Microphone') => {
    const track = { label, getSettings: () => ({ channelCount, deviceId: 'its id' }), stop: vi.fn() };
    return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream };
  };

  it('either one opens the whole input, asked for in stereo', async () => {
    for (const channel of [0, 1] as const) {
      const { stream } = input(2);
      const getUserMedia = browser({ byId: stream });
      expect(await openMicStream({ deviceId: 'receiver', channel, getUserMedia })).toBe(stream);
      expect(getUserMedia.mock.calls).toEqual([[{ audio: { ...RAW, channelCount: { ideal: 2 }, deviceId: { exact: 'receiver' } } }]]);
    }
  });

  it('an input with one channel has no red microphone: it fails and is let go of', async () => {
    const { stream, track } = input(1);
    const failed = await openMicStream({ deviceId: 'webcam', channel: 1, getUserMedia: browser({ byId: stream }) }).catch((e: unknown) => e);
    expect(isOneChannel(failed)).toBe(true);
    expect(track.stop).toHaveBeenCalledTimes(1);
  });

  it('...but a blue one: the input as it is', async () => {
    const { stream, track } = input(1);
    expect(await openMicStream({ channel: 0, getUserMedia: browser({ byDefault: stream }) })).toBe(stream);
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('a receiver known by its name, opened as any microphone: opened again in stereo, the same device', async () => {
    const first = input(1, 'Default - Wireless Mic (1415:0020)'), second = input(2, 'Wireless Mic (1415:0020)');
    const getUserMedia = browser({ byDefault: first.stream, byId: second.stream });
    expect(await openMicStream({ getUserMedia })).toBe(second.stream);
    expect(first.track.stop).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls).toEqual([[{ audio: RAW }], [{ audio: { ...RAW, channelCount: { ideal: 2 }, deviceId: { exact: 'its id' } } }]]);
  });

  it('...and its red one opens though the browser calls it one channel (Chrome on a Mac)', async () => {
    const { stream, track } = input(1, 'Wireless Mic (1415:0020)');
    const getUserMedia = browser({ byId: stream });
    expect(await openMicStream({ deviceId: 'receiver', channel: 1, getUserMedia })).toBe(stream);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(track.stop).not.toHaveBeenCalled();
  });
});
