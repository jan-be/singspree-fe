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
beforeEach(() => { items.clear(); changes.length = 0; });

describe('the view a browser is given', () => {
  test('there is no trial: every browser gets the words on the notes', () => {
    expect(trialShares()).toEqual([]);
    for (let i = 0; i < 500; i++) expect(givenHighwayView(`browser-${i}`)).toBe('lyrics');
  });

  test('a trial deals its shares evenly, and the same browser the same view every time', () => {
    const trial = [['scroll', 10], ['lines', 10], ['scroll', 23]] as const;
    expect(trialShares(trial)).toEqual([['lines', 10], ['scroll', 33]]);
    const count = { lines: 0, scroll: 0, lyrics: 0 };
    // ids as browsers make them, and plain ones
    for (let i = 0; i < 20000; i++) count[givenHighwayView(i % 2 ? `browser-${i}` : `${(i * 2654435761 >>> 0).toString(16).padStart(8, '0')}-4f1a-4b7e-9c3d-${i.toString(16).padStart(12, '0')}`, trial)]++;
    expect(count.scroll / 200).toBeGreaterThan(31.5); expect(count.scroll / 200).toBeLessThan(34.5);
    expect(count.lines / 200).toBeGreaterThan(9); expect(count.lines / 200).toBeLessThan(11);
    const id = 'c0ffee00-1234-4abc-8def-001122334455';
    expect(new Set(Array.from({ length: 50 }, () => givenHighwayView(id, trial))).size).toBe(1);
  });
});

describe('the view a page shows', () => {
  test('nothing picked: the default, and nothing is stored or told for it', async () => {
    expect((await page()).loadHighwayView()).toBe('lyrics');
    expect(items.size).toBe(0);
    expect(changes).toEqual([]);
  });

  test('a pick wins over the default, on the next visit too, and is a change from it', async () => {
    const first = await page();
    first.storeHighwayView('lyrics'); // (what it shows already: no pick)
    expect(changes).toEqual([]);
    expect(items.size).toBe(0);
    first.storeHighwayView('lines');
    expect(changes).toEqual([['highway', 'lines', 'lyrics']]);
    expect((await page()).loadHighwayView()).toBe('lines');
  });

  test('a stored value that is no view counts as nothing picked', async () => {
    items.set('singspree_highway_view', 'sideways');
    expect((await page()).loadHighwayView()).toBe('lyrics');
  });
});
