// urlFlag.ts — a switch set from the address: `?name=1` on any page turns it on
// for this browser, `?name=0` (or false, off) off. The choice lives in
// localStorage so it survives the join → party navigation.

const saysOff = (v: string) => v === '0' || v === 'false' || v === 'off';

/** Call once at startup: a parameter `param` updates the choice stored under `key`. */
export function syncFlagFromUrl(param: string, key: string): void {
  try {
    const v = new URLSearchParams(window.location.search).get(param);
    if (v === null) return;
    if (saysOff(v)) localStorage.removeItem(key);
    else localStorage.setItem(key, '1');
  } catch { /* */ }
}

/** The same for something that is on by itself: `key` holds that it was turned off (?param=0), anything else clears it. */
export function syncOffFlagFromUrl(param: string, key: string): void {
  try {
    const v = new URLSearchParams(window.location.search).get(param);
    if (v === null) return;
    if (saysOff(v)) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch { /* */ }
}

export function isFlagOn(key: string): boolean {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}
