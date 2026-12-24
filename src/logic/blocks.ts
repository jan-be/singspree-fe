import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from './AuthContext';
import { deleteBlock, getBlocks, putBlock, type BlockedPerson } from './authApi';

/**
 * Whom you blocked: their comments are hidden from you (the watch page), and
 * with an account their friend requests no longer reach you (backend
 * userBlocks.ts). An account's list lives on the server and comes along to
 * every device; without an account it stays in this browser, and hides
 * comments here only.
 *
 * One list for the whole page: every part that shows it (the comments, a
 * profile, the settings) reads the same one and sees a change at once.
 */

const KEY = 'singspree_blocked';
/** As many as an account may hold (backend BLOCKS_MAX) */
const MAX = 500;
/** An account's list that did not load is asked for again after these pauses, then not until the next page */
const RETRY_MS = [5_000, 20_000, 60_000];

/** Names are compared as the backend does (auth.ts usernameKey) */
export const blockKey = (username: string) => username.toLocaleLowerCase('en');

interface Blocks {
  /** whose list: an account's id, null for this browser's, undefined before anyone asked */
  owner: string | null | undefined;
  list: BlockedPerson[];
}

let state: Blocks = { owner: undefined, list: [] };
const listeners = new Set<() => void>();
const publish = (next: Blocks) => { state = next; listeners.forEach(l => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

function readLocal(): BlockedPerson[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(kept)) return [];
    return kept.flatMap((p: { username?: unknown; avatar?: unknown } | null) =>
      (p && typeof p.username === 'string' && p.username ? [{ username: p.username, avatar: typeof p.avatar === 'string' ? p.avatar : null }] : [])).slice(0, MAX);
  } catch {
    return [];
  }
}

function writeLocal(list: BlockedPerson[]) {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    else localStorage.removeItem(KEY);
  } catch { /* private mode: the list lasts as long as the page */ }
}

/**
 * The account's list on its way, and who was blocked (or unblocked: null) here meanwhile, by blockKey: the answer
 * may be from before that. null once it is in, or for this browser's own list.
 */
let onItsWay: Map<string, BlockedPerson | null> | null = null;

function load(owner: string, changes: Map<string, BlockedPerson | null>, tries = 0) {
  if (onItsWay !== changes) return; // signed in or out meanwhile
  getBlocks().then(list => {
    if (onItsWay !== changes) return;
    onItsWay = null;
    const made = [...changes.values()].filter(p => p !== null).reverse();
    publish({ owner, list: [...made, ...list.filter(p => !changes.has(blockKey(p.username)))] });
  }).catch(() => { if (tries < RETRY_MS.length) setTimeout(() => load(owner, changes, tries + 1), RETRY_MS[tries]); });
}

/** Notes a change made while the list loads, the latest last */
function noteChange(username: string, person: BlockedPerson | null) {
  onItsWay?.delete(blockKey(username));
  onItsWay?.set(blockKey(username), person);
}

/** The list as it is right now */
export const blocksNow = () => state;

/**
 * Read the list of `owner`: an account's id, or null for someone not signed
 * in. Asked again for the same owner, nothing happens.
 */
export function readBlocks(owner: string | null) {
  if (state.owner === owner) return;
  onItsWay = null;
  if (owner === null) { publish({ owner, list: readLocal() }); return; }
  publish({ owner, list: [] });
  load(owner, onItsWay = new Map());
}

const without = (list: BlockedPerson[], username: string) => list.filter(p => blockKey(p.username) !== blockKey(username));

/** Block someone. Rejects with the server's refusal (an ApiError: 'limit', 'rate_limited', …); nothing changes then. */
export async function blockPerson(person: BlockedPerson) {
  const owner = state.owner ?? null;
  if (owner !== null) await putBlock(person.username);
  if ((state.owner ?? null) !== owner) return; // signed in or out meanwhile: that list is read anew
  const blocked = { username: person.username, avatar: person.avatar };
  noteChange(person.username, blocked);
  const list = [blocked, ...without(state.list, person.username)];
  if (owner === null) writeLocal(list);
  publish({ owner, list });
}

/** Unblock someone. Rejects as blockPerson does. */
export async function unblockPerson(username: string) {
  const owner = state.owner ?? null;
  if (owner !== null) await deleteBlock(username);
  if ((state.owner ?? null) !== owner) return;
  noteChange(username, null);
  const list = without(state.list, username);
  if (owner === null) writeLocal(list);
  publish({ owner, list });
}

/** The list for whoever uses this page, and the ways to change it */
export function useBlocked() {
  const { user, loading } = useAuth();
  const owner = user ? String(user.id) : null;
  // (not before it is known who is here: a signed-in page would show the browser's list for a moment)
  useEffect(() => { if (!loading) readBlocks(owner); }, [owner, loading]);
  const { list } = useSyncExternalStore(subscribe, blocksNow);
  const keys = useMemo(() => new Set(list.map(p => blockKey(p.username))), [list]);
  const isBlocked = useCallback((username: string) => keys.has(blockKey(username)), [keys]);
  return { list, isBlocked, block: blockPerson, unblock: unblockPerson };
}
