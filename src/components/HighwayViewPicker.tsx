import React, { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { HIGHWAY_VIEWS, storeHighwayView, useHighwayView, type HighwayView } from "../logic/highwayView";
import { storeNoteNames, useNoteNames } from "../logic/noteNames";

/**
 * How this screen shows the note highway (highwayView.ts), in the party's
 * settings menu: a row there (HighwayViewRow) that opens this panel in the
 * menu's place, three cards to pick from, each a small moving picture of its
 * way, since "line by line" against "scrolling" is seen in a second and hard
 * to put into a label. All three play the same four-note tune in step, so
 * what differs between them is the way and nothing else:
 *
 *   lines   the tune's notes stand, the marker runs through them, then the
 *           next line's notes take their place; the words in a line below
 *   scroll  the marker stands, the notes run past it; the words still below
 *   lyrics  as scroll, the words on the notes and none below
 *
 * A panel of its own and not three cards in the menu: the menu is as narrow
 * as a phone leaves it (15rem) and as tall as a TV's 540 px leave it, and a
 * picture a third of that width says nothing. Here each is a strip as wide as
 * the panel, the shape of the highway itself.
 *
 * The pictures are small canvases drawn from here, 30 times a second while
 * the panel is open (and one still frame for whoever asked for less motion).
 */

// A card's picture in CSS pixels, as drawn (the card scales it to its width)
const W = 216;
const H = 48;
const BAR = 5; // a note's bar
const LINE_SEC = 2.4; // a line of the tune, its rest included
const EDGE = 12; // line by line: the room left and right of a line's notes
const SPEED = 64; // moving: px a second
const MARKER = 0.25; // moving: where the marker stands, as the highway's (highwayScroll.ts)
// The tune: two lines that take turns. Notes as [start s, length s, height 0–5]
const TUNE: { words: string[]; notes: [start: number, length: number, tone: number][] }[] = [
  { words: ["la", "la", "la", "la"], notes: [[0.15, 0.42, 1], [0.65, 0.42, 3], [1.15, 0.38, 4.5], [1.6, 0.5, 2]] },
  { words: ["oh", "oh", "oh", "oh"], notes: [[0.15, 0.42, 4], [0.65, 0.42, 2.5], [1.15, 0.38, 0.5], [1.6, 0.5, 2]] },
];
const NOTE = "#b44aff";
const NOTE_NOW = "#39ff14";
const SUNG = "#00e5ff";
const AHEAD = "rgba(236,232,255,0.6)";
const WORD_FONT = "bold 9px sans-serif";

const lineAt = (n: number) => TUNE[((n % TUNE.length) + TUNE.length) % TUNE.length];

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
  const r = BAR / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + BAR, r);
  ctx.arcTo(x + w, y + BAR, x, y + BAR, r);
  ctx.arcTo(x, y + BAR, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}

/** One frame of a card's picture at `t` seconds of the tune. */
function drawDemo(ctx: CanvasRenderingContext2D, view: HighwayView, t: number) {
  ctx.clearRect(0, 0, W, H);
  const onNotes = view === "lyrics";
  // The notes' band: all of the picture with the words on them, else what the line of words below leaves
  const top = onNotes ? 15 : 5;
  const bottom = onNotes ? 43 : 29;
  const yOf = (tone: number) => bottom - BAR - (tone / 5) * (bottom - BAR - top);
  const lineNo = Math.floor(t / LINE_SEC);

  // Where each note in sight is, and where the marker: [x, width, tone, start s, word]
  const shown: [x: number, w: number, tone: number, start: number, word: string][] = [];
  let marker: number;
  if (view === "lines") {
    const scale = (W - 2 * EDGE) / LINE_SEC;
    marker = EDGE + (t - lineNo * LINE_SEC) * scale;
    const line = lineAt(lineNo);
    line.notes.forEach(([start, length, tone], i) => shown.push([EDGE + start * scale, length * scale, tone, lineNo * LINE_SEC + start, line.words[i]]));
  } else {
    marker = W * MARKER;
    for (let n = lineNo - 1; n <= lineNo + 2; n++) {
      const line = lineAt(n);
      line.notes.forEach(([start, length, tone], i) => {
        const at = n * LINE_SEC + start;
        shown.push([marker + (at - t) * SPEED, length * SPEED, tone, at, line.words[i]]);
      });
    }
  }

  // Notes: dim ahead of the marker, bright behind it, the one under it lit
  ctx.fillStyle = NOTE;
  ctx.globalAlpha = 0.34;
  for (const [x, w, tone] of shown) bar(ctx, x, yOf(tone), w);
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, marker, H);
  ctx.clip();
  for (const [x, w, tone] of shown) {
    if (x >= marker) continue;
    ctx.fillStyle = x + w > marker ? NOTE_NOW : NOTE;
    bar(ctx, x, yOf(tone), w);
  }
  ctx.restore();

  // Words: on their notes, or the line sung now below them
  ctx.font = WORD_FONT;
  ctx.textBaseline = "alphabetic";
  if (onNotes) {
    ctx.textAlign = "left";
    for (const [x, , tone, start, word] of shown) {
      ctx.fillStyle = t >= start ? SUNG : AHEAD;
      ctx.fillText(word, x, yOf(tone) - 2.5);
    }
  } else {
    ctx.textAlign = "center";
    const line = lineAt(lineNo);
    line.words.forEach((word, i) => {
      ctx.fillStyle = t >= lineNo * LINE_SEC + line.notes[i][0] ? SUNG : AHEAD;
      ctx.fillText(word, W / 2 + (i - (line.words.length - 1) / 2) * 20, H - 5);
    });
  }

  // The marker
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  if (onNotes) ctx.fillRect(marker - 0.75, 3, 1.5, H - 6);
  else ctx.fillRect(marker - 0.75, top - 3, 1.5, bottom - top + 6);

  // A moving band fades out at its sides, as the highway's does
  if (view !== "lines") {
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    for (const [from, to] of [[0, 18], [W, W - 18]]) {
      const g = ctx.createLinearGradient(from, 0, to, 0);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(Math.min(from, to), 0, 18, onNotes ? H : bottom + 4);
    }
    ctx.restore();
  }
}

const ViewIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <line x1="3" y1="16" x2="8" y2="16" />
    <line x1="10" y1="9" x2="15" y2="9" />
    <line x1="17" y1="13" x2="21" y2="13" />
  </svg>
);

export const Chevron = ({ back = false }: { back?: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-shrink-0 opacity-60 rtl:-scale-x-100">
    <polyline points={back ? "15 6 9 12 15 18" : "9 6 15 12 9 18"} />
  </svg>
);

/**
 * The settings menu's row: what the highway shows now, and the way to the panel.
 * (The view's name takes the room the menu has and no more: it must not widen a menu that just fits a phone.)
 */
export const HighwayViewRow = ({ onOpen }: { onOpen: () => void }) => {
  const { t } = useTranslation();
  const view = useHighwayView();
  return (
    <button type="button" onClick={onOpen} aria-haspopup="true" data-highway-view={view} className="menu-item">
      <ViewIcon />
      <span>{t("bottom.highwayView")}</span>
      <span className="flex-1 w-0 min-w-0 truncate text-right text-xs text-white/50">{t(`bottom.highwayViews.${view}`)}</span>
      <Chevron />
    </button>
  );
};

/** The settings menu's switch for the notes' names (noteNames.ts), which any of the three ways can carry: on this screen, off unless asked for */
export const NoteNamesRow = () => {
  const { t } = useTranslation();
  const on = useNoteNames();
  return (
    <button
      type="button"
      onClick={() => storeNoteNames(!on)}
      title={t("bottom.noteNamesHint")}
      role="menuitemcheckbox"
      aria-checked={on}
      data-note-names={on ? "on" : "off"}
      className={`menu-item ${on ? "text-neon-green hover:text-neon-green" : ""}`}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {/* a note's bar, its name under it */}
        <line x1="4" y1="4" x2="20" y2="4" strokeWidth="3" />
        <path d="M7 21l5-12 5 12M9 17h6" />
      </svg>
      {t(on ? "bottom.noteNamesOn" : "bottom.noteNamesOff")}
    </button>
  );
};

/** The panel: the three ways, each with its moving picture. `onBack` (in the menu) leads back to the menu. */
const HighwayViewPicker = ({ onBack }: { onBack?: () => void }) => {
  const { t } = useTranslation();
  const view = useHighwayView();
  const id = useId();
  const canvases = useRef<Partial<Record<HighwayView, HTMLCanvasElement | null>>>({});

  useEffect(() => {
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const scale = Math.max(2, Math.min(3, Math.ceil(window.devicePixelRatio || 1)));
    const contexts = HIGHWAY_VIEWS.flatMap((v) => {
      const canvas = canvases.current[v];
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return [];
      canvas.width = W * scale;
      canvas.height = H * scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      return [{ v, ctx }];
    });
    const paint = (sec: number) => { for (const { v, ctx } of contexts) drawDemo(ctx, v, sec); };
    if (still) {
      paint(LINE_SEC + 1.3); // the second line, the marker in its third note
      return undefined;
    }
    const began = performance.now();
    let last = -Infinity;
    let frame = requestAnimationFrame(function tick(now) {
      frame = requestAnimationFrame(tick);
      if (now - last < 30) return; // 30 pictures a second are plenty at this size
      last = now;
      paint((now - began) / 1000);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div data-highway-views={view}>
      {onBack ? (
        <button type="button" onClick={onBack} id={`${id}-label`} className="menu-item">
          <Chevron back />
          {t("bottom.highwayView")}
        </button>
      ) : (
        <div id={`${id}-label`} className="flex items-center gap-2.5 px-3 py-2 text-sm text-white/85">
          <ViewIcon />
          {t("bottom.highwayView")}
        </div>
      )}
      <div role="radiogroup" aria-labelledby={`${id}-label`} className="mt-1 flex flex-col gap-1.5">
        {HIGHWAY_VIEWS.map((v) => {
          const on = v === view;
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={on}
              title={t(`bottom.highwayHint.${v}`)}
              onClick={() => storeHighwayView(v)}
              data-view={v}
              className={`block w-full p-1 pb-1.5 rounded-xl border text-center cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70 ${
                on ? "border-hot bg-white/10 text-white" : "border-white/10 bg-white/[0.04] text-white/65 hover:bg-white/10 hover:text-white"
              }`}
            >
              {/* (its width and height give it its shape at any card width; the effect sets them finer) */}
              <canvas
                ref={(el) => { canvases.current[v] = el; }}
                width={W * 2}
                height={H * 2}
                aria-hidden="true"
                className="block w-full h-auto rounded-lg bg-[#150f30]"
              />
              <span className="block mt-1 text-xs font-medium leading-tight">{t(`bottom.highwayViews.${v}`)}</span>
            </button>
          );
        })}
      </div>
      {/* (not on a short screen, a phone on its side: the three pictures are all it has room for) */}
      <p className="short:hidden mt-1.5 px-1.5 pb-0.5 text-xs text-white/45 leading-snug">{t(`bottom.highwayHint.${view}`)}</p>
    </div>
  );
};

export default HighwayViewPicker;
