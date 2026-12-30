/**
 * What an admin does needs more than a session: it lasts half a year, and a stolen one, or a script on our own page,
 * must not have the console and the account with it. The backend refuses with `confirm_needed` until a passkey or a
 * mailed code has shown who is there, which then holds for four hours (backend auth.ts CONFIRM_MS).
 *
 * Here: a refused action asks (ConfirmDialog) and goes on by itself once confirmed.
 */

/** Asks; resolves to whether it was confirmed */
type Ask = () => Promise<boolean>;

let ask: Ask | null = null;
let asking: Promise<boolean> | null = null;

/** ConfirmDialog, once on the page, is who asks (null: it is gone) */
export const confirmWith = (fn: Ask | null) => { ask = fn; };

export const needsConfirming = (e: unknown) => typeof e === 'object' && e !== null && Reflect.get(e, 'code') === 'confirm_needed';

/**
 * Again and again for a few seconds while it is refused for want of a proof that was just given: the nearest site takes
 * the proof, the home site answers /admin, and hears of it a moment later.
 */
export async function onceKnown<T>(action: () => Promise<T>): Promise<T> {
  for (const wait of [300, 700, 1500, 2500]) {
    try { return await action(); } catch (e) { if (!needsConfirming(e)) throw e; }
    await new Promise(resolve => setTimeout(resolve, wait));
  }
  return action();
}

/** `action`, and if it is refused for want of a proof, the same again once there is one. Not confirmed: its refusal is thrown. */
export async function confirmed<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (e) {
    if (!needsConfirming(e) || !ask) throw e;
    asking ??= ask().finally(() => { asking = null; }); // (two refused at once: one question)
    if (!await asking) throw e;
    return onceKnown(action);
  }
}
