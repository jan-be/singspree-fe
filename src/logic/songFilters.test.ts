import { afterEach, expect, it, vi } from 'vitest';
import { fetchPage, loadLanguages } from './songFilters';

const away = { ok: false, status: 503, json: async () => ({ success: false, code: 'backend_away' }) };
afterEach(() => { vi.unstubAllGlobals(); });

it('a restarting backend\'s 503 is no empty page, and no lasting empty list of languages', async () => {
  const languages = [{ language: 'English', count: 3 }];
  const answers = [away, away, { ok: true, status: 200, json: async () => ({ data: languages }) }];
  vi.stubGlobal('fetch', async () => answers.shift());
  await expect(fetchPage('q=abba', 0, 30)).rejects.toThrow('503');
  expect(await loadLanguages()).toEqual([]);
  expect(await loadLanguages()).toEqual(languages);
  expect(await loadLanguages()).toEqual(languages); // (kept: no answers left)
});
