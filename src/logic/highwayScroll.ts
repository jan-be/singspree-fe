/**
 * The note highway as a band that moves (highwayView.ts, 'scroll' and
 * 'lyrics'): the cursor stands still a quarter of the width in, and the
 * song's notes come in from the right, pass it as they are to be sung and
 * leave on the left. The line-by-line highway (highwayWindow.ts) gives every
 * line the full width and a scale of its own; here a second is as many pixels
 * all song long, and what is on screen is a stretch of time, not a line.
 *
 * This file is what that takes and the line-by-line highway has no use for:
 *
 *   - a part's notes in one list, found by tick (scrollTrack, notesBetween,
 *     nextNote), since no line says any more which notes are on screen;
 *   - how fast the band moves (scrollSpeed);
 *   - which tones it shows (pitchCentre, followCentre). A line had the band's
 *     24 semitones to itself, centred on its own notes. Now the notes of two
 *     or three lines are in sight together, so the band keeps the tones it
 *     shows for as long as everything in sight fits, and glides just far
 *     enough when something would not: most songs hardly move it;
 *   - the words on the notes ('lyrics': noteLabels, labelOffsets).
 */
import { graceIntervals, type TickInterval } from './singerNotes';
import type { LyricElement, LyricNote } from './LyricsParser';
import type { HighwayView } from './highwayView';

/** Where the cursor stands, as a share of the width: what is left of it has been sung. */
export const SCROLL_CURSOR_SHARE = 0.25;
/** The seconds of song across the width. */
export const SCROLL_SECONDS = 5.5;
/**
 * ...on a screen wide enough: a second is never fewer pixels than this, or a
 * phone's notes would be slivers. With the words on the notes a little more,
 * for a word has to fit on its note.
 */
export const SCROLL_MIN_SPEED = 90;
export const LYRICS_MIN_SPEED = 120;
/** How long the band takes for most of the way to other tones (the time constant of its glide). */
export const PITCH_GLIDE_SEC = 0.4;
/** The band looks this far past its right edge for notes to make room for, so it has moved when they come in. */
export const PITCH_LOOKAHEAD_SEC = 1.5;
/** Semitones of room the band keeps above its highest and below its lowest note. */
export const PITCH_ROOM = 2;

/** A part's notes for the moving band (scrollTrack). */
export interface ScrollTrack {
  /** the part's notes, by their start */
  notes: LyricNote[];
  /** ends[i]: the latest end among notes[0..i]. Never falling, so the first note still in sight is a binary search */
  ends: number[];
  /** the word on each note, '' for none (noteLabels) */
  labels: string[];
  /** whether that word goes on in the next label */
  joins: boolean[];
  /** the part's grace window for the whole song, as last asked for (trackGrace) */
  grace?: { ticks: number; intervals: TickInterval[] };
}

/** The lowest and highest tone of some notes. */
export type ToneSpan = [low: number, high: number];

/** The pixels a second of song takes on a band `width` px wide. */
export const scrollSpeed = (width: number, view: HighwayView): number =>
  Math.max(view === 'lyrics' ? LYRICS_MIN_SPEED : SCROLL_MIN_SPEED, width / SCROLL_SECONDS);

const isNote = (el: LyricElement): el is LyricNote => !el.isBreak;
/** A letter of a script with capitals (Latin, Greek, Cyrillic...): those are the ones that split words over notes. */
const cased = (ch: string) => ch.toLowerCase() !== ch.toUpperCase();

/**
 * The words on a line's notes, from its syllables as the chart has them:
 * trimmed, a held note's "~" dropped (a note that only holds the syllable
 * before has no word: its bar says it), and a word split over several notes
 * hyphenated, "beau-" "ti-" "ful", so three notes do not read as three
 * words. A chart marks a word's end with a space, after it or before the
 * next. Only between letters of a script that has capitals: Chinese,
 * Japanese or Korean lyrics have no spaces to go by, and no hyphens either.
 * `join`: the word goes on in the next label.
 */
export function noteLabels(syllables: readonly string[]): { text: string; join: boolean }[] {
  return syllables.map((syllable, i) => {
    const own = syllable.replace(/~/g, '');
    const text = own.trim();
    if (!text) return { text: '', join: false };
    let join = false;
    if (!/\s$/.test(own) && cased(text.charAt(text.length - 1))) {
      for (let k = i + 1; k < syllables.length; k++) {
        const next = syllables[k].replace(/~/g, '');
        if (!next.trim()) {
          if (/\s/.test(next)) break; // held, and the word ends with it ("~ ")
          continue;
        }
        join = !/^\s/.test(next) && cased(next.trim().charAt(0));
        break;
      }
    }
    return { text: join ? `${text}-` : text, join };
  });
}

const tracks = new WeakMap<object, ScrollTrack>();

/** A part's notes as the moving band wants them, made once per chart (`lyricLines` as LyricsParser gives them). */
export function scrollTrack(lyricLines: readonly (readonly LyricElement[])[]): ScrollTrack {
  let track = tracks.get(lyricLines);
  if (!track) {
    const rows: { el: LyricNote; text: string; join: boolean }[] = [];
    for (const line of lyricLines) {
      const notes = line.filter(isNote);
      const labels = noteLabels(notes.map(el => el.syllable));
      notes.forEach((el, i) => rows.push({ el, ...labels[i] }));
    }
    rows.sort((a, b) => a.el.start - b.el.start); // (charts are in order; one that is not still gets found)
    let latest = -Infinity;
    track = {
      notes: rows.map(r => r.el),
      ends: rows.map(r => (latest = Math.max(latest, r.el.start + r.el.length))),
      labels: rows.map(r => r.text),
      joins: rows.map(r => r.join),
    };
    tracks.set(lyricLines, track);
  }
  return track;
}

/** The first index of `values` (never falling) with a value above `x` (or `orEqual`: at or above it); its length for none. */
function firstAbove(values: readonly number[], x: number, orEqual = false): number {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] > x || (orEqual && values[mid] === x)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * The track's notes that are sounding between the ticks `from` and `to`, as
 * [first, end) of its lists: those that end after `from` and start before `to`.
 */
export function notesBetween(track: ScrollTrack, from: number, to: number): [first: number, end: number] {
  const first = firstAbove(track.ends, from);
  let end = first;
  while (end < track.notes.length && track.notes[end].start < to) end++;
  return [first, end];
}

/** The index of the first note that starts at `tick` or later (the track's length for none). */
export function nextNote(track: ScrollTrack, tick: number): number {
  let lo = 0, hi = track.notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track.notes[mid].start >= tick) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** The lowest and highest tone among notes [first, end) of the track, widening `span` if one is given; null for no notes. */
export function toneSpan(track: ScrollTrack, first: number, end: number, span: ToneSpan | null = null): ToneSpan | null {
  let out = span;
  for (let i = first; i < end; i++) {
    const tone = track.notes[i].tone;
    if (!out) out = [tone, tone];
    else {
      if (tone < out[0]) out[0] = tone;
      if (tone > out[1]) out[1] = tone;
    }
  }
  return out;
}

/**
 * The tone the band should be centred on, `half` semitones showing either
 * side of it. `centre`: where it is now (null: nowhere yet). `wide`: the
 * tones of everything in sight and about to be; `near`: of the notes around
 * the cursor. `above` / `below`: the room to keep past the highest and lowest.
 *
 * It stays where it is while everything in sight fits, and otherwise goes
 * the shortest way to where it does. Where the notes in sight span more than
 * the band has, the ones at the cursor win: those are being sung. A band
 * that is nowhere yet starts with its notes in the middle.
 */
export function pitchCentre(centre: number | null, wide: ToneSpan | null, near: ToneSpan | null, { half, above = PITCH_ROOM, below = PITCH_ROOM }: { half: number; above?: number; below?: number }): number | null {
  const fit = (span: ToneSpan | null): ToneSpan | null => {
    if (!span) return null;
    const lowest = span[1] + above - half, highest = span[0] - below + half; // the centres that show all of it
    return lowest <= highest ? [lowest, highest] : null;
  };
  const range = fit(wide) ?? fit(near);
  if (!range) {
    const span = near ?? wide;
    return span ? (span[0] + span[1] + above - below) / 2 : centre; // too much for the band, or nothing at all
  }
  if (centre === null) return (range[0] + range[1]) / 2;
  return Math.max(range[0], Math.min(range[1], centre));
}

/** Where the band's centre is, and the moment of the song it was there (followCentre). */
export interface PitchFollow {
  centre: number;
  sec: number;
}

/**
 * The band's centre at `sec` of the song on its way to `target`: it glides
 * there (PITCH_GLIDE_SEC), by the song's own time, so a paused song holds it
 * still; after a jump in the song (a seek, a new song's start) it is there at once.
 */
export function followCentre(prev: PitchFollow | null, target: number, sec: number): PitchFollow {
  if (!prev) return { centre: target, sec };
  const dt = sec - prev.sec;
  if (dt < 0 || dt > 1.5) return { centre: target, sec };
  const centre = prev.centre + (target - prev.centre) * (1 - Math.exp(-dt / PITCH_GLIDE_SEC));
  return { centre: Math.abs(target - centre) < 0.02 ? target : centre, sec }; // (arrives: the band's still picture is kept between frames)
}

/**
 * The part's grace window over the whole song (singerNotes.ts: where a sung
 * pitch is shown, within `graceTicks` of its notes), kept on the track; a
 * frame takes its stretch of it (intervalsBetween).
 */
export function trackGrace(track: ScrollTrack, graceTicks: number): TickInterval[] {
  if (track.grace?.ticks !== graceTicks) track.grace = { ticks: graceTicks, intervals: graceIntervals(track.notes, graceTicks) };
  return track.grace.intervals;
}

/** Of sorted, merged intervals, the ones that reach into [from, to]. */
export function intervalsBetween(intervals: readonly TickInterval[], from: number, to: number): TickInterval[] {
  let lo = 0, hi = intervals.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (intervals[mid][1] >= from) hi = mid;
    else lo = mid + 1;
  }
  let end = lo;
  while (end < intervals.length && intervals[end][0] <= to) end++;
  return intervals.slice(lo, end);
}

/**
 * How far each label is moved from its note's start, in pixels (to the left
 * below zero), so that no word runs into the next: `widthOf(label)` pixels
 * wide each, `word` px between two words, `join` px after a hyphen, a tick
 * `pxPerTick` wide.
 *
 * Where the words have room, every one starts with its note. Where they are
 * sung faster than they can be written, the run is set word after word around
 * its notes: its first words a little early, its last a little late, the
 * least they can all be off together (the least sum of squares: isotonic
 * regression by pooling adjacent violators). Pushing each word right of the
 * one before would leave a fast line's last words a second and more behind
 * their notes.
 */
export function labelOffsets(track: ScrollTrack, widthOf: (label: string) => number, pxPerTick: number, { word = 6, join = 1 }: { word?: number; join?: number } = {}): Float32Array {
  const offsets = new Float32Array(track.notes.length);
  // A label at `at` px after the labels before it took `taken` px: at - taken may never fall.
  // Blocks of labels that had to be pooled share one value, their mean.
  const index: number[] = [], wanted: number[] = [], takenBefore: number[] = [];
  let taken = 0;
  for (let i = 0; i < track.notes.length; i++) {
    const label = track.labels[i];
    if (!label) continue;
    index.push(i);
    wanted.push(track.notes[i].start * pxPerTick - taken);
    takenBefore.push(taken);
    taken += widthOf(label) + (track.joins[i] ? join : word);
  }
  const sum: number[] = [], count: number[] = [];
  for (const w of wanted) {
    sum.push(w);
    count.push(1);
    while (sum.length > 1 && sum[sum.length - 2] / count[count.length - 2] > sum[sum.length - 1] / count[count.length - 1]) {
      const s = sum.pop()!, c = count.pop()!;
      sum[sum.length - 1] += s;
      count[count.length - 1] += c;
    }
  }
  let k = 0;
  for (let b = 0; b < sum.length; b++) {
    const mean = sum[b] / count[b];
    for (let n = 0; n < count[b]; n++, k++) {
      const i = index[k];
      offsets[i] = mean + takenBefore[k] - track.notes[i].start * pxPerTick;
    }
  }
  return offsets;
}
