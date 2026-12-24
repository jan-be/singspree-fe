// urlFlag.ts — a switch set from the address: `?name=1` on any page turns it on
// for this browser, `?name=0` (or false, off) off. The choice lives in
// localStorage so it survives the join → party navigation.

/** Call once at startup: a parameter `param` updates the choice stored under `key`. */
export function syncFlagFromUrl(param: string, key: string): void {
  try {
    const v = new URLSearchParams(window.location.search).get(param);
    if (v === null) return;
    if (v === '0' || v === 'false' || v === 'off') localStorage.removeItem(key);
    else localStorage.setItem(key, '1');
  } catch { /* */ }
}

export function isFlagOn(key: string): boolean {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}
