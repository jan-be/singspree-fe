import React, { useRef, useState, useEffect, useLayoutEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { playerHue } from "../logic/playerColor";
import { getAvatarSprite, onAvatarReady } from "../logic/avatarSprite";
import { avatarSrc, tieLetters } from "../logic/avatar";
import { foldNotes } from "../logic/octaveFold";
import { buildSegments } from "../logic/noteSegments";
import { graceIntervals, singerNotesOnLine } from "../logic/singerNotes";
import { expireProvisional } from "../logic/provisionalPitch";
import { highwayWindow, previousLineEnd, shownLineIndex, cursorAlpha, countdown, LEAD_IN_SHARE, LATE_NOTE_SEC } from "../logic/highwayWindow";
import { useHighwayView, type HighwayView } from "../logic/highwayView";
import { placeNames, useNoteNames, type NoteNaming } from "../logic/noteNames";
import { SCROLL_CURSOR_SHARE, PITCH_LOOKAHEAD_SEC, PITCH_ROOM, scrollSpeed, scrollTrack, notesBetween, nextNote, toneSpan, pitchCentre, followCentre, trackGrace, intervalsBetween, labelLayout, type LabelLayout, type PitchFollow, type ScrollTrack, type ToneSpan } from "../logic/highwayScroll";
import { createFrameGovernor } from "../logic/frameGovernor";
import { createFramePacer, type FramePacer } from "../logic/framePacer";
import { headMode, headStrength } from "../logic/headMarker";
import { HEIGHT } from "../logic/highwayPaint";
import { Canvas2DPainter } from "../logic/highwayPainters";
import { offThreadPainting, createOffThreadPainter, highwayStats } from "../logic/highwayRenderer";
import { layerScale, maxLayerSize, screenRatio } from "../logic/canvasScale";
import useMeasure from "react-use-measure";
import type { LiveStore } from "../logic/liveStore";
import type { LyricElement, LyricLine, LyricNote, TimedLyrics } from "../logic/LyricsParser";
import type { FrameGovernor } from "../logic/frameGovernor";
import type { HighwayPainter, PainterCaches } from "../logic/highwayPainters";
import { DEFAULT_DIFFICULTY, TOLERANCE, type Difficulty } from "../logic/difficulty";
import { clampGap } from "../logic/gapFrame";
import type { OffThreadPainter } from "../logic/highwayRenderer";
import type { PlayerColors } from "../logic/playerColor";

export interface MusicBarsProps {
  store: LiveStore;
  isHost: boolean;
  playerColors?: PlayerColors;
  /** username -> 1 | 2: a duet's second-part singers are judged against its notes */
  playerParts?: Record<string, number>;
  /** username -> their level: each singer's notes are judged by their own */
  playerDifficulties?: Record<string, Difficulty>;
  /** the host drags the cursor to shift the gap (live preview through setGap) */
  gapDragEnabled?: boolean;
  setGap?: (gap: number) => void;
  /** semitones the song plays away from its own key: the notes' names go along (noteNames.ts) */
  songKey?: number;
  onClick?: () => void;
}

/** What buildLineGeometry builds a line's geometry from: each part's line while it is sung (null when not) */
interface LineGeometryInput {
  p1Line: LyricLine | null;
  p2Line: LyricLine | null;
  p1PrevEnd: number;
  p2PrevEnd: number;
  minTickLength: number | null;
  width: number;
  bpm: number;
}

/** A sparkle near the cursor on a golden note */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  decay: number;
  hue: number;
}

/** A gap drag under way: where it started, the gap then, how far it went, and the bar's width */
interface GapDrag {
  startX: number;
  startGap: number;
  currentDx: number;
  rectWidth: number;
}

// The frame governor's levels while a worker paints (frameGovernor.ts): that
// canvas is a layer of its own, which the compositor scales, so a device that
// cannot keep up first gets fewer pixels (2, then 1.5 per CSS pixel) and only
// then fewer frames. On the main thread fewer pixels would not help: its
// canvas is scaled into the page's tiles there, which costs more, not less.
const WORKER_LEVELS = [{ divisor: 1 }, { divisor: 1, scale: 2 }, { divisor: 1, scale: 1.5 }, { divisor: 2, scale: 1.5 }, { divisor: 3, scale: 1.5 }];
// With WebGL in the worker, fewer pixels but never fewer frames: a frame
// costs the main thread only its scene, so skipping frames bought the page
// next to nothing and made the highway judder (a Moto Z, whose page runs at
// ~32 frames a second for reasons of its own, fell to every 3rd: 11-17 a
// second). A frame the worker has not finished is still skipped.
const GL_LEVELS = WORKER_LEVELS.filter((l) => l.divisor === 1);

/**
 * The pitch "note highway": expected notes of the current lyric line, the
 * playback cursor and every player's sung pitch as glowing lines.
 *
 * Drawn on a <canvas>, driven straight from the live store (see liveStore.ts):
 * a frame is one imperative paint of a few hundred primitives and touches no
 * DOM, which is what keeps it cheap on old phones. React only renders the
 * container, the drag overlays and the show/hide state. The frame goes through
 * a painter (highwayPainters.ts): where the browser can, it is built here as a
 * WebGL scene or a recording of 2D calls and painted in a worker
 * (highwayRenderer.ts), else drawn on the canvas right here.
 */

// Fixed vertical range in semitones. Every line uses the same span so that
// being off by N semitones always looks the same visually, regardless of how
// narrow/wide the expected notes in the current line are.
const VISIBLE_SEMITONES = 24;
const NOTE_HEIGHT = HEIGHT / VISIBLE_SEMITONES; // px per semitone

// Feedback thresholds (consecutive hit ticks on the correct note)
const GREAT_THRESHOLD = 8;
const AWESOME_THRESHOLD = 16;

const COLOR_P1 = "#b44aff";
const COLOR_P1_CURRENT = "#39ff14";
const COLOR_SPECIAL = "#b8860b";
const COLOR_SPECIAL_CURRENT = "#FFD700";
const COLOR_P2 = "#ff8c42";
const COLOR_P2_CURRENT = "#ffaa00";
const GOLD_LINE = ["rgba(255,215,0,0.4)", "#FFD700", "#FFFACD"]; // a sung golden note: halo, line, core
const TAG_FONT = "bold 12px sans-serif";
// The countdown after a long break (highwayWindow.ts): a ring in the sign's
// pink that empties clockwise over the last 3 s, on a dark disc with the
// seconds, just left of the first note, so the cursor comes out of it onto the
// note as it empties. As big as the room left of the note allows (a phone's
// is ~45 px), at most 21 px
const ringRadius = (width: number) => Math.max(14, Math.min(21, (width * LEAD_IN_SHARE) / 2 - 4));
const RING_TRACK = [2.5]; // the full ring, dim, behind
const RING_WIDTHS = [8, 3.5, 1.2]; // halo, line, core (the widest first: the WebGL path pads by it)
// The voice at the cursor (headMarker.ts): how far behind the cursor a singer's notes may land and still be live
const HEAD_LAG_SEC = 0.8;
// The words on the notes ('lyrics', highwayView.ts): each syllable stands on
// its note's bar, light until its note is sung, then the cyan of the sung
// lyrics, dimmer once the note is over. A dark edge keeps it readable over
// the footage and over a neighbour's bar. Bigger on a wide screen, which is
// read from further away
const labelFontPx = (width: number) => (width >= 900 ? 20 : width >= 500 ? 15 : 13);
// ...and on a screen taller than ~600 px the whole band with its words is drawn larger, a third of the stage's height
// (18.75vw: the same third by the width, so a screen held upright does not get a few huge words): 17 px letters on a
// TV of 1920 x 1080 could not be read from a sofa, these are 36. The other two views have the line of lyrics under
// them, in large letters, and keep their height
const highwayHeight = (view: HighwayView) => (view === "lyrics"
  ? `min(max(${HEIGHT}px, min(var(--stage-h, 100vh) / 3, 18.75vw)), var(--stage-45, 45vh))`
  : `min(${HEIGHT}px, var(--stage-45, 45vh))`);
const LABEL_AHEAD = "#f4f1ff";
const LABEL_SUNG = "#00e5ff";
const LABEL_EDGE = "rgba(10,10,26,0.85)";
const LABEL_REACH = 260; // px a word may stand from its note's start, or reach past it: how far past the edges words are looked for
// Semitones the band keeps free above its highest note there: the word on it needs the room
const LYRICS_ROOM_ABOVE = 3.5;
// The notes' names (noteNames.ts), for whoever switched them on: small, each under its note's bar. In a duet
// the second part's in its own colour
const nameFontPx = (width: number) => (width >= 900 ? 13 : width >= 500 ? 12 : 11);
const NAME_COLORS = ["#d9ccff", "#ffc9a3"];

// ---------------------------------------------------------------------------
// Per-line geometry (rebuilt only when the lyric line or the width changes)
// ---------------------------------------------------------------------------

/** A track is "singing" when the cursor is within ~3s of its current line. */
const isNearLine = (line: LyricLine, tf: number, bufferTicks: number) => {
  const start = line[1].start;
  const lastEl = line[line.length - 1];
  const end = lastEl.start + lastEl.length;
  return tf >= start - bufferTicks && tf <= end + bufferTicks;
};

/**
 * Minimum visible line length in ticks, from the song's median line length,
 * so short lines don't fly past. Depends only on the song.
 */
function medianMinTickLength(lyricLines: LyricLine[] | undefined) {
  if (!lyricLines || lyricLines.length <= 2) return null;
  const lineLengths = lyricLines
    .filter(line => line.length > 1 && !line[1].isBreak)
    .map(line => {
      const last = line[line.length - 1];
      return (last.start + last.length) - line[1].start;
    })
    .sort((a, b) => a - b);
  if (lineLengths.length === 0) return null;
  const median = lineLengths[Math.floor(lineLengths.length / 2)];
  return Math.round(median * 0.6);
}

function buildLineGeometry({ p1Line, p2Line, p1PrevEnd, p2PrevEnd, minTickLength, width, bpm }: LineGeometryInput) {
  // --- Vertical range: fixed span, centered on both tracks' midpoint ---
  const expectedNotes = p1Line ? p1Line.filter(el => !el.isBreak) : [];
  const p2ExpectedNotes = p2Line ? p2Line.filter(el => !el.isBreak) : [];
  const allNotes = [...expectedNotes, ...p2ExpectedNotes];
  const allTones = allNotes.map(el => el.tone);
  const midTone = (Math.min(...allTones) + Math.max(...allTones)) / 2;
  const lowerBound = midTone - VISIBLE_SEMITONES / 2;
  const upperBound = midTone + VISIBLE_SEMITONES / 2;

  // --- Horizontal range: P1's and P2's lines together, the first note the
  // same share of the width in on every line (the cursor's run-up), short
  // lines widened to the minimum (highwayWindow.ts) ---
  const parts: { line: LyricLine; prevEnd: number }[] = [];
  if (p1Line) parts.push({ line: p1Line, prevEnd: p1PrevEnd });
  if (p2Line) parts.push({ line: p2Line, prevEnd: p2PrevEnd });
  const { startTick: lineStartTick, endTick: lastLineTick, firstTick, leadTicks, prevEnd } = highwayWindow(parts, { minLength: minTickLength });
  const lineLengthInTicks = lastLineTick - lineStartTick;

  const graceTicks = (bpm / 60) * 1.0; // 1 second in ticks
  const firstNote = allNotes.find(el => el.start === firstTick);

  return {
    width,
    midTone, lowerBound, upperBound,
    lineStartTick, lastLineTick, lineLengthInTicks,
    firstTick, leadTicks, // the first note of either part, which the cursor runs up to, and how long its run-up is
    firstTone: firstNote?.tone ?? midTone,
    prevEnd, // where the singing before ended: a long break gets a countdown
    expectedNotes, p2ExpectedNotes,
    // Where a singer's pitch is shown: within a second of a note of their own part
    grace: graceIntervals(expectedNotes, graceTicks),
    p2Grace: graceIntervals(p2ExpectedNotes, graceTicks),
    lineDurationMs: (lineLengthInTicks * 60000) / bpm,
    // Map a tone value to canvas y (higher tones → lower y / higher on screen)
    toneToY: (tone: number) => HEIGHT - ((tone - lowerBound) / (upperBound - lowerBound)) * HEIGHT,
    // Map a tick to canvas x
    tickToX: (tick: number) => ((tick - lineStartTick) / lineLengthInTicks) * width,
    tickWidth: width / lineLengthInTicks,
    noteWidth: (el: LyricElement) => (el.length / lineLengthInTicks) * width,
  };
}

/** A line's geometry (buildLineGeometry), kept while the line and the width stay */
type LineGeometry = ReturnType<typeof buildLineGeometry>;

/** What buildScrollGeometry builds a frame of the moving band from: the parts' notes, the moment, the band's speed and tones */
interface ScrollGeometryInput {
  p1: ScrollTrack | null;
  p2: ScrollTrack | null;
  nowTick: number;
  width: number;
  bpm: number;
  pxPerSec: number;
  centre: number;
}

/**
 * The moving band's geometry at a moment (highwayScroll.ts), in the terms of a
 * line's, so the rest of a frame is drawn the same way: its "line" is the
 * stretch of the song in sight, the cursor always the same share of the width
 * in, and its notes are whichever sound in that stretch. Built for every
 * frame: the stretch moves with the song.
 */
function buildScrollGeometry({ p1, p2, nowTick, width, bpm, pxPerSec, centre }: ScrollGeometryInput): LineGeometry {
  const tickWidth = pxPerSec / (bpm / 60);
  const lineLengthInTicks = width / tickWidth;
  const lineStartTick = nowTick - (width * SCROLL_CURSOR_SHARE) / tickWidth;
  const lastLineTick = lineStartTick + lineLengthInTicks;
  const lowerBound = centre - VISIBLE_SEMITONES / 2;
  const upperBound = centre + VISIBLE_SEMITONES / 2;
  // (a little past both edges: a golden note's halo reaches out of its bar)
  const from = lineStartTick - 6 / tickWidth, to = lastLineTick + 6 / tickWidth;
  const inSight = (track: ScrollTrack | null) => (track ? track.notes.slice(...notesBetween(track, from, to)) : []);
  const graceTicks = (bpm / 60) * 1.0; // 1 second in ticks
  const graceOf = (track: ScrollTrack | null) => (track ? intervalsBetween(trackGrace(track, graceTicks), from, to) : []);
  // The next note to come, of either part, and where the singing before it ended: a long break gets a countdown
  let firstTick = Infinity, firstTone = centre, prevEnd = -Infinity;
  for (const track of [p1, p2]) {
    if (!track) continue;
    const i = nextNote(track, nowTick);
    if (i < track.notes.length && track.notes[i].start < firstTick) {
      firstTick = track.notes[i].start;
      firstTone = track.notes[i].tone;
    }
    if (i > 0) prevEnd = Math.max(prevEnd, track.ends[i - 1]);
  }
  return {
    width,
    midTone: centre, lowerBound, upperBound,
    lineStartTick, lastLineTick, lineLengthInTicks,
    firstTick, leadTicks: 0, firstTone, prevEnd,
    expectedNotes: inSight(p1), p2ExpectedNotes: inSight(p2),
    grace: graceOf(p1), p2Grace: graceOf(p2),
    lineDurationMs: (width / pxPerSec) * 1000, // (the stretch in sight: what a gap drag across the width moves)
    toneToY: (tone: number) => HEIGHT - ((tone - lowerBound) / (upperBound - lowerBound)) * HEIGHT,
    tickToX: (tick: number) => (tick - lineStartTick) * tickWidth,
    tickWidth,
    noteWidth: (el: LyricElement) => el.length * tickWidth,
  };
}

/** The note of a part at `tick`, null in a rest (and for no part). */
const noteAt = (chart: Pick<TimedLyrics, "lyricLines" | "lyricRefs"> | undefined, tick: number) => {
  const ref = chart?.lyricRefs?.[tick];
  return ref && !ref.isSilent ? chart?.lyricLines?.[ref.lineIndex]?.[ref.syllableIndex] ?? null : null;
};

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

/**
 * The band behind the notes: the backdrop and the semitone grid. `lanes`
 * (the moving band): the grid's lines are the edges of the notes' lanes and
 * belong to their tones, so they move with the notes when the band glides to
 * other tones; a line's grid is 24 fixed rows.
 */
function paintBand(P: HighwayPainter, geom: LineGeometry, lanes: boolean) {
  P.backdrop();

  for (let tone = lanes ? Math.ceil(geom.lowerBound - 0.5) + 0.5 : geom.lowerBound; tone <= geom.upperBound; tone++) {
    const isOctave = Math.round(tone) % 12 === 0;
    P.line(0, geom.toneToY(tone), geom.width, isOctave ? 1 : 0.5, isOctave ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.04)");
  }
}

/** The expected notes, dim: what is still to be sung (and, under the bright ones, what has been). */
function paintDimNotes(P: HighwayPainter, geom: LineGeometry) {
  // Expected notes: dim "upcoming" layer, full width
  P.group(() => {
    for (const el of geom.p2ExpectedNotes) noteRect(P, geom, el, COLOR_P2, "rgba(255,140,66,0.15)", 0.25);
    for (const el of geom.expectedNotes) {
      if (el.isSpecial) specialOutline(P, geom, el, 0.3 * 0.4, false);
      noteRect(P, geom, el, el.isSpecial ? COLOR_SPECIAL : COLOR_P1, el.isSpecial ? "rgba(255,215,0,0.2)" : "rgba(255,255,255,0.15)", 0.3);
      if (el.isSpecial) star(P, geom, el, "rgba(255,255,255,0.4)");
    }
  });
}

// How a note's bar is drawn (the painters' noteRect): rap a little lighter
// inside a white dashed edge, freestyle fainter without an edge, since nothing
// is judged there
const noteKind = (el: LyricElement) => (el.isRap ? "rap" : el.isFreestyle ? "free" : null);

function noteRect(P: HighwayPainter, geom: LineGeometry, el: LyricElement, fill: string, stroke: string, alpha = 1) {
  P.noteRect(geom.tickToX(el.start), geom.toneToY(el.tone) - NOTE_HEIGHT / 2, geom.noteWidth(el), NOTE_HEIGHT, NOTE_HEIGHT / 2, fill, stroke, alpha, noteKind(el));
}

function specialOutline(P: HighwayPainter, geom: LineGeometry, el: LyricElement, alpha: number, withHalo: boolean) {
  P.specialOutline(geom.tickToX(el.start) - 1, geom.toneToY(el.tone) - NOTE_HEIGHT / 2 - 1, geom.noteWidth(el) + 2, NOTE_HEIGHT + 2, NOTE_HEIGHT / 2 + 1, alpha, withHalo);
}

function star(P: HighwayPainter, geom: LineGeometry, el: LyricElement, color: string) {
  P.star(geom.tickToX(el.start) + geom.noteWidth(el) / 2, geom.toneToY(el.tone) + 1, color);
}

/** A text's width, measured once per font (measureText is among the most expensive calls of a frame). */
function measureOnce(P: HighwayPainter, measured: { font: string; widths: Map<string, number> }, text: string, font: string): number {
  if (measured.font !== font || measured.widths.size > 4000) {
    measured.font = font;
    measured.widths.clear();
  }
  let w = measured.widths.get(text);
  if (w === undefined) measured.widths.set(text, (w = P.measure(text, font)));
  return w;
}

// ---------------------------------------------------------------------------

// Canvases handed to a worker: they cannot be drawn on here any more, nor handed over twice
const transferred = new WeakSet<HTMLCanvasElement>();

const MusicBars = ({ store, isHost, playerColors, playerParts, playerDifficulties, gapDragEnabled, setGap, songKey = 0, onClick }: MusicBarsProps) => {
  const partsRef = useRef<Record<string, number>>({}); // username -> 1 | 2: a duet's second-part singers are judged against its notes
  partsRef.current = playerParts || {};
  const difficultiesRef = useRef<Record<string, Difficulty>>({});
  difficultiesRef.current = playerDifficulties || {};
  const { t, i18n } = useTranslation();
  const [measureRef, bounds] = useMeasure();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Shown taller than it is drawn (highwayHeight, a big screen): everything on it is that much larger, and a frame is
  // drawn that much narrower, at that many more pixels each. In steps of 2 %, as the stretch below
  const zoomRef = useRef(1);
  zoomRef.current = bounds.height > HEIGHT ? Math.min(4, Math.round((bounds.height / HEIGHT) * 50) / 50) : 1;
  const widthRef = useRef(0);
  widthRef.current = (bounds.width || 0) / zoomRef.current;
  // Where the stage is short (the watch page's player, a phone on its side) the canvas is shown flatter than
  // it is drawn (its CSS height, below): bars take that, letters do not, they look squashed and out of focus.
  // So text is drawn that much taller (TextStyle.stretch) and has its shape on screen. In steps of 2 %: every
  // other height is a text sprite of its own in the WebGL painter's atlas.
  const textStretchRef = useRef(1);
  textStretchRef.current = bounds.height > 0 && bounds.height < HEIGHT ? Math.min(3, Math.round((HEIGHT / bounds.height) * 50) / 50) : 1;
  const colorsRef = useRef(playerColors);
  colorsRef.current = playerColors || {};
  // Line by line, or a band that moves, with or without the words on the notes (highwayView.ts): this screen's choice
  const view = useHighwayView();
  const viewRef = useRef<HighwayView>(view);
  viewRef.current = view;
  // The notes' names, for whoever wants them: null when off, else what they go by besides the chart
  const noteNames = useNoteNames();
  const lang = i18n.language;
  const namingRef = useRef<Pick<NoteNaming, "songKey" | "lang"> | null>(null);
  namingRef.current = noteNames ? { songKey, lang } : null;
  // ...and each part's as last placed, while its notes, their scale and the naming stay
  const namesRef = useRef<({ notes: readonly LyricNote[]; key: string; names: string[] } | null)[]>([null, null]);
  // What the moving band keeps between frames: the tones it shows and the song they are for, the key of its
  // still picture (backdrop and grid, new only when the tones or the width change), and where the words
  // go on each part's notes with the widths they were measured at
  const followRef = useRef<{ track: ScrollTrack | null; at: PitchFollow | null }>({ track: null, at: null });
  const bandRef = useRef<{ centre: number; width: number } | null>(null);
  const labelLayoutRef = useRef<({ track: ScrollTrack; tickWidth: number; font: string; at: LabelLayout } | null)[]>([null, null]);
  const labelWidthsRef = useRef({ font: "", widths: new Map<string, number>() });
  const nameWidthsRef = useRef({ font: "", widths: new Map<string, number>() });

  // Bars are hidden between sections (solo mode) — a rare state change
  const [visible, setVisible] = useState(false);
  const visibleRef = useRef(false);

  // Caches that survive frames
  const geomRef = useRef<{ key: string; p1Line?: LyricLine; p2Line?: LyricLine; geom: LineGeometry } | null>(null); // null before the first frame shown
  const medianRef = useRef<{ lines?: LyricLine[]; value: number | null }>({ value: null });
  // What the 2D painter keeps between frames (highwayPainters.ts): the line's
  // picture, the backdrop band per canvas size, the side fades' gradients per width
  const [caches] = useState<PainterCaches>(() => ({ lineLayer: { current: null }, backdrop: { current: null }, fade: { current: null } }));
  const lineLayerRef = caches.lineLayer;
  const tagsRef = useRef(new Map<string, { text: string; w: number }>()); // username -> a score tag's text and width, while its score stays
  const particlesRef = useRef<Particle[]>([]);
  const [governorRef] = useState<{ current: FrameGovernor }>(() => ({ current: createFrameGovernor() })); // fewer pixels or frames while the page cannot keep up (WORKER_LEVELS, GL_LEVELS)
  const governedModeRef = useRef<OffThreadPainter["mode"] | null>(null); // what the worker paints with, once it said: the levels follow it
  const painterRef = useRef<OffThreadPainter | null>(null); // the worker that paints the canvas, if one does (highwayRenderer.ts)
  const pacerRef = useRef<FramePacer | null>(null); // when in the frame the picture is built (framePacer.ts)
  const frameAtRef = useRef(0); // when the animation frame this paint belongs to ran, for the governor
  const [head] = useState(headMode); // the voice shown at the cursor, a try-out behind ?head= (headMarker.ts)
  const owedStepsRef = useRef(0); // frames skipped while the worker was busy, for the sparkles
  const paintCountRef = useRef({ n: 0, at: 0 }); // paints per second, for ?debug
  const [canvasKey, setCanvasKey] = useState(0); // a new <canvas> when the worker failed with the old one
  const lastSpawnRef = useRef(0);
  // A hit streak's cheer ("GREAT!", "AWESOME!") in the page's language, for the frame loop
  const cheersRef = useRef({ great: '', awesome: '' });
  cheersRef.current = { great: t('party.hitGreat'), awesome: t('party.hitAwesome') };

  // --- Gap drag state (host only) ---
  // Drag the cursor left/right to shift the gap. Past a threshold, snap to
  // prev/next lyric line ("iPhone page-snap"). Live-previews via setGap;
  // user must click Save in GapCorrector to persist to server.
  const [dragState, setDragState] = useState<GapDrag | null>(null); // { startX, startGap, currentDx, rectWidth }
  const justDraggedRef = useRef(false); // a gap drag ends with a click event that must not count as a tap
  const handleClick = () => {
    if (justDraggedRef.current) { justDraggedRef.current = false; return; }
    onClick?.();
  };
  const dragRef = useRef<GapDrag | null>(null);
  dragRef.current = dragState;
  const canDragGap = gapDragEnabled === true && isHost && typeof setGap === 'function';

  const currentGap = () => Number(store.frame.tickData?.lyricData?.gap) || 0;

  /**
   * One frame. Called on every live-store update (`governed`: one animation
   * frame, which the frame governor may skip) and on resize.
   */
  const draw = useCallback((governed: boolean) => {
    const canvas = canvasRef.current;
    const width = widthRef.current;
    const { tickData, p2TickData } = store.frame;
    const notesByPlayer = store.notes;
    const view = viewRef.current;
    const scrolling = view !== "lines";
    const stretch = textStretchRef.current; // text is drawn this much taller: the canvas is shown that much flatter
    const naming = namingRef.current;
    const nameHeight = nameFontPx(width) * stretch;

    const bpm = tickData?.lyricData?.bpm ?? p2TickData?.lyricData?.bpm ?? 120;
    const bufferTicks = (bpm / 60) * 3;
    const tickFloat = tickData?.tickFloat ?? 0;
    const ticksPerSec = bpm / 60;
    // The moment itself, which runs on below tick 0 before the gap (the clamped
    // tick stood on a first note at tick 0 through the whole intro); built late
    // in the frame it goes along by that much (framePacer.ts)
    const nowTick = (tickData?.rawTickFloat ?? tickFloat) + ((pacerRef.current?.ahead ?? 0) / 1000) * ticksPerSec;

    let p1Singing: boolean, p2Singing: boolean;
    let p1Line: LyricLine | undefined, p2Line: LyricLine | undefined;
    let p1Index: number | undefined, p2Index: number | undefined;
    let p1Track: ScrollTrack | null = null, p2Track: ScrollTrack | null = null;
    const pxPerSec = scrollSpeed(width, view);
    const cursorPx = width * SCROLL_CURSOR_SHARE;
    if (scrolling) {
      // --- The moving band (highwayScroll.ts): a part is on while notes of it
      // are in sight or about to be, from 3.5 s ahead at least (the countdown
      // after a long break takes 3) until half a second after the last of
      // them has left on the left ---
      const p1Lines = tickData?.lyricData?.lyricLines, p2Lines = p2TickData?.lyricData?.lyricLines;
      p1Track = p1Lines ? scrollTrack(p1Lines) : null;
      p2Track = p2Lines ? scrollTrack(p2Lines) : null;
      const from = nowTick - (cursorPx / pxPerSec + 0.5) * ticksPerSec;
      const to = nowTick + Math.max((width - cursorPx) / pxPerSec, 3.5) * ticksPerSec;
      const inSight = (track: ScrollTrack | null) => {
        if (!track) return false;
        const [first, end] = notesBetween(track, from, to);
        return end > first;
      };
      p1Singing = inSight(p1Track);
      p2Singing = inSight(p2Track);
    } else {
      // --- Which line of each part? A finished one until its end has come in
      // (highwayWindow.ts): silence comes in as notes too, so a singer's newest
      // note says how far their stream has got, sung or not ---
      const lineGap = (tickData?.lyricData?.gap ?? p2TickData?.lyricData?.gap ?? 0) / 1000;
      const stillComing = (endTick: number) => {
        for (const username in notesByPlayer) {
          const list = notesByPlayer[username].notes;
          if (!list.length) continue;
          const short = endTick - ticksPerSec * (list[list.length - 1].videoTime - lineGap);
          if (short > 0 && short <= LATE_NOTE_SEC * ticksPerSec) return true;
        }
        return false;
      };
      const lineTick = tickData?.rawTickFloat ?? tickFloat;
      p1Index = shownLineIndex(tickData?.lyricData?.lyricLines, tickData?.lyricRef, lineTick, ticksPerSec, stillComing);
      p2Index = shownLineIndex(p2TickData?.lyricData?.lyricLines, p2TickData?.lyricRef, lineTick, ticksPerSec, stillComing);
      p1Line = (p1Index !== undefined ? tickData?.lyricData?.lyricLines[p1Index] : undefined) ?? tickData?.currentLine;
      p2Line = (p2Index !== undefined ? p2TickData?.lyricData?.lyricLines[p2Index] : undefined) ?? p2TickData?.currentLine;

      // --- Which tracks are singing? ---
      const p1Active = !!(p1Line?.[1]);
      const p2Active = !!(p2Line?.[1]);
      // (on the clamped tick, so a chart whose first note is at tick 0 keeps its
      // highway up through the intro, as it always has; the cursor uses the real one)
      p1Singing = !!p1Line && p1Active && isNearLine(p1Line, tickFloat, bufferTicks);
      p2Singing = !!p2Line && p2Active && isNearLine(p2Line, tickFloat, bufferTicks);
      if (!p1Singing && !p2Singing && p2TickData) {
        // Duet mode: keep showing the finished section instead of flashing out
        if (p1Active) p1Singing = true;
        if (p2Active) p2Singing = true;
      }
    }
    const nowVisible = p1Singing || p2Singing;
    if (nowVisible !== visibleRef.current) {
      visibleRef.current = nowVisible;
      setVisible(nowVisible);
    }
    // When the page cannot keep up, paint only every 2nd or 3rd frame at a steady
    // cadence (frameGovernor.ts). `steps`: the frames this paint stands for, which
    // the sparkles move on by.
    const painting = painterRef.current;
    if (painting?.ready && governedModeRef.current !== painting.mode) {
      governedModeRef.current = painting.mode;
      governorRef.current = createFrameGovernor({ levels: painting.mode === "gl" ? GL_LEVELS : WORKER_LEVELS });
    }
    let steps = governed ? governorRef.current.frame(frameAtRef.current) : 1;
    // (a part is sung only in a frame of the song: it has the chart)
    const lyricData = tickData.lyricData;
    if (!nowVisible || !canvas || width <= 0 || steps === 0 || !lyricData) return;

    let geom: LineGeometry;
    if (scrolling) {
      // --- The moving band's tones: where they were, unless what is in sight
      // or about to be asks for others (highwayScroll.ts); then its geometry
      // for this moment ---
      const sightFrom = nowTick - (cursorPx / pxPerSec) * ticksPerSec;
      const sightTo = nowTick + ((width - cursorPx) / pxPerSec + PITCH_LOOKAHEAD_SEC) * ticksPerSec;
      let wide: ToneSpan | null = null, near: ToneSpan | null = null;
      for (const track of [p1Track, p2Track]) {
        if (!track) continue;
        wide = toneSpan(track, ...notesBetween(track, sightFrom, sightTo), wide);
        near = toneSpan(track, ...notesBetween(track, nowTick - ticksPerSec, nowTick + 2 * ticksPerSec), near);
      }
      const follow = followRef.current;
      if (follow.track !== p1Track) { // another song (or its other script): its own tones, at once
        follow.track = p1Track;
        follow.at = null;
      }
      // (words in two rows want room for two; where they stand is known from the frame before)
      const wordRows = view === "lyrics" && [p1Track, p2Track].some((track, part) => {
        const layout = labelLayoutRef.current[part];
        if (!track || layout?.track !== track) return false;
        const [first, end] = notesBetween(track, sightFrom, sightTo);
        for (let i = first; i < end; i++) if (layout.at.two[i]) return true;
        return false;
      }) ? 2 : 1;
      const target = pitchCentre(follow.at?.centre ?? null, wide, near, { half: VISIBLE_SEMITONES / 2, above: view === "lyrics" ? Math.max(LYRICS_ROOM_ABOVE, (labelFontPx(width) * stretch * wordRows + 4) / NOTE_HEIGHT) : PITCH_ROOM, below: naming ? Math.max(PITCH_ROOM, (nameHeight + 3) / NOTE_HEIGHT + 0.5) : PITCH_ROOM });
      follow.at = followCentre(follow.at, target ?? 0, nowTick / ticksPerSec);
      const centre = follow.at.centre;
      if (bandRef.current?.centre !== centre || bandRef.current.width !== width) bandRef.current = { centre, width };
      geom = buildScrollGeometry({ p1: p1Track, p2: p2Track, nowTick, width, bpm, pxPerSec, centre });
      geomRef.current = { key: "scroll", geom }; // (for a gap drag)
    } else {
      // --- Geometry (cached per line + width) ---
      const lyricLines = (p1Singing ? tickData : p2TickData)?.lyricData?.lyricLines;
      if (medianRef.current.lines !== lyricLines) {
        medianRef.current = { lines: lyricLines, value: medianMinTickLength(lyricLines) };
      }
      const key = `${p1Singing ? 1 : 0}${p2Singing ? 1 : 0}|${width}|${bpm}`;
      let g = geomRef.current;
      if (!g || g.key !== key || g.p1Line !== p1Line || g.p2Line !== p2Line) {
        g = {
          key, p1Line, p2Line,
          geom: buildLineGeometry({
            // the lines of the parts sung (a part sung has its line)
            p1Line: p1Singing && p1Line ? p1Line : null,
            p2Line: p2Singing && p2Line ? p2Line : null,
            minTickLength: medianRef.current.value, width, bpm,
            // where each part's line before ended: the window starts no earlier
            p1PrevEnd: previousLineEnd(tickData?.lyricData?.lyricLines, p1Index),
            p2PrevEnd: previousLineEnd(p2TickData?.lyricData?.lyricLines, p2Index),
          }),
        };
        geomRef.current = g;
      }
      geom = g.geom;
    }
    const { midTone, lineStartTick, lastLineTick, lineLengthInTicks, expectedNotes, p2ExpectedNotes, grace, p2Grace, toneToY, tickToX, tickWidth } = geom;

    // --- Canvas setup (resize only when needed; resizing clears) ---
    // A worker's canvas: within the GPU's texture limit, and fewer pixels
    // when the governor says the device cannot keep up (canvasScale.ts)
    const painter = painterRef.current;
    const zoom = zoomRef.current;
    const deviceRatio = screenRatio() * zoom; // (not devicePixelRatio: a 4K Fire TV says 4 for a window of 2)
    const maxSize = painter ? maxLayerSize() : 0;
    const dpr = painter
      ? layerScale({ dpr: deviceRatio, cssWidth: width, cssHeight: HEIGHT, maxSize, cap: governorRef.current.scale * zoom })
      : deviceRatio;
    const pw = Math.round(width * dpr);
    const ph = Math.round(HEIGHT * dpr);
    let P;
    if (painter) {
      // recorded (or a WebGL scene built) for the worker, unless it still paints the last frame
      P = painter.begin(pw, ph, dpr, caches);
      if (!P) {
        owedStepsRef.current += steps;
        if (!painter.ready) return; // the worker is still starting
        // that frame does not show: the governor counts what the worker manages
        if (governed) governorRef.current.dropped();
        highwayStats.dropped++;
        return;
      }
      steps += owedStepsRef.current;
      owedStepsRef.current = 0;
    } else {
      if (transferred.has(canvas)) return; // the worker failed: a new canvas is on its way
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      P = new Canvas2DPainter(canvas.getContext("2d")!, caches, dpr);
    }
    const pc = paintCountRef.current;
    const nowMs = performance.now();
    pc.n++;
    if (nowMs - pc.at >= 1000) {
      Object.assign(highwayStats, { mode: painter ? painter.mode : 'main', width: pw, height: ph, scale: dpr, dpr: deviceRatio, maxSize, level: governorRef.current.level, fps: Math.round((pc.n * 1000) / (nowMs - pc.at)), late: pacerRef.current?.takeLateShare() ?? 0 });
      pc.n = 0;
      pc.at = nowMs;
    }
    P.beginFrame();
    if (scrolling) {
      // The band's still picture is kept while its tones and the width stay; the notes move every frame
      P.lineLayer(bandRef.current, (layer) => paintBand(layer, geom, true));
      paintDimNotes(P, geom);
    } else {
      P.lineLayer(geom, (layer) => {
        paintBand(layer, geom, false);
        paintDimNotes(layer, geom);
      });
    }

    // --- Cursor ---
    // At the moment itself (nowTick, above): line by line it comes in from the
    // left edge and meets the first note as it is to be sung (highwayWindow.ts);
    // on the moving band it stands where it is and the notes come to it
    const cursorX = ((nowTick - lineStartTick) / lineLengthInTicks) * width;
    const cursorTick = Math.floor(nowTick);
    const currentSyllable = p1Singing ? noteAt(lyricData, cursorTick) : null;
    const isOnSpecialNote = currentSyllable?.isSpecial ?? false;
    const p1CurrentIdx = p1Singing && tickData.lyricRef && !tickData.lyricRef.isSilent ? tickData.lyricRef.syllableIndex : -1;
    const p2Ref = p2Singing ? p2TickData?.lyricRef : undefined; // (a part sung has its frame)
    const p2CurrentIdx = p2Ref && !p2Ref.isSilent ? p2Ref.syllableIndex : -1;
    // The note that is lit as the one sung now: by its place in the line, or on
    // the moving band, which has no line, the note under the cursor
    const p2Under = scrolling && p2Singing ? noteAt(p2TickData?.lyricData, cursorTick) : null;
    const isP1Current = (el: LyricElement, i: number) => (scrolling ? el === currentSyllable : i + 1 === p1CurrentIdx);
    const isP2Current = (el: LyricElement, i: number) => (scrolling ? el === p2Under : i + 1 === p2CurrentIdx);

    // --- Everything left of the cursor: bright expected notes + player lines ---
    // Cut off at the cursor (the 2D painter clips only what reaches it, see
    // Canvas2DPainter.beginClip: what ends a device pixel short of the cursor
    // is drawn without it), and bright notes that start a pixel past it, which
    // the clip hides, are not drawn at all.
    const clipX = Math.max(0, cursorX);
    const clearX = (Math.floor(clipX * dpr) - 1) / dpr; // what ends left of here needs no clip
    const hiddenX = (Math.ceil(clipX * dpr) + 1) / dpr; // what starts right of here is clipped away
    P.beginClip(clipX, clearX);

    P.group(() => {
      p2ExpectedNotes.forEach((el, i) => {
        const x = tickToX(el.start);
        if (x - 0.5 >= hiddenX) return;
        P.clipFor(x + geom.noteWidth(el) + 0.5); // + half the outline
        noteRect(P, geom, el, isP2Current(el, i) ? COLOR_P2_CURRENT : COLOR_P2, "rgba(255,140,66,0.3)");
      });
      expectedNotes.forEach((el, i) => {
        const x = tickToX(el.start);
        const reach = el.isSpecial ? 3.5 : 0.5; // the golden halo is 5 px wide around a box 1 px out
        if (x - reach >= hiddenX) return;
        P.clipFor(x + geom.noteWidth(el) + reach);
        const isCurrent = isP1Current(el, i);
        if (el.isSpecial) specialOutline(P, geom, el, isCurrent ? 1 : 0.5, true);
        noteRect(P, geom, el,
          el.isSpecial ? (isCurrent ? COLOR_SPECIAL_CURRENT : COLOR_SPECIAL) : (isCurrent ? COLOR_P1_CURRENT : COLOR_P1),
          el.isSpecial ? "rgba(255,215,0,0.4)" : "rgba(255,255,255,0.3)");
        if (el.isSpecial) star(P, geom, el, "rgba(255,255,255,0.7)");
      });
    });

    // --- Players' notes inside the visible window ---
    // Each singer's notes are shown within a second of a note of their own
    // part and hidden in its quiet stretches (singerNotes.ts): a duet's
    // second-part singer along the second part's notes, judged against them.
    const gapSec = lyricData.gap / 1000;
    const notesByTick: Record<number, { username: string; semitone: number }[]> = {}; // rounded tick → [{ username, semitone }] for overlap detection
    const perPlayer = [];
    for (const username in notesByPlayer) {
      const p2Chart = partsRef.current[username] === 2 ? p2TickData?.lyricData : undefined;
      const chart = p2Chart ?? lyricData;
      // The line runs on past the newest note with the pitches still waiting
      // for one (provisionalPitch.ts)
      const { notes, early } = notesByPlayer[username];
      expireProvisional(early, performance.now());
      const visibleNotes = singerNotesOnLine(notes, {
        chart, grace: p2Chart ? p2Grace : grace, lineStartTick, lastLineTick, ticksPerSec, gapSec,
      }, early);
      if (!visibleNotes.length) continue;

      // Octave folding (charts are octave-agnostic): each note toward its own
      // target, hysteresis only for ambiguous notes — see octaveFold.ts.
      // foldNotes' shifts (a fresh array) become each note's semitone as drawn, in place: no second array per frame
      const semitones = foldNotes(visibleNotes, { midTone });
      visibleNotes.forEach((v, i) => {
        semitones[i] += v.raw;
        (notesByTick[Math.round(v.tf)] ||= []).push({ username, semitone: semitones[i] });
      });
      perPlayer.push({ username, chart, visibleNotes, semitones });
    }

    const overlapInfo = (roundedTick: number, semitone: number, username: string) => {
      const atTick = notesByTick[roundedTick];
      if (!atTick || atTick.length <= 1) return { offset: 0, count: 1 };
      const overlapping = atTick.filter(e => Math.abs(e.semitone - semitone) <= 1);
      if (overlapping.length <= 1) return { offset: 0, count: 1 };
      const myIdx = overlapping.findIndex(e => e.username === username);
      if (myIdx < 0) return { offset: 0, count: 1 };
      const spread = NOTE_HEIGHT * 0.4;
      const center = (overlapping.length - 1) / 2;
      return { offset: (myIdx - center) * spread, count: overlapping.length };
    };

    const feedback: { hue: number; awesome: boolean; x: number; y: number }[] = [];
    const heads: { hue: number; x: number; y: number; strength: number }[] = []; // (with ?head= only)
    for (const { username, chart, visibleNotes, semitones } of perPlayer) {
      // Place each note and classify it against the chart, then group into
      // continuous line segments (gold only where a golden note is overlapped)
      const tolerance = TOLERANCE[difficultiesRef.current[username] ?? DEFAULT_DIFFICULTY];
      const points = visibleNotes.map(({ tf, raw }, i) => {
        const semitone = semitones[i];
        const baseY = Math.max(0, Math.min(HEIGHT - NOTE_HEIGHT, toneToY(semitone) - NOTE_HEIGHT / 2)) + NOTE_HEIGHT / 2;
        const { offset, count } = overlapInfo(Math.round(tf), semitone, username);
        const y = Math.max(NOTE_HEIGHT / 2, Math.min(HEIGHT - NOTE_HEIGHT / 2, baseY + offset));

        // Hit = within the singer's tolerance of the expected tone at this
        // tick (a freestyle note is not judged: nothing to hit there)
        const syllable = noteAt(chart, Math.floor(Math.max(0, tf)));
        const isHit = !!syllable && !syllable.isFreestyle && (!!syllable.isRap || Math.abs(semitone - syllable.tone) <= tolerance);
        return { tf, x: tickToX(tf), y, rawSemitone: raw, semitone, isHit, isSpecial: syllable?.isSpecial ?? false, count };
      });
      const segments = buildSegments(points);

      const hue = playerHue(colorsRef.current, username);
      const color = `hsl(${hue}, 100%, 55%)`;
      const coreColor = `hsl(${hue}, 100%, 70%)`;
      const haloColor = `hsla(${hue}, 100%, 50%, 0.3)`;

      for (const s of segments) {
        const scale = s.maxOverlap > 1 ? 0.6 : 1;
        // the halo reaches 0.7 note heights past a dot, 0.6 past a line's last point
        let right = s.points[0].x;
        for (const pt of s.points) if (pt.x > right) right = pt.x;
        P.clipFor(right + tickWidth / 2 + NOTE_HEIGHT * 0.7 * scale);
        if (s.points.length < 2) {
          const pt = s.points[0];
          P.dot(pt.x + tickWidth / 2, pt.y,
            NOTE_HEIGHT * 0.7 * scale, s.isSpecial ? "rgba(255,215,0,0.3)" : haloColor,
            NOTE_HEIGHT * 0.4 * scale, s.isSpecial ? "#FFD700" : color);
          continue;
        }
        // Three strokes (wide halo, main line, bright core) give the glow
        P.pitchLine(s.points, tickWidth / 2,
          [NOTE_HEIGHT * 1.2 * scale, NOTE_HEIGHT * 0.6 * scale, NOTE_HEIGHT * 0.2 * scale],
          s.isSpecial ? GOLD_LINE : [haloColor, color, coreColor]);
      }

      if (head) {
        const end = points[points.length - 1];
        const strength = headStrength(notesByPlayer[username].notes, nowTick / ticksPerSec + gapSec, HEAD_LAG_SEC);
        if (strength > 0) heads.push({ hue, x: end.x + tickWidth / 2, y: end.y, strength });
      }

      // Feedback text for the latest active segment
      // (a singer's notes end a little behind the cursor: their delay is taken off, PartyPage)
      const active = segments.find(s => s.endTick >= cursorTick - Math.max(2, Math.ceil(0.5 * ticksPerSec)) && s.startTick <= cursorTick);
      if (active && active.hitCount >= GREAT_THRESHOLD) {
        const lastPt = active.points[active.points.length - 1];
        // (over the line; under it with the words on the notes, where the word to sing stands over it)
        feedback.push({ hue, awesome: active.hitCount >= AWESOME_THRESHOLD, x: lastPt.x, y: view === "lyrics" ? Math.min(HEIGHT - 10, lastPt.y + 20) : lastPt.y - 20 });
      }
    }
    P.endClip(); // end cursor clip

    // --- The notes' names, for whoever switched them on: each under its note's
    // bar, over the sung lines (the words on the notes stand above the bars) ---
    if (naming) {
      const font = `600 ${nameFontPx(width)}px sans-serif`;
      const widthOf = (name: string) => measureOnce(P, nameWidthsRef.current, name, font);
      const parts: [LyricNote[], ScrollTrack | null, number | undefined][] = [
        [expectedNotes, p1Track, lyricData.octaves],
        [p2ExpectedNotes, p2Track, p2TickData?.lyricData?.octaves],
      ];
      P.group(() => {
        parts.forEach(([inSight, track, octaves], part) => {
          // (the moving band's are placed for the whole song at once, or a name would come and go as others leave)
          const notes = track?.notes ?? inSight;
          if (!inSight.length) return;
          const key = `${tickWidth}|${font}|${stretch}|${octaves}|${naming.songKey}|${naming.lang}`;
          let placed = namesRef.current[part];
          if (!placed || placed.notes !== notes || placed.key !== key) {
            placed = namesRef.current[part] = { notes, key, names: placeNames(notes, { ...naming, octaves }, { widthOf, pxPerTick: tickWidth, pxPerTone: NOTE_HEIGHT, height: nameHeight }) };
          }
          const [first, end] = track ? notesBetween(track, lineStartTick - 40 / tickWidth, lastLineTick + 40 / tickWidth) : [0, notes.length];
          for (let i = first; i < end; i++) {
            const name = placed.names[i];
            if (!name) continue;
            const el = notes[i];
            const y = Math.min(HEIGHT - nameHeight, toneToY(el.tone) + NOTE_HEIGHT / 2 + 2);
            P.text(name, tickToX(el.start + el.length / 2), y, {
              font, align: "center", baseline: "top", fill: NAME_COLORS[part], stroke: LABEL_EDGE, lineWidth: 3, stretch,
              alpha: nowTick < el.start + el.length ? 0.95 : 0.6,
            });
          }
        });
      });
    }

    // --- The words on the notes ('lyrics'): every syllable on its note's bar,
    // starting where the note starts unless the words are sung faster than
    // they can be written (labelLayout: two rows where one is too few); lit from the moment its note is to
    // be sung, whatever the place it got. Over the sung lines, under the cursor ---
    if (view === "lyrics") {
      const fontPx = labelFontPx(width);
      const font = `bold ${fontPx}px sans-serif`;
      const widthOf = (label: string) => measureOnce(P, labelWidthsRef.current, label, font);
      const reach = LABEL_REACH / tickWidth;
      P.group(() => {
        [p1Track, p2Track].forEach((track, part) => {
          if (!track) return;
          let layout = labelLayoutRef.current[part];
          if (!layout || layout.track !== track || layout.tickWidth !== tickWidth || layout.font !== font) {
            layout = labelLayoutRef.current[part] = { track, tickWidth, font, at: labelLayout(track, widthOf, tickWidth) };
          }
          const [first, end] = notesBetween(track, lineStartTick - reach, lastLineTick + reach);
          for (let i = first; i < end; i++) {
            if (!track.labels[i]) continue;
            const { offsets, rows, two, tones, tight } = layout.at;
            const label = tight[i] ? track.labels[i].slice(0, -1) : track.labels[i]; // (no hyphen where the word goes on right behind)
            const el = track.notes[i];
            const x = tickToX(el.start) + offsets[i];
            if (x >= width || x + widthOf(label) <= 0) continue;
            // on the bar, or over it where the band has no room above
            const rowPx = fontPx * stretch;
            const y = Math.max(rowPx * (two[i] ? 2 : 1) + 1, toneToY(tones[i]) - NOTE_HEIGHT / 2 - 2) - rows[i] * rowPx;
            const sung = nowTick >= el.start;
            P.text(label, x, y, {
              font, align: "left", baseline: "bottom", fill: sung ? LABEL_SUNG : LABEL_AHEAD, stroke: LABEL_EDGE, lineWidth: 3, stretch,
              alpha: !sung ? 0.92 : nowTick < el.start + el.length ? 1 : 0.55,
            });
          }
        });
      });
    }

    // --- Cursor --- (line by line, a little dimmer on its run-up to the first note)
    if (isOnSpecialNote) P.fillRoundRect(cursorX - 4, 0, 11, HEIGHT, 5, "rgba(255,215,0,0.15)");
    P.fillRect(cursorX, 0, 3, HEIGHT, isOnSpecialNote ? "rgba(255,215,0,0.8)" : `rgba(255,255,255,${scrolling ? 0.6 : cursorAlpha(nowTick, geom.firstTick, geom.leadTicks)})`);

    // --- The voice at the cursor, a try-out (headMarker.ts): the newest pitch at
    // its height, the line following it in; pixels only ---
    for (const { hue, x, y, strength } of heads) {
      const a = Math.round(strength * 20) / 20; // (a few colours, not one per frame)
      if (head === 2 && cursorX > x) {
        P.pitchLine([{ x, y }, { x: cursorX, y }], 0, [NOTE_HEIGHT * 0.6, NOTE_HEIGHT * 0.3, NOTE_HEIGHT * 0.1],
          [`hsla(${hue}, 100%, 50%, ${a * 0.1})`, `hsla(${hue}, 100%, 55%, ${a * 0.35})`, `hsla(${hue}, 100%, 70%, ${a * 0.35})`]);
      }
      P.dot(cursorX + 1.5, y, NOTE_HEIGHT * 0.7, `hsla(${hue}, 100%, 50%, ${a * 0.4})`, NOTE_HEIGHT * 0.3, `hsla(${hue}, 100%, 75%, ${a})`);
    }

    // --- Sparkle particles near the cursor while hitting a special note ---
    const now = performance.now();
    const particles = particlesRef.current;
    if (isOnSpecialNote && perPlayer.length > 0 && now - lastSpawnRef.current > 80) {
      lastSpawnRef.current = now;
      const cy = currentSyllable ? toneToY(currentSyllable.tone) : HEIGHT / 2;
      const count = 1 + Math.floor(Math.random() * 2);
      for (let i = 0; i < count; i++) {
        particles.push({
          x: cursorX + (Math.random() - 0.5) * 30,
          y: cy + (Math.random() - 0.5) * 20,
          vx: (Math.random() - 0.5) * 1.5,
          vy: -(0.3 + Math.random() * 1.2),
          size: 1 + Math.random() * 2.5,
          life: 1,
          decay: 0.015 + Math.random() * 0.02,
          hue: 40 + Math.random() * 30, // gold range
        });
      }
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * steps; p.y += p.vy * steps; p.life -= p.decay * steps;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      P.circle(p.x, p.y, p.size * p.life, `hsla(${p.hue}, 100%, 75%, ${p.life * 0.8})`);
    }

    // Backdrop, notes, lines and cursor fade out at the sides; the labels drawn from
    // here on (feedback, name tags, your rank) stay crisp
    P.fade(width);

    // --- Countdown to the first note after a long break (the intro too) ---
    const cd = countdown(nowTick, { firstTick: geom.firstTick, prevEnd: geom.prevEnd, songStartTick: -gapSec * ticksPerSec, ticksPerSec });
    if (cd) {
      // (on the moving band it waits at the cursor, at the note's height, and the note comes to it)
      const R = scrolling ? Math.max(14, Math.min(21, cursorX / 2 - 6)) : ringRadius(width);
      const cx = Math.max(R + 4, (scrolling ? cursorX : tickToX(geom.firstTick)) - R - 6);
      const cy = Math.max(R + 6, Math.min(HEIGHT - R - 6, toneToY(geom.firstTone)));
      const a = cd.alpha;
      const al = (k: number) => Math.round(k * a * 100) / 100; // (a few dozen colour strings, not one per frame)
      P.fillRoundRect(cx - R, cy - R, 2 * R, 2 * R, R, `rgba(10,10,26,${al(0.7)})`);
      P.arc(cx, cy, R, 0, 2 * Math.PI, RING_TRACK, [`rgba(192,75,255,${al(0.35)})`]);
      P.arc(cx, cy, R, -Math.PI / 2 + (1 - cd.share) * 2 * Math.PI, 1.5 * Math.PI, RING_WIDTHS,
        [`rgba(255,92,214,${al(0.3)})`, `rgba(255,92,214,${a})`, `rgba(255,224,247,${a})`]);
      // each second's digit comes in bright and dims as it runs out: the tick
      P.text(String(cd.digit), cx, cy + 1, { font: R > 17 ? "bold 20px sans-serif" : "bold 17px sans-serif", align: "center", baseline: "middle", fill: "#ffffff", alpha: a * (0.6 + 0.4 * (cd.left - Math.floor(cd.left) || 1)), stretch });
    }

    // --- Feedback text ("GREAT!", "AWESOME!") ---
    const cheers = cheersRef.current;
    for (const fb of feedback) {
      if (fb.awesome) {
        // pulse like the old animate-pulse class
        P.text(cheers.awesome, fb.x, fb.y, {
          font: "bold 16px sans-serif", align: "center", baseline: "middle", fill: "#FFD700",
          stroke: "rgba(255,215,0,0.3)", lineWidth: 3, alpha: 0.75 + 0.25 * Math.sin(now / 160), stretch,
        });
      } else {
        P.text(cheers.great, fb.x, fb.y, { font: "bold 13px sans-serif", align: "center", baseline: "middle", fill: `hsl(${fb.hue}, 100%, 80%)`, stretch });
      }
    }

    // --- Singer tags: each singer's avatar rides along their pitch line at the
    // cursor. The avatar (their profile picture, or the first letter of the
    // name on their colour) says who it is, so the names stay off the highway,
    // and the scores too: everyone's, singing right now or not, and your place
    // in a crowd stay above the highway (LiveScoreStrip.tsx).
    const lanes = store.lanes ?? null; // past the lane count: who the server put on screen
    const recentTicks = 1.5 * ticksPerSec;
    const placed: number[] = []; // tag centres already used, so neighbours stack instead of overlapping
    const TAG_H = 22; // the avatar is a circle as tall as the tag, at its left end
    const avatars = store.avatars ?? {};
    const avatarPx = Math.round(TAG_H * dpr); // sprites are drawn at device pixels, so they stay sharp
    // (The avatar — an avatarSprite.ts sprite — is drawn with ctx.drawImage on
    // either path: the recorder sends it to the worker once.)
    const drawTag = (username: string, x: number, y: number, align: "left" | "right", alpha: number, letters: string | undefined) => {
      const pin = lanes?.pinned.includes(username) ? "★" : "";
      const text = p2TickData ? `${pin}P${partsRef.current[username] ?? 1}` : pin; // two parts on stage: say which
      // measureText is one of the most expensive calls of a frame (a few µs,
      // for every tag): measured again only when the label changes
      const hue = playerHue(colorsRef.current, username);
      let tag = tagsRef.current.get(username);
      if (!tag || tag.text !== text) {
        if (tagsRef.current.size > 256) tagsRef.current.clear();
        tag = { text, w: TAG_H + (text ? P.measure(text, TAG_FONT) + 11 : 0) };
        tagsRef.current.set(username, tag);
      }
      const { w } = tag;
      let ty = Math.max(TAG_H / 2, Math.min(HEIGHT - TAG_H / 2, y));
      for (const p of placed) if (Math.abs(p - ty) < TAG_H) ty = p + TAG_H;
      ty = Math.min(HEIGHT - TAG_H / 2, ty);
      placed.push(ty);
      // right of the cursor line when there is no room to its left
      const tx = align === "right" ? (x - w >= 4 ? x - w : x + 16) : x;
      P.noteRect(tx, ty - TAG_H / 2, w, TAG_H, TAG_H / 2, "rgba(10,10,26,0.75)", `hsla(${hue}, 100%, 60%, 0.8)`, alpha);
      if (text) P.text(text, tx + TAG_H + 5, ty + 0.5, { font: TAG_FONT, align: "left", baseline: "middle", fill: `hsl(${hue}, 100%, 82%)`, alpha, stretch });
      P.image(getAvatarSprite({ username, src: avatarSrc(avatars[username]), hue, px: avatarPx, letters }), tx, ty - TAG_H / 2, TAG_H, TAG_H, alpha);
    };
    // Who gets a tag: the singers at the cursor. Named first, drawn after, so
    // two who would look the same (no picture, same letter, same colour) both
    // get two letters (tieLetters)
    const singing: [string, number][] = []; // [username, y]
    for (const { username, visibleNotes, semitones } of perPlayer) {
      const last = visibleNotes[visibleNotes.length - 1];
      if (!last || cursorTick - last.tf > recentTicks) continue;
      // (with the words on the notes a little under the line, off the word that stands over the note)
      singing.push([username, toneToY(semitones[visibleNotes.length - 1]) + (view === "lyrics" ? 6 : 0)]);
    }
    const ties = tieLetters(singing.map(([u]) => u), (u) => playerHue(colorsRef.current, u), (u) => Boolean(avatars[u]));
    // (tags never overlap each other: they are stacked, see drawTag)
    P.group(() => {
      for (const [username, y] of singing) drawTag(username, cursorX - 8, y, "right", 0.95, ties?.get(username));
    });
    painter?.end();
  }, [store, head]);

  // Paint in a worker where the browser can (highwayRenderer.ts). Before the
  // first frame: a canvas that has been drawn on cannot be handed over.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !offThreadPainting()) return undefined;
    if (transferred.has(canvas)) {
      // React's StrictMode runs effects twice; the first run took this element
      setCanvasKey(k => k + 1);
      return undefined;
    }
    let painter: OffThreadPainter;
    try {
      painter = createOffThreadPainter(canvas, () => setCanvasKey(k => k + 1), (at) => pacerRef.current?.drawn(at));
    } catch {
      return undefined; // not transferable after all: painted here
    }
    transferred.add(canvas);
    painterRef.current = painter;
    governorRef.current = createFrameGovernor({ levels: WORKER_LEVELS });
    governedModeRef.current = null;
    lineLayerRef.current = null;
    return () => {
      painter.destroy();
      painterRef.current = null;
      governorRef.current = createFrameGovernor();
      governedModeRef.current = null;
      lineLayerRef.current = null;
    };
  }, [canvasKey]);

  // Redraw on every live-store update, and whenever the container is resized.
  // A frame of the moving song waits for the end of the frame where a worker
  // paints it and the page keeps up (framePacer.ts); an idle frame is no frame rate.
  useEffect(() => {
    const pacer = createFramePacer(() => draw(!store.frame.idle), {
      now: () => performance.now(),
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (timer) => window.clearTimeout(timer),
    });
    pacerRef.current = pacer;
    const off = store.subscribe(() => {
      const now = performance.now();
      frameAtRef.current = now;
      const at = document.timeline?.currentTime; // the animation frame's own time, in step with the display
      const late = !store.frame.idle && !!painterRef.current?.ready && visibleRef.current && governorRef.current.level === 0 && document.visibilityState === 'visible';
      pacer.frame(typeof at === 'number' ? at : now, late, !store.frame.idle);
    });
    return () => {
      off();
      pacer.cancel();
      pacerRef.current = null;
    };
  }, [store, draw]);
  useEffect(() => { draw(false); }, [draw, bounds.width, bounds.height, visible, view, noteNames, songKey, lang]);
  // A profile picture that arrives while nothing moves (paused) shows at once
  useEffect(() => onAvatarReady(() => draw(false)), [draw]);

  // --- Gap drag handlers (host only) ---
  // Dragging the cursor right = cursor should be further along in the line,
  // which means lyrics should start LATER in audio time, i.e. gap must DECREASE.
  //   tick = (bpm/60) * (sec - gap/1000)  →  dGap_ms = -(dTicks * 60000 / bpm)
  // On the moving band it is the notes that are dragged, the cursor stands:
  // they go where the finger goes, so right = later = the gap INCREASES, by
  // the time the dragged pixels stand for. No snapping to lines there.
  const lineDurationMs = () => geomRef.current?.geom.lineDurationMs ?? 0;
  const dragSign = () => (viewRef.current === "lines" ? -1 : 1);

  const handleGapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canDragGap) return;
    justDraggedRef.current = false; // (a finger's drag ends without a click: the next tap is one)
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragState({ startX: e.clientX, startGap: currentGap(), rectWidth: rect.width, currentDx: 0 });
  };

  const handleGapPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = dragRef.current;
    if (!ds) return;
    const dxPx = e.clientX - ds.startX;
    // Convert pixels → ticks → ms. Drag right = cursor moves right = gap decreases.
    const dGapMs = dragSign() * (dxPx / ds.rectWidth) * lineDurationMs();
    setGap?.(clampGap(ds.startGap + dGapMs)); // (a drag starts only with setGap: canDragGap)
    setDragState({ ...ds, currentDx: dxPx });
  };

  const handleGapPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = dragRef.current;
    if (!ds) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const dxPx = e.clientX - ds.startX;
    // Ignore taps — require at least 4px of movement to count as a drag.
    if (Math.abs(dxPx) < 4) {
      setGap?.(ds.startGap);
      setDragState(null);
      return;
    }
    justDraggedRef.current = true;
    const dxFractionOfLine = dxPx / ds.rectWidth;
    // Snap: if dragged more than 33% of line width, snap to whole-line jumps.
    const finalGap = Math.abs(dxFractionOfLine) > 0.33 && viewRef.current === "lines"
      ? clampGap(ds.startGap - Math.round(dxFractionOfLine) * lineDurationMs())
      : clampGap(ds.startGap + dragSign() * dxFractionOfLine * lineDurationMs());
    setGap?.(finalGap);
    setDragState(null);
  };

  // Visual indicator when past snap threshold
  const dragDxFraction = dragState ? dragState.currentDx / dragState.rectWidth : 0;
  const snapLines = Math.abs(dragDxFraction) > 0.33 && view === "lines" ? Math.round(dragDxFraction) : 0;

  return (
    // Between sections it is transparent rather than gone: its place stays, so
    // the scores above it and the rest of the stage do not move (the painting
    // stops meanwhile, see draw), and a click there still pauses and resumes
    <div
      ref={measureRef}
      dir="ltr" // (time runs to the right in every language)
      className="w-full mx-auto relative overflow-hidden"
      style={visible ? undefined : { opacity: 0 }}
      aria-hidden={visible ? undefined : true}
    >
      {/* The canvas paints HEIGHT logical pixels; on a big screen the words' view
          is shown larger (highwayHeight), and on very short viewports (phones in
          landscape) the highway is slightly flattened rather than cut off, so the lowest and highest rows always stay visible. On the watch
          page the stage is a box on the page: --stage-45 is 45 % of its height
          (index.css .watch-box) */}
      <canvas
        key={canvasKey}
        ref={canvasRef}
        style={{
          display: 'block', width: '100%', height: highwayHeight(view),
          ...(canDragGap ? { cursor: dragState ? 'grabbing' : 'grab', touchAction: 'none' } : {}),
        }}
        onClick={onClick ? handleClick : undefined}
        onPointerDown={canDragGap ? handleGapPointerDown : undefined}
        onPointerMove={dragState ? handleGapPointerMove : undefined}
        onPointerUp={dragState ? handleGapPointerUp : undefined}
        onPointerCancel={dragState ? handleGapPointerUp : undefined}
      />

      {/* Drag-mode idle indicator — arrows + hint visible before dragging starts */}
      {canDragGap && !dragState && (
        <>
          <div className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none text-neon-purple/60 animate-pulse">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </div>
          <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-neon-purple/60 animate-pulse">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </div>
          <div className="absolute bottom-1 left-1/2 -translate-x-1/2 pointer-events-none px-2 py-0.5 rounded bg-black/50 text-neon-purple/70 text-xs">
            ← {t('gap.dragToFix')} →
          </div>
        </>
      )}

      {/* Gap drag snap indicator — shows prev/next line arrows when past threshold */}
      {dragState && snapLines !== 0 && (
        <div
          className={`absolute top-1/2 -translate-y-1/2 pointer-events-none px-3 py-2 rounded-lg bg-neon-purple/80 text-white font-bold text-sm shadow-lg ${
            snapLines > 0 ? 'right-4' : 'left-4'
          }`}
        >
          {snapLines > 0 ? '→ ' : '← '}
          {Math.abs(snapLines) === 1
            ? (snapLines > 0 ? t('gap.nextLine') : t('gap.prevLine'))
            : `${Math.abs(snapLines)} ${t('gap.lines')}`}
        </div>
      )}
      {/* Gap drag hint — small label while dragging */}
      {dragState && (
        <div className="absolute top-1 left-1/2 -translate-x-1/2 pointer-events-none px-2 py-1 rounded bg-black/70 text-neon-purple text-xs font-mono">
          {t('gap.dragToFix')}: {Math.floor(currentGap())} {t('gap.ms')}
        </div>
      )}
    </div>
  );
};

export default MusicBars;
