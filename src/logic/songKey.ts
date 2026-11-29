// songKey.ts — the song's key (the Key slider in the party's settings menu):
// how many semitones above or below its recording a song plays, so that it
// fits the voice of whoever sings it, as on a karaoke machine.
//
// Only the stems can be moved (keyShift.ts); YouTube's own sound cannot. The
// chart stays as it is: whoever sings along to a song played two semitones up
// sings two semitones up, so every sung pitch is taken back by the key before
// anything judges, draws or sends it (toChartKey). The score, the highway, the
// rule that tells the speakers from a singer and the samples the server keeps
// all see the song in the key of its chart.

/** Half an octave each way: further off, a recording stops sounding like itself */
export const KEY_MIN = -6;
export const KEY_MAX = 6;

/** A key the slider can stand at: whole semitones between KEY_MIN and KEY_MAX (anything else: 0, the recording's own) */
export function clampKey(x: unknown): number {
  if (typeof x !== 'number' || !Number.isFinite(x)) return 0;
  return Math.min(KEY_MAX, Math.max(KEY_MIN, Math.round(x))) || 0; // (|| 0: never -0)
}

/**
 * The key a message names (the host's video:time): whole semitones within an
 * octave, as the server lets through; anything else, or none, is the
 * recording's own. (Not held to the slider's range: a host page with a wider
 * one is followed all the same.)
 */
export function readKey(x: unknown): number {
  return typeof x === 'number' && Number.isInteger(x) && Math.abs(x) <= 12 ? x || 0 : 0;
}

/** "+2", "−3", "0" (a real minus sign, as wide as the plus) */
export const keyLabel = (key: number) => (key > 0 ? `+${key}` : key < 0 ? `−${-key}` : '0');

/** What a pitch is multiplied by to move it `key` semitones */
export const keyRatio = (key: number) => 2 ** (key / 12);

/**
 * A sung pitch (Hz; 0 or less: none) as the chart has it, from a singer who
 * sings along to the song played `key` semitones away from its recording.
 */
export const toChartKey = (freq: number, key: number) => (key === 0 || !(freq > 0) ? freq : freq / keyRatio(key));

/**
 * The key this device's microphone hears the song in. In a room that is the
 * party's (the host's speakers play it, `partyKey`). A device that plays the
 * song itself hears its own sound: the party's key where its stems are moved
 * (`ownKey`), the recording's where they are not (YouTube's sound, or no way
 * of moving them here).
 */
export const heardKey = ({ partyKey, ownSound, ownKey }: { partyKey: number; ownSound: boolean; ownKey: number }) => (ownSound ? ownKey : partyKey);
