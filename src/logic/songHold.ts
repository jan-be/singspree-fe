/**
 * The song waits while a voice comment plays (components/VoicePlayer.tsx):
 * the player says when one starts and when it is over, and the page that
 * plays the song (PartyPage) pauses it and lets it go on. Pages without a
 * song (the admin's inbox) have nobody listening here, and nothing happens.
 */

type Listener = (hold: boolean) => void;

let listener: Listener | null = null;
let held = false;

/** The page with the song: `fn(true)` when it should wait, `fn(false)` when it may go on. Returns the way to stop listening. */
export function onSongHold(fn: Listener) {
  listener = fn;
  return () => {
    if (listener !== fn) return;
    listener = null;
    held = false;
  };
}

/** A voice comment started (true) or is over (false). Saying the same twice is said once. */
export function holdSong(hold: boolean) {
  if (hold === held) return;
  held = hold;
  listener?.(hold);
}

/** Whether a voice comment holds the song right now */
export const songHeld = () => held;
