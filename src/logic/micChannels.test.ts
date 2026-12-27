import { describe, it, expect } from 'vitest';
import { channelId, micChoices, micsOverlap, offeredId, otherChannel, parseMicId } from './micChannels';

const input = (deviceId: string, max?: number) => ({
  deviceId, groupId: 'g', label: deviceId,
  getCapabilities: () => (max ? { channelCount: { min: 1, max } } : {}),
});

describe('micChannels', () => {
  it('reads a device and its channel from an id', () => {
    expect(parseMicId('abc+/=')).toEqual({ deviceId: 'abc+/=' });
    expect(parseMicId(channelId('abc+/=', 'left'))).toEqual({ deviceId: 'abc+/=', channel: 'left' });
    expect(parseMicId(channelId('abc+/=', 'right'))).toEqual({ deviceId: 'abc+/=', channel: 'right' });
    expect(otherChannel(channelId('usb', 'left'))).toBe(channelId('usb', 'right'));
    expect(otherChannel('usb')).toBeNull();
  });

  it('a channel overlaps with itself and the whole device, not with the other one', () => {
    const left = channelId('usb', 'left'), right = channelId('usb', 'right');
    expect(micsOverlap(left, right)).toBe(false);
    expect(micsOverlap(left, left)).toBe(true);
    expect(micsOverlap(left, 'usb')).toBe(true);
    expect(micsOverlap('usb', right)).toBe(true);
    expect(micsOverlap('usb', 'usb')).toBe(true);
    expect(micsOverlap(left, channelId('cam', 'left'))).toBe(false);
  });

  it('offers the channels of a stereo device only, and not a second time for its alias', () => {
    const list = micChoices([input('default', 2), input('mono', 1), input('usb', 2), input('silent')]);
    expect(list.map(d => d.deviceId)).toEqual(['default', 'mono', 'usb', 'usb#left', 'usb#right', 'silent']);
    expect(list.map(d => d.channel)).toEqual([undefined, undefined, undefined, 'left', 'right', undefined]);
    // a SingStar receiver, whatever the browser says of it; not the PlayStation Eye of the same maker
    const receiver = { ...input('sing', 1), label: 'Wireless Mic #012000304 (1415:0020)' };
    const mics = micChoices([receiver, input('mono', 1), { ...receiver, deviceId: 'sing2' }]);
    expect(mics.map(d => d.deviceId)).toEqual(['sing#left', 'sing#right', 'mono', 'sing2#left', 'sing2#right']);
    expect(mics.map(d => d.singstar)).toEqual([1, 1, undefined, 2, 2]);
    // chosen whole before: its blue one now
    expect(offeredId('sing', mics)).toBe('sing#left');
    for (const id of ['sing#right', 'mono', 'unplugged', null]) expect(offeredId(id, mics)).toBe(id);
    expect(micChoices([{ ...receiver, label: 'USB Camera (1415:2000)' }])).toHaveLength(1);
    // a browser without getCapabilities, and one that names no device yet
    expect(micChoices([{ deviceId: 'usb', groupId: 'g', label: 'USB' }])).toEqual([{ deviceId: 'usb', groupId: 'g', label: 'USB' }]);
    expect(micChoices([input('', 2)])).toHaveLength(1);
  });
});
