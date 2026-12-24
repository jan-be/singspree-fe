import { trackEvent } from './track';
import { getGuestId } from './sessionId';

/**
 * Which settings of the party page people use, for the admin page's Features
 * tab. The backend (singspree-be/src/settingsUse.ts) names the settings it
 * counts and the values each can have; what it does not know it drops, so a
 * new setting is one line there and one call here.
 *
 * Two things are told:
 *   - how the screen stands when a song begins, with the song's play
 *     (POST /listens `settings`, put together by the party page)
 *   - every change someone makes here (settingChanged → POST /events
 *     setting_change), with the party and the name it was made under.
 *
 * Only a hand on the control is a change: a value that arrives from the
 * host's page, or one a new song resets, is none.
 */
/** A setting's value: one of a choice's names, a switch's on or off, a slider's number */
export type SettingValue = string | number | boolean;

/** Who is at the page, for a change's record */
export interface SettingsWho { partyId?: string | null; nickname?: string | null; host?: boolean }

let who: () => SettingsWho = () => ({});

/** The party page says who is at it while it is open; what it returns takes that back */
export function settingsWho(get: () => SettingsWho): () => void {
  who = get;
  return () => { if (who === get) who = () => ({}); };
}

/** How long a slider must stand before its change is told: a drag passes many values */
export const SETTLE_MS = 1500;

const waiting = new Map<string, { from: SettingValue; to: SettingValue; timer: ReturnType<typeof setTimeout> }>();

const tell = (name: string, from: SettingValue, to: SettingValue) => {
  if (to === from) return; // moved and put back
  trackEvent('setting_change', { name, value: to, from, guestId: getGuestId(), ...who() });
};

/**
 * Someone here changed a setting from `from` to `to`. With `settle` (a
 * slider, a stepper) it is told once it has stood for a moment, as one change
 * from where it was before the first move to where it came to rest.
 */
export function settingChanged(name: string, to: SettingValue, from: SettingValue, { settle = false }: { settle?: boolean } = {}) {
  const held = waiting.get(name);
  if (held) clearTimeout(held.timer);
  const first = held ? held.from : from;
  if (!settle) {
    waiting.delete(name);
    tell(name, first, to);
    return;
  }
  waiting.set(name, { from: first, to, timer: setTimeout(() => { waiting.delete(name); tell(name, first, to); }, SETTLE_MS) });
}

/** The changes still settling are told now: the page is going */
export function flushSettings() {
  for (const [name, held] of [...waiting]) {
    clearTimeout(held.timer);
    waiting.delete(name);
    tell(name, held.from, held.to);
  }
}
