import { describe, test, expect } from 'vitest';
import { readTextFile } from './LyricsParser';
import { duetInScript, parseShown, scriptChoice, withScript, songNames } from './lyricsScripts';

const chart = (...syllables: string[]) => `#BPM:300\n#GAP:1000\n${syllables.map((s, i) => (s === '-' ? `- ${i * 4}` : `: ${i * 4} 3 2 ${s}`)).join('\n')}\nE`;

describe('scriptChoice', () => {
  const zh = { Hans: 'a', Hant: 'b' };

  test('Chinese readers get their own variant by default, others the romanised chart', () => {
    expect(scriptChoice(zh, { locale: 'zh' })).toEqual({ tag: 'Hans', on: true });
    expect(scriptChoice(zh, { locale: 'zh-TW' })).toEqual({ tag: 'Hant', on: true });
    expect(scriptChoice(zh, { locale: 'en' })).toEqual({ tag: 'Hans', on: false });
    expect(scriptChoice(zh, { locale: 'de', language: 'Cantonese' })).toEqual({ tag: 'Hant', on: false });
  });

  test('a script matching the UI language is on; an earlier choice wins either way', () => {
    expect(scriptChoice({ Jpan: 'x' }, { locale: 'ja' })).toEqual({ tag: 'Jpan', on: true });
    expect(scriptChoice({ Cyrl: 'x' }, { locale: 'en' })).toEqual({ tag: 'Cyrl', on: false });
    expect(scriptChoice({ Cyrl: 'x' }, { locale: 'en', saved: { Cyrl: true } }).on).toBe(true);
    expect(scriptChoice({ Jpan: 'x' }, { locale: 'ja', saved: { Jpan: false } }).on).toBe(false);
    expect(scriptChoice(zh, { locale: 'zh', saved: { Hani: false } }).on).toBe(false);
  });

  test('no scripts, nothing to offer', () => {
    expect(scriptChoice(undefined, { locale: 'zh' })).toEqual({ tag: null, on: false });
    expect(scriptChoice({}, { locale: 'zh' }).tag).toBe(null);
  });
});

describe('withScript', () => {
  test('the text comes from the script chart, everything else stays', async () => {
    const base = await readTextFile(chart('Qing ', 'tian', '-', 'gu~', 'shi'));
    const script = await readTextFile(chart('晴', '天', '-', '~', '事'));
    const ld = withScript(base, script);
    expect(ld.lyricLines.map(l => l.map(e => e.syllable).join(''))).toEqual(['晴天', '~事']);
    expect(ld.lyricRefs).toBe(base.lyricRefs);
    expect(ld.lyricLines[1][1]).toMatchObject({ start: 12, tone: 2, length: 3 });
    expect(base.lyricLines[1].map(e => e.syllable).join('')).toBe('gu~shi');
  });

  test('a chart that does not line up is not used', async () => {
    const base = await readTextFile(chart('Qing ', 'tian', '-', 'gu', 'shi'));
    expect(withScript(base, await readTextFile(chart('晴', '天', '故', '事')))).toBe(base);
  });
});

describe('duetInScript', () => {
  const words = (track: { lyricLines: { syllable: string }[][] } | null | undefined) => track?.lyricLines.map(l => l.map(e => e.syllable).join(''));
  // The twin: other lines than the main chart's, sung by two, at a tempo of its own
  const twin = ['#BPM:300', '#GAP:0', 'P1', ': 0 2 0 Qing ', ': 4 2 0 tian', '- 8', ': 10 2 0 la', 'P2', ': 20 2 0 gu', ': 24 2 0 shi', '- 28', ': 30 2 0 Qing ', ': 34 2 0 tian', 'E'].join('\n');

  test('each line has the text of the same syllables in the song, one the song does not have keeps its own', async () => {
    const base = await readTextFile(chart('Qing ', 'tian', '-', 'gu', 'shi'));
    const script = await readTextFile(chart('晴', '天', '-', '故', '事'));
    const duet = await readTextFile(twin);
    const shown = duetInScript(duet, base, script);
    expect(words(shown)).toEqual(['晴天', 'la']);
    expect(words(shown.p2)).toEqual(['故事', '晴天']);
    expect(shown.lyricRefs).toBe(duet.lyricRefs);
    expect(shown.p2?.lyricLines[0].at(-1)).toEqual({ ...duet.p2?.lyricLines[0].at(-1), syllable: '事' });
    expect(words(duet)).toEqual(['Qing tian', 'la']);
  });

  test('parseShown: the twin where one is given, in the script only when it is on', async () => {
    const roman = chart('Qing ', 'tian', '-', 'gu', 'shi'), scripts = { Hans: chart('晴', '天', '-', '故', '事') };
    expect(words(await parseShown(roman, scripts, { tag: 'Hans', on: true }, twin))).toEqual(['晴天', 'la']);
    expect(words(await parseShown(roman, scripts, { tag: 'Hans', on: false }, twin))).toEqual(['Qing tian', 'la']);
    expect(words(await parseShown(roman, scripts, { tag: 'Hans', on: true }, null))).toEqual(['晴天', '故事']);
  });
});

describe('songNames', () => {
  const qingTian = { artist: 'Jay Chou', title: 'Qing Tian', language: 'Mandarin',
    titles: { Hans: { title: '晴天' }, Hant: { title: '晴天' } } };

  test('in their own script for whoever reads the lyrics so, a name without a spelling stays as charted', () => {
    expect(songNames(qingTian, { locale: 'zh', saved: {} })).toEqual({ title: '晴天', artist: 'Jay Chou', lang: 'zh-Hans', roman: 'Jay Chou – Qing Tian' });
    expect(songNames(qingTian, { locale: 'en', saved: {} })).toEqual({ title: 'Qing Tian', artist: 'Jay Chou' });
    expect(songNames(qingTian, { locale: 'en', saved: { Hani: true } }).title).toBe('晴天');
  });

  test('songs without names in another script, and no song at all', () => {
    expect(songNames({ artist: 'A', title: 'T' }, { locale: 'zh', saved: {} })).toEqual({ title: 'T', artist: 'A' });
    expect(songNames(null, { locale: 'zh', saved: {} })).toEqual({ title: undefined, artist: undefined });
  });
});
