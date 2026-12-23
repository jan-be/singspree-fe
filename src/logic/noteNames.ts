/**
 * The names of the notes on the highway ("A3"), for singers who think in
 * notes. Off until switched on in the settings menu, under the highway's
 * views (HighwayViewPicker), and kept by this browser: like the view a choice
 * for the screen, not the party.
 *
 * An UltraStar chart counts semitones from C4, but only half of them mean it:
 * singing is judged octave-blind, so nobody ever minded that a chart was
 * written an octave or two off (of the human charts measured in December 2026,
 * 48 %). Where the backend knows how far off (TimedLyrics.octaves, from the
 * singer's voice itself) the name says the octave that is really sung;
 * where it does not, there is only the note, "A", rather than an octave that
 * is wrong every other time.
 */
import { useSyncExternalStore } from 'react';
import type { LyricNote } from './LyricsParser';
import { settingChanged } from './settingsUse';
import { noteName } from './voiceWindow';

const KEY = 'singspree_note_names';

// Read once, then kept here (as the highway's view, highwayView.ts)
let shown: boolean | null = null;
const listeners = new Set<() => void>();

/** Whether this browser wants the names */
export const loadNoteNames = (): boolean => {
  if (shown === null) {
    try { shown = localStorage.getItem(KEY) === '1'; } catch { shown = false; }
  }
  return shown;
};

/** Switch them: the highway on this page follows at once. */
export const storeNoteNames = (on: boolean) => {
  const from = loadNoteNames();
  if (on === from) return;
  settingChanged('noteNames', on, from);
  shown = on;
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch { /* the choice still holds for this page */ }
  for (const heard of [...listeners]) heard();
};

const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => { listeners.delete(heard); };
};

export const useNoteNames = (): boolean => useSyncExternalStore(subscribe, loadNoteNames, () => false);

/** What a tone is called depends on */
export interface NoteNaming {
  /** octaves between the chart and what is sung; undefined: not known, so no octave is named */
  octaves?: number;
  /** semitones the song plays away from its recording's key */
  songKey: number;
  lang: string;
}

/** A chart's tone (0 = C4) by its name: "A3", or "A" where the octave is not known */
export function toneName(tone: number, { octaves, songKey, lang }: NoteNaming): string {
  const name = noteName(60 + tone + 12 * (octaves ?? 0) + songKey, lang);
  return octaves === undefined ? name.replace(/-?\d+$/, '') : name;
}

export interface NameRoom {
  widthOf: (name: string) => number;
  pxPerTick: number;
  /** px a semitone is high */
  pxPerTone: number;
  /** px a name is high */
  height: number;
  /** px between two names side by side */
  gap?: number;
}

/**
 * The name of each note, '' where it gets none: each stands centred under its
 * note, and one that would run into a name before it is left out (fast notes
 * on a narrow screen; mostly the same note again). Rap and freestyle have no
 * pitch to name.
 */
export function placeNames(notes: readonly LyricNote[], naming: NoteNaming, { widthOf, pxPerTick, pxPerTone, height, gap = 3 }: NameRoom): string[] {
  let kept: { right: number; tone: number }[] = [];
  return notes.map(note => {
    if (note.isRap || note.isFreestyle) return '';
    const name = toneName(note.tone, naming);
    const middle = (note.start + note.length / 2) * pxPerTick;
    const half = widthOf(name) / 2;
    // (the notes come in order, so a name the last ones have passed is never in the way again)
    kept = kept.filter(k => k.right + gap > note.start * pxPerTick - half);
    if (kept.some(k => k.right + gap > middle - half && Math.abs(k.tone - note.tone) * pxPerTone < height)) return '';
    kept.push({ right: middle + half, tone: note.tone });
    return name;
  });
}
