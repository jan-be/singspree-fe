/**
 * Whether the host's page keeps up with its frames, for the server (party:pace).
 *
 * The server hands the big screen each note as it is scored, up to 100 messages
 * a second instead of 20. A message is a task on the main thread, and on a page
 * that is already starved they only queue there: on an emulated stick with eight
 * singers (10 frames a second) the median stayed, and the worst notes came twice
 * as late, with frames waiting behind the messages. So a page under SLOW_FPS for
 * SLOW_SECONDS in a row asks for the 50 ms flush, and asks back at OK_FPS.
 *
 * Counted per second like the frame governor, for the same reason: a starved
 * page shows bursts of quick frames between stalls, so the count says it and
 * the median interval does not. The governor's own levels are no use here: they
 * step down at 40 frames a second to save pixels, where a real stick (40-50) is
 * fine with the messages.
 *
 * The short way for the notes (noteLink.ts) waits for more: that the page has
 * been seen to keep up (`onSteady`). Its connections would open as a song
 * starts, when a weak page has the most to do.
 *
 * Each second's count also goes to the server with the next video:time, which
 * keeps them with the play (song_playtime's frames): how fast the hosts' pages
 * run, and whether a fuller party slows them. Only seconds in which the song
 * played in a tab that shows: a still picture is quick to draw, and a hidden
 * tab's loop runs on a timer.
 */
const SLOW_FPS = 30;
const OK_FPS = 40;
const SLOW_SECONDS = 3;
const OK_SECONDS = 5;
const STEADY_SECONDS = 2;
const STALL_MS = 2500; // a gap this long is a stopped song or a tab asleep, not a frame rate

export interface PageSpeed {
  /** the page asks for the flush now */
  readonly slow: boolean;
  /** frames a second, as last counted (null: not yet) */
  readonly fps: number | null;
  /** the last second the server is to hear of and has not yet; null: none */
  readonly untold: number | null;
  /** the server has it */
  told(): void;
  /** once per animation frame; `playing`: the song plays, in a tab that shows */
  frame(now: number, playing?: boolean): void;
}

/**
 * `onChange`: the page went from keeping up to not, or back.
 * `onSteady`: once, the first time it holds OK_FPS for STEADY_SECONDS.
 */
export function createPageSpeed(onChange: (slow: boolean) => void, onSteady: () => void = () => {}): PageSpeed {
  let slow = false;
  let steady: number | null = 0; // seconds in a row at OK_FPS; null: seen to hold it
  let windowStart: number | null = null;
  let frames = 0;
  let run = 0; // seconds in a row on the other side of the line
  let counted: number | null = null;
  let untold: number | null = null;
  let playedAll = true; // the song played in every frame of this second

  return {
    get slow() { return slow; },
    get fps() { return counted; },
    get untold() { return untold; },
    told() { untold = null; },
    frame(now, playing = true) {
      if (!playing) playedAll = false;
      if (windowStart === null) { windowStart = now; return; }
      frames++;
      const elapsed = now - windowStart;
      if (elapsed < 1000) return;
      const fps = counted = (frames * 1000) / elapsed;
      windowStart = now;
      frames = 0;
      if (playedAll && elapsed <= STALL_MS) untold = Math.round(fps);
      playedAll = playing;
      if (elapsed > STALL_MS) { run = 0; if (steady) steady = 0; return; }
      if (steady !== null) {
        steady = fps >= OK_FPS ? steady + 1 : 0;
        if (steady >= STEADY_SECONDS) { steady = null; onSteady(); }
      }
      run = (slow ? fps >= OK_FPS : fps < SLOW_FPS) ? run + 1 : 0;
      if (run < (slow ? OK_SECONDS : SLOW_SECONDS)) return;
      run = 0;
      slow = !slow;
      onChange(slow);
    },
  };
}
