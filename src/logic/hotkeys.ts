import { inTvApp } from './tvApp';
import { createValueStore, useStoreValue } from './valueStore';

/**
 * Keys for what a singer changes in mid-song (issue #10): the party page does
 * an action when its key is pressed (listenForHotkeys, PartyPage). They start
 * on the number row (DEFAULT_HOTKEYS); the settings menu's "Hotkeys" page
 * (HotkeysPanel) gives an action another key, a single one or with Ctrl, Alt,
 * Shift or Cmd, or none. Kept on this browser: which keys are free is a matter
 * of its keyboard.
 *
 * A key is the place on the keyboard (`code`) and what the keyboard writes on
 * it (`label`, for the page): the place is the same with Shift or Alt held
 * and in another layout, the character is not.
 */

/** In the page's order. down / up are the two ends of one row */
export const HOTKEY_ACTIONS = [
  'speedDown', 'speedUp', 'keyDown', 'keyUp', 'vocalsDown', 'vocalsUp', 'musicDown', 'musicUp', 'skip', 'myVoice', 'voices',
] as const;
export type HotkeyAction = typeof HOTKEY_ACTIONS[number];

export interface Hotkey {
  code: string;
  label: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
}
export type Hotkeys = Partial<Record<HotkeyAction, Hotkey>>;

/** How far one press moves the vocals or the instruments, of 100 */
export const LEVEL_STEP = 10;

/** Held down, these go on; a switch would flicker, and a skip would skip what comes after */
const REPEATS = new Set<HotkeyAction>(['speedDown', 'speedUp', 'keyDown', 'keyUp', 'vocalsDown', 'vocalsUp', 'musicDown', 'musicUp']);

/** Keys the page itself lives by: the focus moves with them (spatialNav.ts, a TV's remote), and presses, and leaves */
const TAKEN = new Set([
  'Enter', 'NumpadEnter', 'Space', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);
const MODIFIERS = /^(Control|Shift|Alt|Meta|OS)(Left|Right)?$|^(CapsLock|NumLock|ScrollLock|Fn|FnLock)$/;

type KeyPress = Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>;

/** What stands on the key: a digit's or a numpad key's place says it, a letter is the layout's, the rest have names */
function labelOf({ code, key, altKey }: KeyPress): string {
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) return digit[1];
  const pad = /^Numpad(\d)$/.exec(code);
  if (pad) return `Num ${pad[1]}`;
  // (with Alt a Mac's key writes another character: the place's own letter then)
  if (key.length === 1 && !altKey) return key.toUpperCase();
  return code.replace(/^Key/, '').replace(/^Numpad/, 'Num ').replace(/([a-z])([A-Z])/g, '$1 $2');
}

/** The key a press gives an action, or null where it cannot be one (a modifier alone, a key the page needs, none named) */
export function hotkeyOf(e: KeyPress): Hotkey | null {
  if (!e.code || e.code === 'Unidentified' || TAKEN.has(e.code) || MODIFIERS.test(e.code)) return null;
  return {
    code: e.code,
    label: labelOf(e),
    ...(e.ctrlKey ? { ctrl: true } : {}),
    ...(e.altKey ? { alt: true } : {}),
    ...(e.shiftKey ? { shift: true } : {}),
    ...(e.metaKey ? { meta: true } : {}),
  };
}

const same = (a: Hotkey, b: Hotkey) => a.code === b.code && !a.ctrl === !b.ctrl && !a.alt === !b.alt && !a.shift === !b.shift && !a.meta === !b.meta;

const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

/** "Ctrl+J", "5" */
export const hotkeyLabel = (k: Hotkey, mac = isMac()) => [
  k.ctrl && 'Ctrl', k.alt && (mac ? 'Option' : 'Alt'), k.shift && 'Shift', k.meta && (mac ? 'Cmd' : 'Win'), k.label,
].filter(Boolean).join('+');

/** `keys` with `action` on `key` (null: on none). A key does one thing: whatever had it before is without one */
export function withHotkey(keys: Hotkeys, action: HotkeyAction, key: Hotkey | null): Hotkeys {
  const next: Hotkeys = {};
  for (const a of HOTKEY_ACTIONS) {
    const had = keys[a];
    if (had && a !== action && !(key && same(had, key))) next[a] = had;
  }
  if (key) next[action] = key;
  return next;
}

/** The action a press asks for, or null */
export function actionFor(keys: Hotkeys, e: KeyPress & { repeat?: boolean }): HotkeyAction | null {
  const pressed = hotkeyOf(e);
  if (!pressed) return null;
  const action = HOTKEY_ACTIONS.find(a => { const k = keys[a]; return !!k && same(k, pressed); });
  return action && (!e.repeat || REPEATS.has(action)) ? action : null;
}

const digit = (n: string): Hotkey => ({ code: `Digit${n}`, label: n });

/** The number row, in the page's order: 1 and 2 for the speed, 3 and 4 for the key ... 0 for one's own voice on the
 * speakers, and with Shift for everybody's */
export const DEFAULT_HOTKEYS: Hotkeys = {
  speedDown: digit('1'), speedUp: digit('2'), keyDown: digit('3'), keyUp: digit('4'),
  vocalsDown: digit('5'), vocalsUp: digit('6'), musicDown: digit('7'), musicUp: digit('8'),
  skip: digit('9'), myVoice: digit('0'), voices: { ...digit('0'), shift: true },
};

// ── Kept on this browser ───────────────────────────────────────────────────

const KEY = 'singspree_hotkeys';

/** Are these the keys everyone starts with? */
export const isDefault = (keys: Hotkeys) => HOTKEY_ACTIONS.every(a => {
  const mine = keys[a], first = DEFAULT_HOTKEYS[a];
  return mine && first ? same(mine, first) : !mine && !first;
});

/** What was kept, whatever became of it since: only actions and keys that are ones. Nothing kept: the defaults */
export function readHotkeys(raw: string | null): Hotkeys {
  let parsed: unknown;
  try { parsed = JSON.parse(raw ?? 'null'); } catch { return DEFAULT_HOTKEYS; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_HOTKEYS;
  let keys: Hotkeys = {};
  for (const action of HOTKEY_ACTIONS) {
    const k = (parsed as Record<string, unknown>)[action] as Partial<Hotkey> | null | undefined;
    if (!k || typeof k.code !== 'string' || typeof k.label !== 'string' || !k.code || TAKEN.has(k.code)) continue;
    keys = withHotkey(keys, action, {
      code: k.code, label: k.label.slice(0, 20),
      ...(k.ctrl === true ? { ctrl: true } : {}), ...(k.alt === true ? { alt: true } : {}),
      ...(k.shift === true ? { shift: true } : {}), ...(k.meta === true ? { meta: true } : {}),
    });
  }
  return keys;
}

const store = createValueStore<Hotkeys>((() => {
  try { return readHotkeys(localStorage.getItem(KEY)); } catch { return DEFAULT_HOTKEYS; }
})());

export const loadHotkeys = () => store.get();
export const useHotkeyList = () => useStoreValue(store);

export function storeHotkeys(keys: Hotkeys) {
  store.set(keys);
  try {
    if (isDefault(keys)) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(keys)); // ({}: all cleared, which is not the defaults)
  } catch { /* they still hold for this page */ }
}

// ── On the page ────────────────────────────────────────────────────────────

/** A screen with a mouse has a keyboard; a phone, a tablet and a TV (whose remote sends keys of its own) do not */
export const hasKeyboard = () => !inTvApp() && (window.matchMedia?.('(any-pointer: fine)').matches ?? false);

const NO_TEXT = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file']);

/** Is something being typed or picked there, which the keys belong to? */
export function takesKeys(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  if (target instanceof HTMLInputElement) return !NO_TEXT.has(target.type);
  return target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable)
    || !!target.closest('[role="listbox"], [role="combobox"]');
}

/** Does what its key asks for while the page is open; returns the way to stop listening */
export function listenForHotkeys(run: (action: HotkeyAction) => void): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || takesKeys(e.target)) return;
    const keys = loadHotkeys();
    const action = actionFor(keys, e);
    if (action) {
      e.preventDefault(); // (Ctrl+J and Ctrl+K are the browser's own otherwise)
      run(action);
    } else if (e.repeat && actionFor(keys, { ...pressOf(e), repeat: false })) {
      e.preventDefault(); // (held down on a switch: nothing more, but not the browser's either)
    }
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}

const pressOf = ({ code, key, ctrlKey, altKey, shiftKey, metaKey }: KeyboardEvent): KeyPress => ({ code, key, ctrlKey, altKey, shiftKey, metaKey });
