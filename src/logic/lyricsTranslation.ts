/**
 * The lyrics in another language, a smaller line under each line of the band
 * (Lyrics.tsx), so whoever does not speak the song's can follow. Off until a
 * language is picked in the player's controls (StageControls), any of the
 * site's, whatever the page is in: the people in front of a screen need not
 * read what its owner does. Kept by this browser, so each screen has its own.
 *
 * The translation is made on our server when someone first asks for it, a line
 * or so a second beginning at the line the song is at, and kept there for the
 * next time (backend lyricsTranslations.ts). So the page asks again while the
 * answer says there is more to come. It comes by the lines' words, not their
 * places in the chart: the duet's lines and the song in its own script find
 * theirs in the same answer.
 *
 * The song's chart says whether there is something to translate from
 * (`lyricsLanguage`, only there where a translator is).
 */
import i18n from 'i18next';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LyricLine } from './LyricsParser';
import { settingChanged } from './settingsUse';
import { translationUrl } from './sites';

const KEY = 'singspree_lyrics_translation';

// Read once, then kept here (as the notes' names, noteNames.ts)
let chosen: string | null | undefined;
const listeners = new Set<() => void>();

/** The language this browser wants the lyrics translated to; null: none, it is off */
export const loadTranslationLang = (): string | null => {
  if (chosen === undefined) {
    try { chosen = localStorage.getItem(KEY); } catch { chosen = null; }
    // (it was a switch for its first hours, in the page's language)
    if (chosen === '1') chosen = i18n.resolvedLanguage ?? 'en';
  }
  return chosen;
};

/** Pick the language, or none: the lyrics on this page follow at once. */
export const storeTranslationLang = (lang: string | null) => {
  const from = loadTranslationLang();
  if (lang === from) return;
  if (!lang !== !from) settingChanged('translation', !!lang, !!from);
  chosen = lang;
  try {
    if (lang) localStorage.setItem(KEY, lang);
    else localStorage.removeItem(KEY);
  } catch { /* the choice still holds for this page */ }
  for (const heard of [...listeners]) heard();
};

const subscribe = (heard: () => void) => {
  listeners.add(heard);
  return () => { listeners.delete(heard); };
};

export const useTranslationLang = (): string | null => useSyncExternalStore(subscribe, loadTranslationLang, () => null);

/** Whether a song sung in `from` (its lyricsLanguage) can be read in `to`: not in the one it is sung in */
export const translatable = (from: string | null | undefined, to: string | null | undefined): boolean =>
  !!from && !!to && from.split('-')[0] !== to.split('-')[0];

/**
 * What a line's translation is found by: its words, whatever their capitals
 * and punctuation (backend lyricsTranslations.ts wordsKey: keep the two in step).
 */
export const wordsKey = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

const keyOf = (line: LyricLine) => wordsKey(line.map(el => (el.isBreak ? '' : el.syllable)).join('').replace(/~/g, ''));

/** A song's translation as far as it has come */
export interface LyricsTranslation {
  /** for lang="" */
  lang: string;
  /** by wordsKey; '' for a line that needs none ("oh oh oh") */
  lines: ReadonlyMap<string, string>;
}

/** What stands under a line: '' while it has not come, and for a line that needs none */
export const translationOf = (translation: LyricsTranslation, line: LyricLine): string => translation.lines.get(keyOf(line)) ?? '';

/** Asked again this soon while more is to come (ms) */
export const AGAIN_MS = 1200;
/** After a failure, a little later each time: the translator may be starting, or have too much to do (ms) */
export const RETRY_MS = [5_000, 15_000, 30_000, 60_000];

interface Answer { success?: boolean; done?: boolean; lines?: Record<string, unknown> }

export interface FollowOptions {
  /** the line of the chart the song is at */
  line: () => number;
  /** what there is by now, each time there is more */
  onLines: (lines: Map<string, string>, done: boolean) => void;
  /** it cannot be had (`true`: and will not be) */
  onAway: (forGood: boolean) => void;
  fetcher?: typeof fetch;
}

/** Asks for a song's translation until all of it is there; returns what ends that. */
export function followTranslation(songId: string, lang: string, { line, onLines, onAway, fetcher = fetch }: FollowOptions): () => void {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0, had = -1;
  const failed = () => {
    if (failures >= RETRY_MS.length) { onAway(true); return; }
    onAway(false);
    timer = setTimeout(ask, RETRY_MS[failures++]);
  };
  const ask = async () => {
    try {
      const res = await fetcher(translationUrl(songId, lang, line()), { signal: abort.signal });
      if (abort.signal.aborted) return;
      // (no such song or language, or not this browser's to load: asking again changes nothing)
      if (res.status === 403 || res.status === 404) { onAway(true); return; }
      const answer = res.ok ? await res.json() as Answer : null;
      if (abort.signal.aborted) return;
      if (!answer?.success || !answer.lines) { failed(); return; }
      failures = 0;
      const lines = new Map(Object.entries(answer.lines).filter((e): e is [string, string] => typeof e[1] === 'string'));
      const done = answer.done === true;
      if (lines.size !== had || done) { had = lines.size; onLines(lines, done); }
      if (!done) timer = setTimeout(ask, AGAIN_MS);
    } catch {
      if (!abort.signal.aborted) failed();
    }
  };
  void ask();
  return () => { abort.abort(); clearTimeout(timer); };
}

// Finished ones, for the switch flicked off and on and the song sung again
const kept = new Map<string, LyricsTranslation>();
const KEPT = 20;
const keep = (key: string, translation: LyricsTranslation) => {
  kept.delete(key);
  kept.set(key, translation);
  const oldest = kept.keys().next();
  if (kept.size > KEPT && !oldest.done) kept.delete(oldest.value);
};

export interface LyricsTranslationState {
  /** null: nothing to show, and no room for it in the band */
  translation: LyricsTranslation | null;
  /** asked for, and no line there yet */
  waiting: boolean;
  /** asked for, and not to be had now */
  away: boolean;
}

interface Followed extends LyricsTranslationState { key: string | null }
const NONE: Followed = { key: null, translation: null, waiting: false, away: false };

/**
 * The translation of the song on stage. `songId` null: none is wanted (it
 * is off, or the song is in that language already).
 */
export function useLyricsTranslation(songId: string | null, lang: string, line: () => number): LyricsTranslationState {
  const [state, setState] = useState<Followed>(NONE);
  const lineRef = useRef(line);
  lineRef.current = line;
  const key = songId ? `${songId}/${lang}` : null;

  useEffect(() => {
    if (!songId || !key) { setState(NONE); return undefined; }
    const done = kept.get(key);
    if (done) { setState({ key, translation: done, waiting: false, away: false }); return undefined; }
    // (the room for it is there from the start: the band does not grow when the first line comes)
    setState({ key, translation: { lang, lines: new Map() }, waiting: true, away: false });
    return followTranslation(songId, lang, {
      line: () => lineRef.current(),
      onLines: (lines, all) => {
        const translation = { lang, lines };
        if (all) keep(key, translation);
        setState({ key, translation, waiting: lines.size === 0, away: false });
      },
      // (what has come of it stays)
      onAway: () => setState(was => ({ key, translation: was.translation?.lines.size ? was.translation : null, waiting: false, away: true })),
    });
  }, [songId, lang, key]);

  // Another song's, until the effect has run
  return state.key === key ? state : NONE;
}
