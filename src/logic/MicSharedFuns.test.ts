import { describe, it, expect } from 'vitest';
import { hzToSemitone, noteIntFromPitch, RMS_SILENCE_FLOOR, createNoiseGate } from './MicSharedFuns';

describe('noteIntFromPitch', () => {
  it('converts A4 (440 Hz) to MIDI 69', () => {
    expect(noteIntFromPitch(440)).toBe(69);
  });

  it('converts C4 (261.63 Hz) to MIDI 60', () => {
    expect(noteIntFromPitch(261.63)).toBe(60);
  });

  it('converts A3 (220 Hz) to MIDI 57', () => {
    expect(noteIntFromPitch(220)).toBe(57);
  });

  it('converts C5 (523.25 Hz) to MIDI 72', () => {
    expect(noteIntFromPitch(523.25)).toBe(72);
  });

  it('converts E2 (82.41 Hz) to MIDI 40', () => {
    expect(noteIntFromPitch(82.41)).toBe(40);
  });

  it('converts B5 (987.77 Hz) to MIDI 83', () => {
    expect(noteIntFromPitch(987.77)).toBe(83);
  });

  // Edge cases around rounding boundaries
  it('rounds to nearest semitone', () => {
    // 452.9 Hz is ~49 cents above A4 — actually rounds to 70 (Bb4) since
    // 12 * log2(452.9/440) ≈ 0.503, Math.round(0.503) = 1 → MIDI 70
    expect(noteIntFromPitch(452.9)).toBe(70);
    expect(noteIntFromPitch(466.16)).toBe(70); // Bb4
    // 445 Hz is ~20 cents above A4 — still rounds to 69
    expect(noteIntFromPitch(445)).toBe(69);
  });
});

describe('hzToSemitone', () => {
  it('converts A4 (440 Hz) to UltraStar tone 33', () => {
    expect(hzToSemitone(440)).toBeCloseTo(33, 5);
  });

  it('converts C4 (261.63 Hz) to UltraStar tone ~24', () => {
    expect(hzToSemitone(261.63)).toBeCloseTo(24, 0);
  });

  it('converts A3 (220 Hz) to UltraStar tone 21', () => {
    expect(hzToSemitone(220)).toBeCloseTo(21, 5);
  });

  it('converts C5 (523.25 Hz) to UltraStar tone ~36', () => {
    expect(hzToSemitone(523.25)).toBeCloseTo(36, 0);
  });

  it('returns continuous float (sub-semitone precision)', () => {
    const tone = hzToSemitone(450); // slightly above A4
    expect(tone).toBeGreaterThan(33);
    expect(tone).toBeLessThan(34);
    // Should not be an integer
    expect(tone % 1).not.toBeCloseTo(0, 2);
  });

  it('agrees with noteIntFromPitch after rounding (MIDI-36 = UltraStar)', () => {
    for (const freq of [220, 261.63, 329.63, 440, 523.25, 659.26, 880]) {
      const fromHzToSemitone = Math.round(hzToSemitone(freq));
      const fromNoteInt = noteIntFromPitch(freq) - 36;
      expect(fromHzToSemitone).toBe(fromNoteInt);
    }
  });
});

describe('createNoiseGate at another frame step', () => {
  it('calibrates for the same time, not the same number of frames', () => {
    const gate = createNoiseGate({ stepSeconds: 0.03 }); // 4 frames of 30 ms = 8 frames of 15 ms
    for (let i = 0; i < 4; i++) expect(gate.shouldGate(0.005)).toBe(true);
    expect(gate.shouldGate(0.05)).toBe(false);
  });

  it('lets its noise floor rise at the same rate per second', () => {
    const fast = createNoiseGate();
    const slow = createNoiseGate({ stepSeconds: 0.03 });
    for (let i = 0; i < 8; i++) fast.shouldGate(0.005);
    for (let i = 0; i < 4; i++) slow.shouldGate(0.005);
    // one second of steady noise just under the gate: 67 frames vs 33
    for (let i = 0; i < 66; i++) fast.shouldGate(0.009);
    for (let i = 0; i < 33; i++) slow.shouldGate(0.009);
    expect(slow.getNoiseFloor()).toBeCloseTo(fast.getNoiseFloor(), 3);
  });
});

describe('createNoiseGate', () => {
  it('gates all frames during calibration phase (first 8 frames)', () => {
    const gate = createNoiseGate();
    for (let i = 0; i < 8; i++) {
      expect(gate.shouldGate(0.01)).toBe(true);
    }
  });

  it('passes loud frames after calibration', () => {
    const gate = createNoiseGate();
    // Calibration with quiet noise
    for (let i = 0; i < 8; i++) gate.shouldGate(0.005);
    // A frame well above the noise floor should pass
    expect(gate.shouldGate(0.05)).toBe(false);
  });

  it('gates quiet frames after calibration', () => {
    const gate = createNoiseGate();
    // Calibrate with noise at 0.005
    for (let i = 0; i < 8; i++) gate.shouldGate(0.005);
    // A frame at the noise floor level should be gated (2x multiplier)
    expect(gate.shouldGate(0.005)).toBe(true);
    expect(gate.shouldGate(0.008)).toBe(true);
  });

  it('adapts to different noise floor levels', () => {
    const gateLow = createNoiseGate();
    const gateHigh = createNoiseGate();

    // Low noise floor
    for (let i = 0; i < 8; i++) gateLow.shouldGate(0.002);
    // Higher noise floor (still under the cap)
    for (let i = 0; i < 8; i++) gateHigh.shouldGate(0.008);

    // Both should pass frames that are well above their respective noise floors
    expect(gateLow.shouldGate(0.01)).toBe(false);
    expect(gateHigh.shouldGate(0.05)).toBe(false);

    // Both should gate frames at their respective noise levels
    expect(gateLow.shouldGate(0.002)).toBe(true);
    expect(gateHigh.shouldGate(0.008)).toBe(true);
  });

  it('lets a room louder than the cap through to the model (its confidence rejects noise)', () => {
    const gate = createNoiseGate();
    for (let i = 0; i < 8; i++) gate.shouldGate(0.03);
    expect(gate.getNoiseFloor()).toBe(0.01);
    expect(gate.shouldGate(0.03)).toBe(false);
    expect(gate.shouldGate(0.015)).toBe(true);
  });

  it('never goes below RMS_SILENCE_FLOOR', () => {
    const gate = createNoiseGate();
    // Calibrate with near-zero noise (digital silence)
    for (let i = 0; i < 8; i++) gate.shouldGate(0.0001);
    // Even a tiny signal should be gated because 2x noise < RMS_SILENCE_FLOOR
    // RMS_SILENCE_FLOOR is 0.002, so anything below that stays gated
    expect(gate.shouldGate(0.001)).toBe(true);
    // But a signal above the floor should pass
    expect(gate.shouldGate(0.01)).toBe(false);
  });

  it('tracks noise floor via getNoiseFloor()', () => {
    const gate = createNoiseGate();
    for (let i = 0; i < 8; i++) gate.shouldGate(0.01);
    const floor = gate.getNoiseFloor();
    expect(floor).toBeGreaterThan(0.005);
    expect(floor).toBeLessThan(0.015);
  });

  it('handles gain-scaled signals consistently', () => {
    // Simulate two mic gain levels — both should detect signal vs noise similarly
    const gateFull = createNoiseGate();
    const gateHalf = createNoiseGate();

    // Full gain: noise=0.01, signal=0.1
    for (let i = 0; i < 8; i++) gateFull.shouldGate(0.01);
    // Half gain: noise=0.005, signal=0.05
    for (let i = 0; i < 8; i++) gateHalf.shouldGate(0.005);

    // Both should pass their respective signal levels
    expect(gateFull.shouldGate(0.1)).toBe(false);
    expect(gateHalf.shouldGate(0.05)).toBe(false);

    // Both should gate their respective noise levels
    expect(gateFull.shouldGate(0.01)).toBe(true);
    expect(gateHalf.shouldGate(0.005)).toBe(true);
  });

  it('recovers quickly after a loud transient (mic bump)', () => {
    const gate = createNoiseGate();

    // Calibrate with quiet ambient noise
    for (let i = 0; i < 8; i++) gate.shouldGate(0.005);

    // Normal voice should pass
    expect(gate.shouldGate(0.08)).toBe(false);

    // Loud transient (mic bump) — passes through (not gated)
    expect(gate.shouldGate(0.5)).toBe(false);

    // Post-transient ringing: a burst of elevated frames that may push the
    // noise floor up
    for (let i = 0; i < 20; i++) gate.shouldGate(0.03);

    // After the ringing subsides, normal voice (0.08) must still pass: the
    // noise floor cap keeps the threshold (floor * 2) at 0.02 at most
    expect(gate.shouldGate(0.08)).toBe(false);
  });

  it('caps noise floor so loud calibration does not block voice', () => {
    const gate = createNoiseGate();

    // Calibrate in a very noisy environment
    for (let i = 0; i < 8; i++) gate.shouldGate(0.1);

    // Noise floor should be capped — even soft voice at 0.03 should still pass
    // because the cap prevents the threshold from going above cap * 2 = 0.02
    expect(gate.getNoiseFloor()).toBeLessThanOrEqual(0.01);
    expect(gate.shouldGate(0.03)).toBe(false);
  });

  it('gives its verdict on a level that does not count, the floor staying where it is', () => {
    const gate = createNoiseGate();
    expect(gate.wouldGate(0.5)).toBe(true); // still calibrating
    for (let i = 0; i < 9; i++) gate.shouldGate(0.004);
    const floor = gate.getNoiseFloor();
    for (let i = 0; i < 50; i++) gate.wouldGate(0.003);
    expect(gate.getNoiseFloor()).toBe(floor);
    expect(gate.wouldGate(0.05)).toBe(false);
    expect(gate.wouldGate(0.003)).toBe(true);
  });

  it('closes on a quiet voice for good without a ceiling: its floor climbs to the voice', () => {
    const gate = createNoiseGate({ stepSeconds: 0.03 });
    for (let i = 0; i < 4; i++) gate.shouldGate(0.004);   // the room
    expect(gate.shouldGate(0.012)).toBe(false);            // the voice, three times the room: through
    for (let i = 0; i < 100; i++) gate.shouldGate(0.007); // softer words, between the floor and twice the floor: gated, and the floor follows
    let gated = 0;
    for (let i = 0; i < 300; i++) if (gate.shouldGate(0.012)) gated++; // the same voice as before, 9 s of it
    expect(gated).toBe(300);
  });

  it('never closes on a sound louder than its ceiling: the same quiet voice stays through', () => {
    const gate = createNoiseGate({ stepSeconds: 0.03 });
    const ceiling = 0.35 * 0.012;                          // GATE_VOICE_SHARE of the voice's own level
    for (let i = 0; i < 4; i++) gate.shouldGate(0.004, ceiling);
    for (let i = 0; i < 100; i++) expect(gate.shouldGate(0.007, ceiling)).toBe(false);
    for (let i = 0; i < 300; i++) expect(gate.shouldGate(0.012, ceiling)).toBe(false);
    expect(gate.shouldGate(0.003, ceiling)).toBe(true);    // what is far below the voice is still gated
    expect(gate.wouldGate(0.007, ceiling)).toBe(false);
    expect(gate.wouldGate(0.007)).toBe(true);
  });

  it('holds open for a moment after a voice was heard, down to a small share of it', () => {
    const voice = 0.05, ceiling = 0.35 * voice;
    const calibrated = () => {
      const gate = createNoiseGate({ stepSeconds: 0.03 });
      for (let i = 0; i < 4; i++) gate.shouldGate(0.008, ceiling);
      return gate;
    };
    const gate = calibrated();
    expect(gate.shouldGate(0.006, ceiling)).toBe(true);    // nobody was heard: a quiet sound is gated
    gate.heardVoice();
    expect(gate.wouldGate(0.006, ceiling)).toBe(false);
    expect(gate.isQuiet(0.006, ceiling)).toBe(true);       // let through, but no measure of the voice's level
    expect(gate.isQuiet(voice, ceiling)).toBe(false);
    for (let i = 0; i < 20; i++) expect(gate.shouldGate(0.006, ceiling)).toBe(false); // the note's fading end, 0.6 s
    expect(gate.shouldGate(0.006, ceiling)).toBe(true);    // and no longer

    const other = calibrated();
    other.heardVoice();
    expect(other.shouldGate(0.002, ceiling)).toBe(true);   // below 5 % of the voice: the room
    other.heardVoice();
    expect(other.shouldGate(0.0004, 0.35 * 0.001)).toBe(true); // nothing that quiet is a voice
  });

  it('keeps the absolute floor under any ceiling', () => {
    const gate = createNoiseGate({ stepSeconds: 0.03 });
    for (let i = 0; i < 4; i++) gate.shouldGate(0.0005, 0.0001);
    expect(gate.shouldGate(0.001, 0.0001)).toBe(true);     // below RMS_SILENCE_FLOOR: silence, whatever the ceiling
    expect(gate.shouldGate(RMS_SILENCE_FLOOR * 1.5, 0.0001)).toBe(false);
  });
});
