import { describe, it, expect, vi } from 'vitest';
import type { StretchNode } from 'signalsmith-stretch';
import { createKeyShift, keyShiftPaths } from './keyShift';

// What the key shift uses of Web Audio, enough to follow its wiring: nodes
// that remember what they play into, gains that remember their last ramp.
// (The shifter itself, in a real Chrome: claude-generated/key-shift/check.mjs.)
class FakeNode {
  to: FakeNode[] = [];
  constructor(public name: string) {}
  connect(node: FakeNode) { this.to.push(node); return node; }
}
class FakeGain extends FakeNode {
  gain = {
    value: 1,
    cancelScheduledValues: () => {},
    setValueAtTime: () => {},
    linearRampToValueAtTime: (v: number) => { this.gain.value = v; },
  };
}
class FakeShifter extends FakeNode {
  scheduled: object[] = [];
  schedule = vi.fn(async (change: object) => { this.scheduled.push(change); });
  latency = vi.fn(async () => 0.15);
  configure = vi.fn(async () => {});
}

function setup({ fail = false, slowMs = 0, paths = 'split' as 'split' | 'mix' } = {}) {
  const made: FakeGain[] = [];
  const shifters: FakeShifter[] = [];
  const ctx = {
    currentTime: 0,
    createGain: () => { const g = new FakeGain(`gain${made.length}`); made.push(g); return g; },
    createConstantSource: () => Object.assign(new FakeNode('idle'), { offset: { value: 1 }, start: vi.fn() }),
  };
  const vocals = new FakeNode('vocals'), karaoke = new FakeNode('karaoke'), out = new FakeNode('out');
  const changes: string[] = [];
  const makeNode = vi.fn(async () => {
    if (fail) throw new Error('no AudioWorklet here');
    if (slowMs) await new Promise(r => setTimeout(r, slowMs));
    const s = new FakeShifter(`shifter${shifters.length}`);
    shifters.push(s);
    return s as unknown as StretchNode;
  });
  const shift = createKeyShift(
    ctx as unknown as BaseAudioContext,
    keyShiftPaths({
      karaoke: karaoke as unknown as AudioNode, vocals: vocals as unknown as AudioNode,
      karaokeOut: out as unknown as AudioNode, vocalsOut: out as unknown as AudioNode,
    }, paths === 'mix'),
    { onChange: () => changes.push(`${shift.state}:${shift.key}`), makeNode },
  );
  const settle = () => new Promise(r => setTimeout(r, 0));
  return { shift, vocals, karaoke, out, made, shifters, changes, makeNode, settle };
}

describe('createKeyShift', () => {
  it("plays straight through in the recording's key, and loads nothing", () => {
    const { shift, vocals, karaoke, out, made, makeNode } = setup();
    expect(made).toHaveLength(2); // a direct way per stem
    expect(vocals.to).toEqual([made[0]]);
    expect(karaoke.to).toEqual([made[1]]);
    expect(made.every(g => g.to[0] === out && g.gain.value === 1)).toBe(true);
    shift.set(0);
    expect(makeNode).not.toHaveBeenCalled();
    expect([shift.key, shift.latency, shift.state]).toEqual([0, 0, 'off']);
  });

  it('the first other key loads the shifters, and the sound follows once they are in', async () => {
    const { shift, vocals, karaoke, out, made, shifters, changes, settle } = setup();
    shift.set(2);
    expect([shift.key, shift.wanted, shift.state]).toEqual([0, 2, 'loading']);
    await settle();
    expect([shift.key, shift.latency, shift.state]).toEqual([2, 0.15, 'on']);
    // the vocals keep their formants, the instrumental moves whole
    expect(shifters.map(s => s.scheduled.at(-1))).toEqual([
      { active: true, semitones: 2, formantCompensation: true },
      { active: true, semitones: 2, formantCompensation: false },
    ]);
    // each stem plays into its shifter as well, whose own gain is now open and the direct way closed
    expect(vocals.to).toContain(shifters[0]);
    expect(karaoke.to).toContain(shifters[1]);
    const [directV, directK, movedV, movedK] = made;
    expect([directV.gain.value, directK.gain.value, movedV.gain.value, movedK.gain.value]).toEqual([0, 0, 1, 1]);
    expect(shifters[0].to).toEqual([movedV]);
    expect(movedV.to).toEqual([out]);
    expect(changes).toEqual(['loading:0', 'on:2']);
  });

  it('another key is a new pitch on the same shifters; back at the recording\'s they idle and the direct way opens', async () => {
    const { shift, made, shifters, makeNode, settle } = setup();
    shift.set(2);
    await settle();
    shift.set(-3);
    expect(makeNode).toHaveBeenCalledTimes(2);
    expect([shift.key, shift.latency]).toEqual([-3, 0.15]);
    expect(shifters[0].scheduled.at(-1)).toEqual({ active: true, semitones: -3, formantCompensation: true });
    shift.set(0);
    expect([shift.key, shift.latency, shift.state]).toEqual([0, 0, 'off']);
    expect(shifters.map(s => s.scheduled.at(-1))).toEqual([{ active: false }, { active: false }]);
    expect(made.map(g => g.gain.value)).toEqual([1, 1, 0, 0]);
    shift.set(4);
    expect(makeNode).toHaveBeenCalledTimes(2); // (no second load)
    expect([shift.key, shift.state]).toEqual([4, 'on']);
  });

  it('a key taken back while the shifters load is never played', async () => {
    const { shift, shifters, settle } = setup();
    shift.set(3);
    shift.set(0);
    await settle();
    expect([shift.key, shift.state]).toEqual([0, 'off']);
    expect(shifters.every(s => s.scheduled.length === 0)).toBe(true);
  });

  it('a light device sends both stems through one shifter, formants and all', async () => {
    const { shift, vocals, karaoke, shifters, made, settle } = setup({ paths: 'mix' });
    expect(vocals.to).toEqual([made[0]]);
    expect(karaoke.to).toEqual([made[0]]);
    shift.set(1);
    await settle();
    expect(shifters).toHaveLength(1);
    expect(shifters[0].scheduled.at(-1)).toEqual({ active: true, semitones: 1, formantCompensation: false });
  });

  it("without a shifter the song stays in its own key, and says so", async () => {
    const { shift, made, changes, makeNode, settle } = setup({ fail: true });
    shift.set(2);
    await settle();
    expect([shift.key, shift.latency, shift.state]).toEqual([0, 0, 'failed']);
    expect(made.slice(0, 2).every(g => g.gain.value === 1)).toBe(true);
    expect(changes.at(-1)).toBe('failed:0');
    const calls = makeNode.mock.calls.length;
    shift.set(3); // (not tried again)
    await settle();
    expect(makeNode.mock.calls.length).toBe(calls);
  });

  it('a shifter that comes after the page gave up on it is used after all', async () => {
    vi.useFakeTimers();
    try {
      const { shift, changes } = setup({ slowMs: 12_000 });
      shift.set(2);
      await vi.advanceTimersByTimeAsync(11_000);
      expect(shift.state).toBe('failed');
      shift.set(0); // (the host page takes the key back)
      await vi.advanceTimersByTimeAsync(2_000);
      expect([shift.state, changes.at(-1)]).toEqual(['off', 'off:0']);
      shift.set(3);
      expect([shift.key, shift.state]).toEqual([3, 'on']);
    } finally {
      vi.useRealTimers();
    }
  });
});
