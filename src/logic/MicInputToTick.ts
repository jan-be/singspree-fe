/**
 * Frequency-based note storage and scoring.
 *
 * Notes are stored as raw Hz frequencies with videoTime (seconds).
 * Conversion to UltraStar semitone space happens only when needed:
 *   - Scoring: Hz → semitone for comparison against expected tone
 *   - Display: Hz → continuous semitone for Y-positioning in MusicBars
 *
 * Data structure per player (PlayerNotes):
 *   { notes: [{ videoTime, freq }], score: number }
 *
 * Scoring is time-proportional: each note sample has an implicit
 * duration (until the next sample). Score accumulates as
 *   dt * (bpm/60) * multiplier
 * when the note matches the expected tone within the singer's level's
 * tolerance (difficulty.ts).
 */

import { DEFAULT_DIFFICULTY, TOLERANCE } from './difficulty';
import { hzToSemitone } from './MicSharedFuns';
import { addProvisional, confirmProvisional } from './provisionalPitch';
import type { LyricLine, LyricRef } from './LyricsParser';
import type { ProvisionalNote } from './provisionalPitch';

/** One sung pitch of a player: raw Hz (0 = silence) at a video time (s) */
export interface HitNote {
  videoTime: number;
  freq: number;
  /** when the short way brought it (noteLink.ts), to tell by how much it beat the socket */
  at?: number;
}

/** The chart timing a player's notes are scored against (scoreNotes reads these four) */
export interface ScoringChart {
  bpm: number;
  gap: number;
  lyricRefs: readonly LyricRef[];
  lyricLines: readonly LyricLine[];
}

/** Every singer's notes by username, in a map without a prototype (a name can be "constructor": liveStore.ts) */
export type HitNotesByPlayer = Record<string, PlayerNotes>;

/** A batch entry of others' notes from the server */
export interface RemoteNote extends HitNote {
  username: string;
}

/**
 * One singer's notes of the last 30 s, which MusicBars draws, and for the
 * local singer this browser's own score over them.
 *
 * The score is only read when a recording is uploaded, so it is worked out
 * when read, from the notes and the chart timing the newest local note was
 * judged against. Re-scoring the whole window on every note was ~1,000 notes
 * ~33 times a second. Same notes, same chart, same sum in the same order: the
 * number is the one scoring every note gave.
 */
class PlayerNotes {
  notes: HitNote[] = [];
  // What the newest local note was judged against (gap is copied, the host's
  // timing fix moves it in place), and whether the score over the notes as
  // they are now is still to be worked out (nothing is scored before the first
  // judge(), which sets them all)
  judgedBy: ScoringChart = { bpm: 0, gap: 0, lyricRefs: [], lyricLines: [] };
  tolerance = DEFAULT_TOLERANCE;
  unscored = false;
  scored = 0;
  /** a link brings this singer's notes too (noteLink.ts), so they can come twice and out of order */
  direct = false;
  /** pitches still waiting for their note, oldest first: drawn, never scored (provisionalPitch.ts) */
  early: ProvisionalNote[] = [];

  /** The notes now are the ones the newest local note was judged with. */
  judge({ bpm, gap, lyricRefs, lyricLines }: ScoringChart, tolerance: number) {
    const j = this.judgedBy;
    j.bpm = bpm; j.gap = gap; j.lyricRefs = lyricRefs; j.lyricLines = lyricLines;
    this.tolerance = tolerance;
    this.unscored = true;
  }

  get score(): number {
    if (this.unscored) {
      this.scored = scoreNotes(this.judgedBy, this.notes, this.tolerance);
      this.unscored = false;
    }
    return this.scored;
  }

  /** Before a note at `videoTime` goes in: keep ~30 s, MusicBars walks every stored note per frame */
  prune(videoTime: number) {
    while (this.notes.length > 0 && this.notes[0].videoTime < videoTime - 30) this.notes.shift();
  }

  /** The same for a note that is not judged here: a local score not worked out yet is over the notes as they are, so it is settled first */
  pruneForRemote(videoTime: number) {
    void this.score;
    this.prune(videoTime);
  }
}

export type { PlayerNotes };

const DEFAULT_TOLERANCE = TOLERANCE[DEFAULT_DIFFICULTY];

/**
 * Process a local mic note and update the player's note history + score.
 * Called from PartyPage's processing callback on each pitch detection result.
 *
 * @param tickData - Current tick state (from getTickData)
 * @param hitNotesByPlayer - Map of username → PlayerNotes { notes, score }
 * @param freq - Raw detected frequency in Hz (0 = silence)
 * @param player - Username
 * @param videoTime - Current video time in seconds
 * @param tolerance - How far off a note the player's level allows, in semitones
 * @returns Updated hitNotesByPlayer (same reference, mutated)
 */
export const getAndSetHitNotesByPlayer = (tickData: { lyricData: ScoringChart },hitNotesByPlayer: HitNotesByPlayer, freq: number, player: string, videoTime: number, tolerance = DEFAULT_TOLERANCE): HitNotesByPlayer => {
  const pData = hitNotesByPlayer[player] ??= new PlayerNotes();
  pData.prune(videoTime);

  // Store raw frequency — no conversion or octave adjustment.
  // MusicBars and scoreNotes do Hz → semitone conversion when needed.
  pData.notes.push({ videoTime, freq });
  if (freq > 0) confirmProvisional(pData.early, videoTime);

  // Time-proportional score over these notes, worked out when read
  pData.judge(tickData.lyricData, tolerance);

  return hitNotesByPlayer;
};

/**
 * Time-proportional scoring: the score of `notes` against `lyricData`.
 * Each consecutive pair of notes defines a duration. If the note matches
 * the expected tone (within `tolerance` after octave adjustment), score is
 * accumulated proportional to the time held: dt * (bpm/60) * multiplier.
 */
export const scoreNotes = (lyricData: ScoringChart, notes: readonly HitNote[], tolerance = DEFAULT_TOLERANCE): number => {
  if (notes.length < 2) return 0;

  const { bpm, gap, lyricRefs, lyricLines } = lyricData;
  const tickRate = bpm / 60; // ticks per second

  let score = 0;

  for (let i = 0; i < notes.length - 1; i++) {
    const { videoTime, freq } = notes[i];
    if (freq <= 0) continue;

    // Duration this note was held (until next sample), cap at 200ms
    const dt = Math.min(notes[i + 1].videoTime - videoTime, 0.2);
    if (dt <= 0) continue;

    // Convert to tick for ground-truth lookup. Deliberately not clamped to
    // 0 the way the display path is: before the gap there is no note to
    // sing, and nearly every chart starts its first note on tick 0, so
    // clamping scored the whole intro as that note. A negative tick finds
    // nothing in lyricRefs, which is what we want.
    const tickFloat = tickRate * (videoTime - gap / 1000);
    const tick = Math.floor(tickFloat);
    const ref = lyricRefs?.[tick];
    if (!ref || ref.isSilent) continue;

    const syllable = lyricLines[ref.lineIndex]?.[ref.syllableIndex];
    // a freestyle note is not scored (singspree-be scoring.ts)
    if (!syllable || syllable.isBreak || syllable.isFreestyle) continue;

    const expected = syllable.tone;
    // Hz → continuous semitone, then octave-adjust to nearest octave of expected.
    // A rap note is spoken: any voiced sample (freq > 0, above) hits it.
    const semitone = hzToSemitone(freq);
    const octaveAdj = Math.round((expected - semitone) / 12) * 12;
    if (syllable.isRap || Math.abs(semitone + octaveAdj - expected) <= tolerance) {
      // dt * tickRate = "ticks worth of time" — score parity with old system
      score += dt * tickRate * (syllable.isSpecial ? 2 : 1);
    }
  }

  return Math.round(score);
};

/** How far back placeNote looks: about 2 s of a singer's notes. A rewind's notes are further off and go on the end as ever */
const PLACE_BACK = 64;

/**
 * A note of a singer who has two ways here (noteLink.ts): in its place by time,
 * since the highway reads the notes newest first and stops at the first one
 * before the line, and the socket's copy of a note the link lost comes after
 * newer ones. The same float travels both ways, so a note seen before is exactly
 * equal. Returns that earlier note, or null when this one is new.
 */
export const placeNote = (pData: PlayerNotes, note: HitNote): HitNote | null => {
  const { notes } = pData;
  const stop = Math.max(0, notes.length - PLACE_BACK);
  let i = notes.length;
  while (i > stop && notes[i - 1].videoTime > note.videoTime) i--;
  if (i > 0 && notes[i - 1].videoTime === note.videoTime) return notes[i - 1];
  if (i === notes.length || (i === stop && stop > 0)) notes.push(note);
  else notes.splice(i, 0, note);
  return null;
};

/**
 * A note the short way brought (noteLink.ts): for the drawing only, the server
 * scores the socket's copy. Returns whether the socket was first.
 */
export const applyDirectNote = (hitNotesByPlayer: HitNotesByPlayer, username: string, freq: number, videoTime: number, at: number): boolean => {
  const pData = hitNotesByPlayer[username] ??= new PlayerNotes();
  pData.direct = true;
  pData.pruneForRemote(videoTime);
  if (freq > 0) confirmProvisional(pData.early, videoTime);
  return placeNote(pData, { videoTime, freq, at }) !== null;
};

/** A singer's pitch ahead of its note, from this page's microphone or down the short way: drawn until the note is here. */
export const applyEarlyPitch = (hitNotesByPlayer: HitNotesByPlayer, username: string, freq: number, videoTime: number, at: number): void => {
  const pData = hitNotesByPlayer[username] ??= new PlayerNotes();
  const { notes } = pData;
  const last = notes.length ? notes[notes.length - 1].videoTime : -Infinity;
  if (freq > 0 && !(videoTime <= last && last - videoTime < 1)) addProvisional(pData.early, { videoTime, freq, at });
};

/**
 * Apply a batch of remote notes received from the server.
 * Notes arrive as { username, freq, videoTime } — store directly.
 * MusicBars converts Hz → continuous semitone at render time.
 * `seen`: told of each note, with the same note if the short way brought it first (noteLink.ts).
 */
export const applyRemoteNotes = (hitNotesByPlayer: HitNotesByPlayer, notes: Iterable<RemoteNote>, seen?: (username: string, there: HitNote | null) => void): HitNotesByPlayer => {
  for (const { username, freq, videoTime } of notes) {
    const pData = hitNotesByPlayer[username] ??= new PlayerNotes();
    pData.pruneForRemote(videoTime);
    if (freq > 0) confirmProvisional(pData.early, videoTime);
    let there: HitNote | null = null;
    if (pData.direct) there = placeNote(pData, { videoTime, freq });
    else pData.notes.push({ videoTime, freq });
    seen?.(username, there);
  }
  return hitNotesByPlayer;
};
