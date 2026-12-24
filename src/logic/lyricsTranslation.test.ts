import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LyricElement, LyricLine } from './LyricsParser';
import { AGAIN_MS, followTranslation, RETRY_MS, translatable, translationOf, wordsKey } from './lyricsTranslation';
import { forgetHomePasses, rememberHomePass } from './sites';

const line = (...syllables: string[]): LyricLine => syllables.map((syllable, i) => ({ isBreak: false, start: i, length: 1, tone: 0, syllable, isSpecial: false }) as unknown as LyricElement);

describe('translatable', () => {
  it('is a song in another language than the one wanted', () => {
    expect(translatable('en', 'de')).toBe(true);
    expect(translatable('en', 'en')).toBe(false);
    expect(translatable('zh', 'zh-TW')).toBe(false);
    expect(translatable('yue', 'zh-TW')).toBe(true);
  });
  it('is no song without a language, or where there is no translator', () => {
    expect(translatable(undefined, 'de')).toBe(false);
    expect(translatable(null, 'de')).toBe(false);
    expect(translatable('en', undefined)).toBe(false);
  });
});

describe('the language wanted', () => {
  const store = new Map<string, string>();
  // (the module keeps what it read: a page of its own each time)
  const page = async (kept: string | null) => {
    vi.resetModules(); store.clear();
    if (kept !== null) store.set('singspree_lyrics_translation', kept);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
    vi.doMock('i18next', () => ({ default: { resolvedLanguage: 'fr' } }));
    return import('./lyricsTranslation');
  };
  afterEach(() => { vi.doUnmock('i18next'); vi.unstubAllGlobals(); });

  it('is none until one is picked, and is kept, whatever the page is in', async () => {
    const m = await page(null);
    expect(m.loadTranslationLang()).toBe(null);
    m.storeTranslationLang('de');
    expect([m.loadTranslationLang(), store.get('singspree_lyrics_translation')]).toEqual(['de', 'de']);
    m.storeTranslationLang(null);
    expect([m.loadTranslationLang(), store.get('singspree_lyrics_translation')]).toEqual([null, undefined]);
  });
  it('is the one kept', async () => { expect((await page('zh-TW')).loadTranslationLang()).toBe('zh-TW'); });
  it("is the page's for who switched it on while it was a switch", async () => { expect((await page('1')).loadTranslationLang()).toBe('fr'); });
});

// (the same cases as the backend's lyricsTranslations.test.ts)
describe('wordsKey', () => {
  it('knows a line by its words', () => {
    expect(wordsKey('I’m… (Not) sure—à 99 ')).toBe('i m not sure à 99');
    expect(wordsKey('晴 天、雨')).toBe('晴 天 雨');
  });
});

describe('translationOf', () => {
  const translation = { lang: 'de', lines: new Map([['hello world', 'Hallo Welt'], ['oh oh', '']]) };
  it('finds a line by its syllables, held notes left out', () => {
    expect(translationOf(translation, line('Hel', 'lo~ ', '~', ' World!'))).toBe('Hallo Welt');
  });
  it('is empty for a line that has none, or has not come', () => {
    expect(translationOf(translation, line('oh ', 'oh'))).toBe('');
    expect(translationOf(translation, line('constructor'))).toBe('');
  });
});

describe('followTranslation', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); forgetHomePasses(); });
  const answers = (...list: (object | number | Error)[]) => {
    const asked: string[] = [];
    const fetcher = (async (url: string) => {
      asked.push(url);
      const next = list.length > 1 ? list.shift() : list[0];
      if (next instanceof Error) throw next;
      return typeof next === 'number' ? new Response('{}', { status: next }) : new Response(JSON.stringify(next));
    }) as unknown as typeof fetch;
    return { asked, fetcher };
  };
  const follow = (fetcher: typeof fetch, at = 0) => {
    const got: [Record<string, string>, boolean][] = [], away: boolean[] = [];
    const stop = followTranslation('s1', 'de', { line: () => at, onLines: (lines, done) => got.push([Object.fromEntries(lines), done]), onAway: forGood => away.push(forGood), fetcher });
    return { got, away, stop };
  };

  it('asks again until all of it is there, for the line the song is at', async () => {
    rememberHomePass('s1', 'p.a-ss');
    const { asked, fetcher } = answers({ success: true, done: false, lines: {} }, { success: true, done: false, lines: { a: 'A' } }, { success: true, done: true, lines: { a: 'A', b: 'B' } });
    const { got, away } = follow(fetcher, 12);
    await vi.advanceTimersByTimeAsync(AGAIN_MS * 10);
    expect(asked).toHaveLength(3);
    expect(asked[0]).toMatch(/\/stems\/s1\/translation\/de\?line=12&pass=p\.a-ss$/);
    expect(got).toEqual([[{}, false], [{ a: 'A' }, false], [{ a: 'A', b: 'B' }, true]]);
    expect(away).toEqual([]);
  });

  it('tells nothing while nothing new has come', async () => {
    const { fetcher } = answers({ success: true, done: false, lines: { a: 'A' } });
    const { got, stop } = follow(fetcher);
    await vi.advanceTimersByTimeAsync(AGAIN_MS * 5);
    expect(got).toHaveLength(1);
    stop();
  });

  it('tries a failure again, less and less often, and goes on from there', async () => {
    const { asked, fetcher } = answers(503, new Error('offline'), { success: true, done: true, lines: { a: 'A' } });
    const { got, away } = follow(fetcher);
    await vi.advanceTimersByTimeAsync(RETRY_MS[0] - 100);
    expect(asked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(RETRY_MS[1] + 200);
    expect(asked).toHaveLength(3);
    expect(away).toEqual([false, false]);
    expect(got).toEqual([[{ a: 'A' }, true]]);
  });

  it('gives up in the end, and at once where asking again changes nothing', async () => {
    const down = answers(503), gone = answers(404);
    const a = follow(down.fetcher), b = follow(gone.fetcher);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(down.asked).toHaveLength(RETRY_MS.length + 1);
    expect(a.away.at(-1)).toBe(true);
    expect(gone.asked).toHaveLength(1);
    expect(b.away).toEqual([true]);
  });

  it('stops when told to', async () => {
    const { asked, fetcher } = answers({ success: true, done: false, lines: {} });
    const { stop } = follow(fetcher);
    await vi.advanceTimersByTimeAsync(10);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toHaveLength(1);
  });
});
