import { describe, it, expect } from 'vitest';
import {
  SCROLL_SECONDS, SCROLL_MIN_SPEED, LYRICS_MIN_SPEED, PITCH_GLIDE_SEC,
  scrollSpeed, noteLabels, scrollTrack, notesBetween, nextNote, toneSpan, pitchCentre, followCentre, trackGrace, intervalsBetween, labelLayout,
} from './highwayScroll';
import type { LyricElement, LyricLine } from './LyricsParser';

const brk = (start: number): LyricElement => ({ isBreak: true, start, length: 0, tone: 0, syllable: '', isSpecial: false });
const note = (start: number, length: number, tone = 0, syllable = 'la '): LyricElement =>
  ({ isBreak: false, isSpecial: false, isRap: false, isFreestyle: false, start, length, tone, syllable });
const line = (...notes: LyricElement[]): LyricLine => [brk(notes[0]?.start ?? 0), ...notes];

describe('scrollSpeed', () => {
  it('shows the same seconds of song on any wide screen', () => {
    expect(scrollSpeed(1100, 'scroll')).toBe(1100 / SCROLL_SECONDS);
    expect(scrollSpeed(1920, 'lyrics')).toBe(1920 / SCROLL_SECONDS);
  });

  it('never goes below a least speed, a higher one with the words on the notes', () => {
    expect(scrollSpeed(390, 'scroll')).toBe(SCROLL_MIN_SPEED);
    expect(scrollSpeed(390, 'lyrics')).toBe(LYRICS_MIN_SPEED);
  });
});

describe('noteLabels', () => {
  const texts = (...syllables: string[]) => noteLabels(syllables).map(l => l.text);

  it('trims the syllables, whichever side the chart puts its spaces', () => {
    expect(texts('You ', 'and ', 'me')).toEqual(['You', 'and', 'me']);
    expect(texts('You', ' and', ' me')).toEqual(['You', 'and', 'me']);
  });

  it('hyphenates a word split over notes', () => {
    expect(texts('beau', 'ti', 'ful ', 'day')).toEqual(['beau-', 'ti-', 'ful', 'day']);
    expect(noteLabels(['beau', 'ti', 'ful ']).map(l => l.join)).toEqual([true, true, false]);
  });

  it('gives a held note no word, and looks past it for the rest of the word', () => {
    expect(texts('lo', '~', 've ', 'you')).toEqual(['lo-', '', 've', 'you']);
    expect(texts('oh', '~ ', 'yes')).toEqual(['oh', '', 'yes']); // the held note ends the word
    expect(texts('oh~', ' yes')).toEqual(['oh', 'yes']);
  });

  it('does not hyphenate after punctuation or at the end of the line', () => {
    expect(texts('no,', 'no')).toEqual(['no,', 'no']);
    expect(texts('la')).toEqual(['la']);
  });

  it('leaves scripts without spaces alone', () => {
    expect(texts('晴', '天')).toEqual(['晴', '天']);
    expect(texts('사', '랑')).toEqual(['사', '랑']);
  });
});

describe('scrollTrack', () => {
  const lines = [line(note(10, 4, 5, 'Hel'), note(14, 4, 7, 'lo ')), [brk(30)], line(note(40, 10, 3, 'you'))];

  it('lists the notes of every line, without the breaks', () => {
    const track = scrollTrack(lines);
    expect(track.notes.map(n => n.start)).toEqual([10, 14, 40]);
    expect(track.labels).toEqual(['Hel-', 'lo', 'you']);
    expect(track.joins).toEqual([true, false, false]);
    expect(track.ends).toEqual([14, 18, 50]);
  });

  it('is made once per chart', () => {
    expect(scrollTrack(lines)).toBe(scrollTrack(lines));
  });

  it('does not join a word across two lines', () => {
    expect(scrollTrack([line(note(0, 2, 0, 'a')), line(note(4, 2, 0, 'b'))]).labels).toEqual(['a', 'b']);
  });
});

describe('notesBetween, nextNote', () => {
  const track = scrollTrack([line(note(10, 4), note(14, 4), note(20, 10)), line(note(40, 5))]);

  it('finds the notes sounding in a stretch', () => {
    expect(notesBetween(track, 0, 100)).toEqual([0, 4]);
    expect(notesBetween(track, 15, 21)).toEqual([1, 3]);
    expect(notesBetween(track, 31, 39)).toEqual([3, 3]); // a rest
    expect(notesBetween(track, 100, 200)).toEqual([4, 4]);
  });

  it('counts a note in while any of it is in the stretch, and out once it ended', () => {
    expect(notesBetween(track, 13.9, 14)).toEqual([0, 1]);
    expect(notesBetween(track, 14, 14.1)).toEqual([1, 2]);
  });

  it('finds a long note behind shorter ones that start after it', () => {
    const overlapping = scrollTrack([line(note(0, 50), note(10, 2), note(20, 2))]);
    expect(notesBetween(overlapping, 30, 40)[0]).toBe(0);
  });

  it('finds the next note to start', () => {
    expect(nextNote(track, 0)).toBe(0);
    expect(nextNote(track, 14)).toBe(1);
    expect(nextNote(track, 14.5)).toBe(2);
    expect(nextNote(track, 41)).toBe(4);
  });
});

describe('toneSpan', () => {
  const track = scrollTrack([line(note(0, 2, 5), note(2, 2, 9), note(4, 2, 2))]);

  it('gives the lowest and highest tone, or null for no notes', () => {
    expect(toneSpan(track, 0, 3)).toEqual([2, 9]);
    expect(toneSpan(track, 0, 2)).toEqual([5, 9]);
    expect(toneSpan(track, 1, 1)).toBeNull();
  });

  it('widens a span given', () => {
    expect(toneSpan(track, 0, 1, [6, 7])).toEqual([5, 7]);
    expect(toneSpan(track, 1, 1, [6, 7])).toEqual([6, 7]);
  });
});

describe('pitchCentre', () => {
  const band = { half: 12, above: 2, below: 2 }; // 24 semitones, so 20 for the notes

  it('starts with its notes in the middle', () => {
    expect(pitchCentre(null, [4, 10], [4, 10], band)).toBe(7);
  });

  it('stays where it is while everything in sight fits', () => {
    expect(pitchCentre(7, [0, 14], [0, 14], band)).toBe(7);
    expect(pitchCentre(7, [-3, 17], null, band)).toBe(7); // just
  });

  it('goes the shortest way to where everything fits', () => {
    expect(pitchCentre(7, [5, 20], null, band)).toBe(10); // up: 20 + 2 - 12
    expect(pitchCentre(7, [-8, 6], null, band)).toBe(2); // down: -8 - 2 + 12
  });

  it('keeps to the notes at the cursor when all in sight is too much', () => {
    expect(pitchCentre(0, [0, 30], [0, 6], band)).toBe(0);
    expect(pitchCentre(0, [0, 30], [24, 30], band)).toBe(20);
  });

  it('centres on the notes at the cursor when even those are too much', () => {
    expect(pitchCentre(0, [0, 30], [0, 30], band)).toBe(15);
  });

  it('keeps its place through a rest, and has none before the first notes', () => {
    expect(pitchCentre(7, null, null, band)).toBe(7);
    expect(pitchCentre(null, null, null, band)).toBeNull();
  });

  it('leaves the room asked for above the highest note', () => {
    expect(pitchCentre(null, [0, 10], null, { half: 12, above: 4, below: 2 })).toBe(6); // 5, moved up by half the difference
    expect(pitchCentre(0, [0, 9], null, { half: 12, above: 4, below: 2 })).toBe(1);
  });
});

describe('followCentre', () => {
  it('is there at once the first time, and after a jump in the song', () => {
    expect(followCentre(null, 5, 10)).toEqual({ centre: 5, sec: 10 });
    expect(followCentre({ centre: 0, sec: 10 }, 5, 40)).toEqual({ centre: 5, sec: 40 });
    expect(followCentre({ centre: 0, sec: 10 }, 5, 3)).toEqual({ centre: 5, sec: 3 });
  });

  it('glides there by the song\'s time', () => {
    const after = followCentre({ centre: 0, sec: 10 }, 10, 10 + PITCH_GLIDE_SEC);
    expect(after.centre).toBeCloseTo(10 * (1 - 1 / Math.E), 6);
    expect(followCentre(after, 10, after.sec + 1).centre).toBeGreaterThan(9);
  });

  it('holds still while the song is paused', () => {
    expect(followCentre({ centre: 0, sec: 10 }, 10, 10).centre).toBe(0);
  });

  it('arrives', () => {
    expect(followCentre({ centre: 9.99, sec: 10 }, 10, 10.01).centre).toBe(10);
  });
});

describe('trackGrace, intervalsBetween', () => {
  const track = scrollTrack([line(note(10, 10)), line(note(100, 10)), line(note(200, 10))]);

  it('keeps the grace window of the whole song on the track', () => {
    const grace = trackGrace(track, 5);
    expect(grace).toEqual([[5, 25], [95, 115], [195, 215]]);
    expect(trackGrace(track, 5)).toBe(grace);
    expect(trackGrace(track, 6)).not.toBe(grace);
  });

  it('cuts out the stretch in sight', () => {
    const grace = trackGrace(track, 5);
    expect(intervalsBetween(grace, 0, 300)).toEqual(grace);
    expect(intervalsBetween(grace, 26, 94)).toEqual([]);
    expect(intervalsBetween(grace, 25, 95)).toEqual([[5, 25], [95, 115]]);
    expect(intervalsBetween(grace, 110, 120)).toEqual([[95, 115]]);
  });
});

describe('labelLayout', () => {
  const width = (text: string) => text.length * 10;
  const placed = (lines: LyricLine[], pxPerTick: number) => {
    const track = scrollTrack(lines);
    const at = labelLayout(track, width, pxPerTick, { word: 6, join: 1 });
    return track.notes.map((n, i) => {
      const label = at.tight[i] ? track.labels[i].slice(0, -1) : track.labels[i];
      return { label, from: n.start * pxPerTick + at.offsets[i], offset: at.offsets[i], row: at.rows[i], two: at.two[i], tone: at.tones[i] };
    }).filter(w => w.label);
  };
  /** No word over another in the same row. */
  const clear = (words: ReturnType<typeof placed>) => {
    for (const row of [0, 1]) {
      const own = words.filter(w => w.row === row);
      for (let i = 1; i < own.length; i++) expect(own[i].from).toBeGreaterThanOrEqual(own[i - 1].from + width(own[i - 1].label) - 0.01);
    }
  };
  /** `n` words of four letters, one every two ticks, tones up and down */
  const rap = (n: number) => line(...Array.from({ length: n }, (_, i) => note(i * 2, 2, i % 5, 'word ')));

  it('starts every word with its note where there is room, over its own bar', () => {
    const words = placed([line(note(0, 10, 1, 'one '), note(10, 10, 4, 'two '), note(20, 10, 2, 'six '))], 10);
    expect(words.map(w => w.offset)).toEqual([0, 0, 0]);
    expect(words.map(w => w.two)).toEqual([0, 0, 0]);
    expect(words.map(w => w.tone)).toEqual([1, 4, 2]);
  });

  it('sets a slightly crowded run around its notes, in one row', () => {
    const words = placed([line(note(0, 1, 0, 'aa '), note(2, 1, 0, 'bb '), note(4, 1, 0, 'cc '))], 10);
    expect(words[0].offset).toBeLessThan(0);
    expect(words[1].offset).toBeCloseTo(0, 3);
    expect(words[2].offset).toBeCloseTo(-words[0].offset, 3);
    expect(words.every(w => w.row === 0)).toBe(true);
    clear(words);
  });

  it('keeps the words of a long rap by their notes, in two straight rows', () => {
    const words = placed([rap(400)], 13); // 46 px a word, 26 px a note: one row would end up 4,000 px off
    expect(Math.max(...words.map(w => Math.abs(w.offset)))).toBeLessThan(80);
    expect(new Set(words.map(w => w.row)).size).toBe(2);
    // (a word at either end may stand free, on its own bar)
    expect(words.filter(w => !w.two).length).toBeLessThan(4);
    expect(new Set(words.filter(w => w.two).map(w => w.tone))).toEqual(new Set([4]));
    clear(words);
  });

  it('keeps a word split over notes in one row, with no hyphen where it goes on right behind', () => {
    const words = placed([line(...Array.from({ length: 60 }, (_, i) => note(i, 1, 0, i % 3 === 2 ? 'ful ' : i % 3 ? 'ti' : 'beau')))], 14);
    for (let i = 0; i < words.length; i += 3) {
      expect(new Set(words.slice(i, i + 3).map(w => w.row)).size).toBe(1);
      expect(words[i].label).toBe('beau');
    }
    clear(words);
    expect(placed([line(note(0, 9, 0, 'beau'), note(9, 9, 0, 'ty'))], 10).map(w => w.label)).toEqual(['beau-', 'ty']);
  });

  it('leaves the words after a rap where their notes are', () => {
    const words = placed([rap(40), line(note(200, 10, 7, 'cc '))], 13);
    expect(words.at(-1)).toMatchObject({ offset: 0, row: 0, two: 0, tone: 7 });
  });

  it('gives a held note no place to keep', () => {
    const words = placed([line(note(0, 2, 0, 'so'), note(2, 8, 0, '~ '), note(10, 2, 0, 'long'))], 10);
    expect(words.map(w => w.offset)).toEqual([0, 0]);
  });
});
