import { test, expect, chromium, type Browser } from '@playwright/test';
import { chromeLaunchArgs, skipPartyTour } from './fixtures';

/**
 * The fake microphone the other tests sing with (a 440 Hz sine). The pitch
 * pipeline behind it is stress.spec.ts's: singers sending notes.
 */
test.describe('Fake microphone', () => {
  let browser: Browser;

  test.beforeAll(async () => {
    browser = await chromium.launch({
      channel: 'chrome',
      args: chromeLaunchArgs(),
    });
  });

  test.afterAll(async () => {
    await browser.close();
  });

  test('Chrome receives fake audio from WAV file', async () => {
    // This test verifies the fake audio device works — no backend needed,
    // but needs localhost for secure context (getUserMedia requires it)
    const context = await browser.newContext({
      permissions: ['microphone'],
    });
    await skipPartyTour(context);
    const page = await context.newPage();

    // Navigate to localhost (Vite serves index.html even without backend)
    // We just need a secure context to access getUserMedia
    await page.goto('http://localhost:3001/', { waitUntil: 'domcontentloaded' });

    // Run audio capture test in the page context
    const result = await page.evaluate(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const track = stream.getAudioTracks()[0];

        // Create AudioContext to read samples
        const ctx = new AudioContext();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(analyser);

        // Wait for some audio data
        await new Promise(r => setTimeout(r, 500));

        const buffer = new Float32Array(analyser.frequencyBinCount);
        analyser.getFloatTimeDomainData(buffer);

        // Check if we got non-silent audio
        let maxAmp = 0;
        for (let i = 0; i < buffer.length; i++) {
          maxAmp = Math.max(maxAmp, Math.abs(buffer[i]));
        }

        track.stop();
        ctx.close();

        return {
          ok: true,
          sampleRate: ctx.sampleRate,
          maxAmplitude: maxAmp,
          hasAudio: maxAmp > 0.01,
        };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    });

    console.log('  Fake audio capture result:', result);
    expect(result.ok).toBe(true);
    expect(result.hasAudio).toBe(true);
    expect(result.maxAmplitude).toBeGreaterThan(0.01);

    await context.close();
  });
});
