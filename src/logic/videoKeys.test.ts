import { describe, expect, it } from 'vitest';
import { takenByHotkey, videoActionFor } from './videoKeys';

const press = (code: string, key: string, mods = {}) => ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe('videoActionFor', () => {
  it('knows the keys of a video player', () => {
    const keys: [string, string, string][] = [
      ['Space', ' ', 'toggle'], ['KeyK', 'k', 'toggle'], ['KeyJ', 'j', 'back10'], ['KeyL', 'l', 'ahead10'],
      ['ArrowLeft', 'ArrowLeft', 'back5'], ['ArrowRight', 'ArrowRight', 'ahead5'], ['ArrowUp', 'ArrowUp', 'volumeUp'], ['ArrowDown', 'ArrowDown', 'volumeDown'],
      ['KeyM', 'm', 'mute'], ['KeyF', 'f', 'fullscreen'], ['KeyT', 't', 'wide'], ['Home', 'Home', 'start'],
    ];
    for (const [code, key, action] of keys) expect(videoActionFor(press(code, key))).toBe(action);
  });

  it('goes by the letter, and by its place where the layout has no Latin ones', () => {
    expect(videoActionFor(press('KeyC', 'j'))).toBe('back10'); // (Dvorak)
    expect(videoActionFor(press('KeyJ', 'h'))).toBeNull();
    expect(videoActionFor(press('KeyJ', 'о'))).toBe('back10'); // (Russian)
    expect(videoActionFor(press('KeyK', 'K'))).toBe('toggle'); // (Caps Lock)
  });

  it("leaves the browser's combinations and other keys alone", () => {
    expect(videoActionFor(press('KeyF', 'f', { ctrlKey: true }))).toBeNull();
    expect(videoActionFor(press('ArrowLeft', 'ArrowLeft', { altKey: true }))).toBeNull();
    expect(videoActionFor(press('Space', ' ', { shiftKey: true }))).toBeNull();
    for (const [code, key] of [['Enter', 'Enter'], ['Tab', 'Tab'], ['Digit1', '1'], ['KeyA', 'a']]) expect(videoActionFor(press(code, key))).toBeNull();
  });
});

describe('takenByHotkey', () => {
  it('is only the bare letter', () => {
    expect(takenByHotkey({ skip: { code: 'KeyJ', label: 'J' } }, 'J')).toBe(true);
    expect(takenByHotkey({ skip: { code: 'KeyJ', label: 'J', ctrl: true } }, 'J')).toBe(false);
    expect(takenByHotkey({}, 'J')).toBe(false);
  });
});
