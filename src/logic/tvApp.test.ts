import { describe, test, expect } from 'vitest';
import { inTvApp, MEDIA_SEEK_STEP, tvAppWithoutMic } from './tvApp';

// Amazon WebView on a Fire TV Stick 4K Max, as the app reports it (its own token at the end)
const FIRE_TV_APP = 'Mozilla/5.0 (Linux; Android 9; AFTKA Build/PS7633; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/138.0.7204.244 Mobile Safari/537.36 SingSpreeTV/1.0.0';
const SILK_ON_FIRE_TV = 'Mozilla/5.0 (Linux; Android 9; AFTKA Build/PS7633) AppleWebKit/537.36 Silk/138.0 like Chrome/138.0 Safari/537.36';
const PHONE_APP = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
// The same app on a Fire HD 10 tablet: up to 1.0.3 it granted no microphone there either; from 1.0.4 it does, and says so
const TABLET_APP_OLD = 'Mozilla/5.0 (Linux; Android 11; KFTRWI Build/RS8332.3115N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.107 Safari/537.36 SingSpreeTV/1.0.2';
const TABLET_APP = 'Mozilla/5.0 (Linux; Android 11; KFTRWI Build/RS8332.3115N; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.107 Safari/537.36 SingSpreeTV/1.0.4 SingSpreeMic/1';
const STICK_APP_NEW = FIRE_TV_APP.replace('SingSpreeTV/1.0.0', 'SingSpreeTV/1.0.4');

describe('inTvApp', () => {
  test('the TV app says so in its user agent', () => {
    expect(inTvApp(FIRE_TV_APP)).toBe(true);
  });

  test('a TV browser or the phone app is not it', () => {
    expect(inTvApp(SILK_ON_FIRE_TV)).toBe(false);
    expect(inTvApp(PHONE_APP)).toBe(false);
    expect(inTvApp('')).toBe(false);
    expect(inTvApp('NotSingSpreeTV/1.0')).toBe(false);
  });

  test('the microphone is left out only where the app grants none', () => {
    expect(tvAppWithoutMic(FIRE_TV_APP)).toBe(true);
    expect(tvAppWithoutMic(STICK_APP_NEW)).toBe(true);
    expect(tvAppWithoutMic(TABLET_APP_OLD)).toBe(true);
    expect(tvAppWithoutMic(TABLET_APP)).toBe(false);
    expect(inTvApp(TABLET_APP)).toBe(true);
    expect(tvAppWithoutMic(SILK_ON_FIRE_TV)).toBe(false);
    expect(tvAppWithoutMic(PHONE_APP)).toBe(false);
    expect(tvAppWithoutMic('')).toBe(false);
  });

  test("the remote's rewind and fast-forward move ten seconds", () => {
    expect(MEDIA_SEEK_STEP.MediaRewind).toBe(-10);
    expect(MEDIA_SEEK_STEP.MediaFastForward).toBe(10);
    expect(MEDIA_SEEK_STEP.MediaPlayPause).toBeUndefined();
  });
});
