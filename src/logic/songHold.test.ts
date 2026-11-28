import { afterEach, describe, expect, it } from 'vitest';
import { holdSong, onSongHold, songHeld } from './songHold';

describe('songHold', () => {
  let stop = () => {};
  afterEach(() => { holdSong(false); stop(); });

  it('tells the page when a voice comment starts and when it is over, each once', () => {
    const heard: boolean[] = [];
    stop = onSongHold(h => heard.push(h));
    holdSong(true);
    holdSong(true);
    holdSong(false);
    holdSong(false);
    expect(heard).toEqual([true, false]);
  });

  it('a page without a song hears nothing, and nothing breaks', () => {
    holdSong(true);
    expect(songHeld()).toBe(true);
    holdSong(false);
    expect(songHeld()).toBe(false);
  });

  it('a page that leaves takes its hold with it', () => {
    const heard: boolean[] = [];
    stop = onSongHold(h => heard.push(h));
    holdSong(true);
    stop();
    expect(songHeld()).toBe(false);
    holdSong(true); // the next page's comment
    expect(heard).toEqual([true]);
  });

  it('only the page that listens now can stop listening', () => {
    const first: boolean[] = [];
    const second: boolean[] = [];
    const stopFirst = onSongHold(h => first.push(h));
    stop = onSongHold(h => second.push(h));
    stopFirst();
    holdSong(true);
    expect([first, second]).toEqual([[], [true]]);
  });
});
