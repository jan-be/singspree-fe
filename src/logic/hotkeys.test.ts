import { describe, expect, test } from 'vitest';
import { DEFAULT_HOTKEYS, HOTKEY_ACTIONS, actionFor, hotkeyLabel, hotkeyOf, isDefault, readHotkeys, withHotkey, type Hotkeys } from './hotkeys';

const press = (code: string, key: string, mods: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey' | 'repeat', boolean>> = {}) =>
  ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, repeat: false, ...mods });

describe('hotkeyOf', () => {
  test('a single key and a combination, named as the keyboard has them', () => {
    expect(hotkeyLabel(hotkeyOf(press('Digit1', '1'))!)).toBe('1');
    expect(hotkeyLabel(hotkeyOf(press('KeyJ', 'j', { ctrlKey: true }))!)).toBe('Ctrl+J');
    expect(hotkeyLabel(hotkeyOf(press('KeyY', 'z'))!)).toBe('Z'); // (a German keyboard's)
    expect(hotkeyLabel(hotkeyOf(press('Digit1', '!', { shiftKey: true }))!)).toBe('Shift+1');
    expect(hotkeyLabel(hotkeyOf(press('Numpad4', '4'))!)).toBe('Num 4');
    expect(hotkeyLabel(hotkeyOf(press('PageUp', 'PageUp'))!)).toBe('Page Up');
    expect(hotkeyLabel(hotkeyOf(press('F2', 'F2'))!)).toBe('F2');
    expect(hotkeyLabel(hotkeyOf(press('KeyJ', '∆', { altKey: true }))!, true)).toBe('Option+J'); // (a Mac's)
    expect(hotkeyLabel(hotkeyOf(press('KeyJ', 'j', { metaKey: true }))!, true)).toBe('Cmd+J');
  });

  test('no key: a modifier alone, those the page moves by, a phone keyboard that names none', () => {
    for (const [code, key] of [['ControlLeft', 'Control'], ['ShiftRight', 'Shift'], ['AltLeft', 'Alt'], ['MetaLeft', 'Meta'], ['Escape', 'Escape'],
      ['Tab', 'Tab'], ['Enter', 'Enter'], ['Space', ' '], ['ArrowUp', 'ArrowUp'], ['', 'a'], ['Unidentified', 'Unidentified']]) {
      expect(hotkeyOf(press(code, key))).toBeNull();
    }
  });
});

describe('withHotkey', () => {
  test('a key does one thing: the action that had it is left without', () => {
    const keys = withHotkey(DEFAULT_HOTKEYS, 'skip', hotkeyOf(press('Digit1', '1')));
    expect(keys.speedDown).toBeUndefined();
    expect(actionFor(keys, press('Digit1', '1'))).toBe('skip');
    expect(actionFor(keys, press('Digit9', '9'))).toBeNull();
    expect(actionFor(keys, press('Digit2', '2'))).toBe('speedUp');
  });

  test('the same key with Ctrl is another one; null takes a key off', () => {
    const keys = withHotkey(DEFAULT_HOTKEYS, 'skip', hotkeyOf(press('Digit1', '1', { ctrlKey: true })));
    expect(actionFor(keys, press('Digit1', '1'))).toBe('speedDown');
    expect(actionFor(keys, press('Digit1', '1', { ctrlKey: true }))).toBe('skip');
    expect(withHotkey(keys, 'skip', null).skip).toBeUndefined();
  });
});

describe('actionFor', () => {
  test('every action has a key at first, the number row in order, each its own', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => actionFor(DEFAULT_HOTKEYS, press(`Digit${n}`, String(n))))).toEqual(HOTKEY_ACTIONS.slice(0, 10));
    expect(actionFor(DEFAULT_HOTKEYS, press('Digit0', ')', { shiftKey: true }))).toBe('voices');
    expect(HOTKEY_ACTIONS.every(a => DEFAULT_HOTKEYS[a])).toBe(true);
  });

  test('all cleared: no key does anything', () => {
    for (let n = 0; n <= 9; n++) expect(actionFor({}, press(`Digit${n}`, String(n)))).toBeNull();
  });

  test('held down, a level goes on; a switch and a skip do not', () => {
    expect(actionFor(DEFAULT_HOTKEYS, press('Digit2', '2', { repeat: true }))).toBe('speedUp');
    expect(actionFor(DEFAULT_HOTKEYS, press('Digit9', '9', { repeat: true }))).toBeNull();
    expect(actionFor(DEFAULT_HOTKEYS, press('Digit0', '0', { repeat: true }))).toBeNull();
  });
});

describe('readHotkeys', () => {
  test('what was kept comes back', () => {
    const keys: Hotkeys = withHotkey(DEFAULT_HOTKEYS, 'voices', hotkeyOf(press('KeyK', 'k', { ctrlKey: true })));
    expect(readHotkeys(JSON.stringify(keys))).toEqual(keys);
  });

  test('nothing kept, or nothing that can be read: the defaults', () => {
    for (const raw of [null, '{', '[1]', '7', 'null']) expect(readHotkeys(raw)).toEqual(DEFAULT_HOTKEYS);
    expect(isDefault(readHotkeys(null))).toBe(true);
  });

  test('all cleared stays cleared; what is no action or no key is left out', () => {
    expect(readHotkeys('{}')).toEqual({});
    expect(isDefault({})).toBe(false);
    expect(isDefault(withHotkey(DEFAULT_HOTKEYS, 'skip', null))).toBe(false);
    expect(readHotkeys(JSON.stringify({ fly: { code: 'KeyF', label: 'F' }, skip: { code: 'Escape', label: 'Esc' }, keyUp: { code: 7 }, keyDown: null }))).toEqual({});
  });
});
