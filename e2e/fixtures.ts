import type { BrowserContext } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Chrome's launch options with a WAV file (a 440 Hz sine) as the microphone. */
export function chromeLaunchArgs(): string[] {
  return [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream', // auto-grant mic permission
    `--use-file-for-fake-audio-capture=${path.resolve(__dirname, 'fixtures', 'a4-440hz.wav')}`,
  ];
}

/**
 * The party page's first-visit tour (PartyTour.tsx) pauses the host's song and
 * dims the page: tests that are not about it mark it seen on their contexts.
 */
export const skipPartyTour = (context: BrowserContext) =>
  context.addInitScript(() => { try { localStorage.setItem('singspree_party_tour_seen', '1'); } catch { /* */ } });
