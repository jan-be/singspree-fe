import { beforeEach, describe, expect, test, vi } from 'vitest';

// vitest runs in node: stand-ins for the browser
const items = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => items.get(k) ?? null,
  setItem: (k: string, v: unknown) => { items.set(k, String(v)); },
  removeItem: (k: string) => { items.delete(k); },
});

const browser = vi.hoisted(() => ({ id: 'browser-1' }));
const changes: unknown[][] = [];
vi.mock('./sessionId', () => ({ getGuestId: () => browser.id }));
vi.mock('./settingsUse', () => ({ settingChanged: (...change: unknown[]) => { changes.push(change); } }));

import { givenHighwayView, trialShares } from './highwayView';

/** The module anew, as a page that has just loaded (it reads the browser's pick once). */
const page = async () => { vi.resetModules(); return import('./highwayView'); };
/** A browser id that the trial gives this view. */
const browserGiven = (view: string) => {
  for (let i = 0; ; i++) if (givenHighwayView(`browser-${i}`) === view) return `browser-${i}`;
};

beforeEach(() => { items.clear(); changes.length = 0; });

describe('the view a browser is given', () => {
  test('a third each get one of the new views, the rest the old one', () => {
    const count = { lines: 0, scroll: 0, lyrics: 0 };
    // ids as browsers make them, and plain ones
    for (let i = 0; i < 20000; i++) count[givenHighwayView(i % 2 ? `browser-${i}` : `${(i * 2654435761 >>> 0).toString(16).padStart(8, '0')}-4f1a-4b7e-9c3d-${i.toString(16).padStart(12, '0')}`)]++;
    expect(trialShares()).toEqual([['scroll', 33], ['lyrics', 33]]);
    expect(count.scroll / 200).toBeGreaterThan(31.5); expect(count.scroll / 200).toBeLessThan(34.5);
    expect(count.lyrics / 200).toBeGreaterThan(31.5); expect(count.lyrics / 200).toBeLessThan(34.5);
    expect(count.lines / 200).toBeGreaterThan(32.5); expect(count.lines / 200).toBeLessThan(35.5);
  });

  test('whoever had a new view while it was a tenth each keeps it', () => {
    for (let i = 0; i < 5000; i++) {
      const before = givenHighwayView(`browser-${i}`, [['scroll', 10], ['lyrics', 10]]);
      if (before !== 'lines') expect(givenHighwayView(`browser-${i}`)).toBe(before);
    }
  });

  test('the same browser gets the same view every time, and with no trial everyone the old one', () => {
    const id = 'c0ffee00-1234-4abc-8def-001122334455';
    expect(new Set(Array.from({ length: 50 }, () => givenHighwayView(id))).size).toBe(1);
    for (let i = 0; i < 500; i++) expect(givenHighwayView(`browser-${i}`, [])).toBe('lines');
    // (the shares are taken in order: all of them to one view leaves nobody on the old one)
    for (let i = 0; i < 500; i++) expect(givenHighwayView(`browser-${i}`, [['lyrics', 100]])).toBe('lyrics');
  });
});

describe('the view a page shows', () => {
  test('nothing picked: the one the browser is given, and nothing is stored or told for it', async () => {
    for (const view of ['scroll', 'lyrics', 'lines'] as const) {
      browser.id = browserGiven(view);
      expect((await page()).loadHighwayView()).toBe(view);
    }
    expect(items.size).toBe(0);
    expect(changes).toEqual([]);
  });

  test('a pick wins over what was given, the old view too, and is a change from the given one', async () => {
    browser.id = browserGiven('scroll');
    const first = await page();
    first.storeHighwayView('scroll'); // (what it shows already: no pick)
    expect(changes).toEqual([]);
    expect(items.size).toBe(0);
    first.storeHighwayView('lines');
    expect(changes).toEqual([['highway', 'lines', 'scroll']]);
    expect(first.loadHighwayView()).toBe('lines');
    // the next visit: still the pick, not the given view again
    expect((await page()).loadHighwayView()).toBe('lines');

    browser.id = browserGiven('lines');
    items.clear();
    const other = await page();
    other.storeHighwayView('lyrics');
    expect(changes[1]).toEqual(['highway', 'lyrics', 'lines']);
    expect((await page()).loadHighwayView()).toBe('lyrics');
  });

  test('a stored value that is no view counts as nothing picked', async () => {
    browser.id = browserGiven('lyrics');
    items.set('singspree_highway_view', 'sideways');
    expect((await page()).loadHighwayView()).toBe('lyrics');
  });
});
