import { describe, it, expect, vi } from 'vitest';
import { inputOf, isSingstar, openMicStream, redMicOf } from './micStream';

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
  for (const label of ['Wireless Mic #012000304 (1415:0020)', 'USBMIC Serial# 012345678 (1415:0000)', 'Default - USBMIC Serial# 012345678', 'Wireless Mic #012000304']) expect(isSingstar(label), label).toBe(true);
  for (const label of ['Webcam C920 (046d:082d)', 'Microphone (Realtek High Definition Audio)', 'USB Microphone (1415:2000)', 'Wireless Mic', '']) expect(isSingstar(label), label).toBe(false);
});

describe('openMicStream', () => {
  it('no device chosen: the default microphone, raw, asked for once', async () => {
    const getUserMedia = browser({ byDefault: DEFAULT_MIC });
    const onDeviceGone = vi.fn();
    expect(await openMicStream({ onDeviceGone, getUserMedia })).toEqual({ stream: DEFAULT_MIC });
    expect(getUserMedia.mock.calls).toEqual([[{ audio: RAW }]]);
    expect(onDeviceGone).not.toHaveBeenCalled();
  });

  it('a chosen device that is there: that one exactly, nothing forgotten', async () => {
    const getUserMedia = browser({ byId: USB_MIC, byDefault: DEFAULT_MIC });
    const onDeviceGone = vi.fn();
    expect(await openMicStream({ deviceId: 'usb', onDeviceGone, getUserMedia })).toEqual({ stream: USB_MIC });
    expect(getUserMedia.mock.calls).toEqual([[{ audio: { ...RAW, deviceId: { exact: 'usb' } } }]]);
    expect(onDeviceGone).not.toHaveBeenCalled();
  });

  it('a remembered device that is gone: the default microphone opens instead, and the caller hears of it', async () => {
    for (const name of ['OverconstrainedError', 'NotFoundError', 'DevicesNotFoundError']) {
      const getUserMedia = browser({ byId: err(name), byDefault: DEFAULT_MIC });
      const onDeviceGone = vi.fn();
      expect(await openMicStream({ deviceId: 'unplugged', onDeviceGone, getUserMedia })).toEqual({ stream: DEFAULT_MIC });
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
    expect(await openMicStream({ deviceId: 'usb', onDeviceGone, afterLoss: true, getUserMedia })).toEqual({ stream: DEFAULT_MIC });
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
  const STEREO = { ...RAW, channelCount: { ideal: 2 } };
  const input = (label: string) => {
    const track = { label, getSettings: () => ({ channelCount: 1, deviceId: 'its id' }), stop: vi.fn() }; // (Chrome on a Mac does not call it stereo)
    return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream };
  };

  it('its red microphone has an id of its own, on the same input', () => {
    expect(inputOf(redMicOf('receiver'))).toEqual({ deviceId: 'receiver', red: true });
    expect(inputOf('receiver')).toEqual({ deviceId: 'receiver', red: false });
  });

  it('the red one: the whole input in stereo, its second channel', async () => {
    const { stream, track } = input('Wireless Mic (1415:0020)');
    const getUserMedia = browser({ byId: stream });
    expect(await openMicStream({ deviceId: redMicOf('receiver'), getUserMedia })).toEqual({ stream, channel: 1 });
    expect(getUserMedia.mock.calls).toEqual([[{ audio: { ...STEREO, deviceId: { exact: 'receiver' } } }]]);
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('chosen as any microphone, it is the blue one: opened again in stereo, the same device, its first channel', async () => {
    const first = input('Default - Wireless Mic (1415:0020)'), second = input('Wireless Mic (1415:0020)');
    const getUserMedia = browser({ byDefault: first.stream, byId: second.stream });
    expect(await openMicStream({ getUserMedia })).toEqual({ stream: second.stream, channel: 0 });
    expect(first.track.stop).toHaveBeenCalledTimes(1);
    expect(getUserMedia.mock.calls).toEqual([[{ audio: RAW }], [{ audio: { ...STEREO, deviceId: { exact: 'its id' } } }]]);
  });

  it('gone: the default microphone in its place is one whole microphone', async () => {
    const onDeviceGone = vi.fn();
    const getUserMedia = browser({ byId: err('OverconstrainedError'), byDefault: DEFAULT_MIC });
    expect(await openMicStream({ deviceId: redMicOf('receiver'), onDeviceGone, getUserMedia })).toEqual({ stream: DEFAULT_MIC });
    expect(onDeviceGone).toHaveBeenCalledTimes(1);
  });
});
