/**
 * The parties this browser was in, kept in localStorage for "Sing again" and
 * "For you" on the entry page: when, which songs played, who sang (their
 * display names), and what was still in the queue. Only here: the server
 * sees the song ids when the entry page asks for its "For you" row
 * (backend routes/recommendations.ts), nothing else.
 *
 * Every read and write is wrapped: without storage (private mode, blocked
 * site data) nothing is kept and the entry page simply shows neither card.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'singspree_parties';
const PENDING_KEY = 'singspree_pending_queue';
const MAX_PARTIES = 10;
const MAX_SONGS = 100;
const MAX_SINGERS = 30;
/** A party code quiet this long is a new party (codes are reused, the server's recommendations.ts) */
const SAME_PARTY_MS = 6 * 3600 * 1000;
/** Songs for a new party's queue wait this long for the party to open (Start again) */
const PENDING_MS = 10 * 60 * 1000;
/** A party of at least this many songs, or this long, is a long one (home screen, plan the next one) */
export const LONG_PARTY_SONGS = 5;
export const LONG_PARTY_MS = 45 * 60 * 1000;

/** A song as the history keeps it */
export interface HistorySong {
  songId: string;
  artist: string;
  title: string;
  videoId: string;
}

/** What the history takes a song from (an API song, a queue entry): its fields as strings */
export interface HistorySongInput {
  songId?: unknown;
  artist?: unknown;
  title?: unknown;
  videoId?: unknown;
}

/** A party this browser was in */
export interface PartyRecord {
  partyId: string;
  startedAt: number;
  lastAt: number;
  /** the songs that played, once each */
  songs: HistorySong[];
  /** who sang, display names */
  singers: string[];
  /** what was in the queue last (the host's page) */
  queue: HistorySong[];
  /** this browser ran the party */
  host?: boolean;
  /** the name it sang under there */
  me?: string;
  /** its ✕ on the entry page */
  dismissed?: boolean;
  /** the playlist it started from (Start on a playlist): what the queue's "Save as playlist" offers to update */
  playlistId?: string;
}

/** What takePendingQueue reads of the party it opens in (party:state) */
export interface PartyQueueState {
  /** ended: its play is over (party:state says so) */
  currentSong?: { songId?: string | null; ended?: boolean | null } | null;
  /** the song the page itself opens with (a started list's first), which takes the place of whatever the party had on */
  opensWith?: string | null;
  queue?: { songId?: string | null }[];
}

// (null: a socket message from a server that sent no song; the party's queue and current song come off the wire)
// (also what a playlist keeps of a song, logic/playlists.ts)
export const songOf =(s: HistorySongInput | null): HistorySong | null => (s?.songId ? { songId: String(s.songId), artist: String(s.artist ?? ''), title: String(s.title ?? ''), videoId: String(s.videoId ?? '') } : null);

function read(): PartyRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) as { parties?: PartyRecord[] } | null : null;
    return Array.isArray(parsed?.parties) ? parsed.parties.filter(p => p && p.partyId && Array.isArray(p.songs)) : [];
  } catch { return []; }
}

/** What an open party page hears when its record changes in this window (usePartyRecord; another window's change comes as 'storage') */
const CHANGED = 'singspree-parties';

function write(parties: PartyRecord[]) {
  try { localStorage.setItem(KEY, JSON.stringify({ v: 1, parties: parties.slice(0, MAX_PARTIES) })); } catch { return; /* full or blocked: not kept */ }
  try { window.dispatchEvent(new Event(CHANGED)); } catch { /* no window (tests) */ }
}

/** Is there a record of this party still going (the same code long after is another party)? */
const known = (partyId: string, now: number) => read().some(p => p.partyId === partyId && now - (p.lastAt ?? 0) < SAME_PARTY_MS);

/** The record of this party (made if new), first in the list; `fn` changes it */
function update(partyId: string, fn: (p: PartyRecord) => void, now = Date.now()) {
  if (!partyId) return;
  const parties = read();
  let i = parties.findIndex(p => p.partyId === partyId && now - (p.lastAt ?? 0) < SAME_PARTY_MS);
  let party: PartyRecord;
  if (i >= 0) [party] = parties.splice(i, 1);
  else party = { partyId, startedAt: now, lastAt: now, songs: [], singers: [], queue: [] };
  fn(party);
  party.lastAt = now;
  parties.unshift(party);
  write(parties);
}

/**
 * Whether this browser was in another party before `partyId`'s (the party
 * page's tour is for a first party): a record of another code, or of this
 * code from long ago (codes are reused). This party's own record, from this
 * visit or one before it (a reload), does not count.
 */
export const partiedBefore = (partyId: string, now = Date.now()): boolean =>
  read().some(p => p.partyId !== partyId || now - (p.lastAt ?? 0) >= SAME_PARTY_MS);

/**
 * A song started in the party (the party page, as its chart loads).
 * `host`: this browser runs the party; `me`: the name it sings under here.
 */
export function notePartySong(partyId: string, song: HistorySongInput, { host = false, me = null, now = Date.now() }: { host?: boolean; me?: string | null; now?: number } = {}) {
  const s = songOf(song);
  if (!s) return;
  update(partyId, (p) => {
    if (host) p.host = true;
    if (me) p.me = me;
    if (!p.songs.some(x => x.songId === s.songId)) p.songs.push(s);
    if (p.songs.length > MAX_SONGS) p.songs = p.songs.slice(-MAX_SONGS);
  }, now);
}

/** Who sang the song that just ended (party:song_ended) */
export function notePartySingers(partyId: string, names: readonly string[], { now = Date.now() }: { now?: number } = {}) {
  const sung = names.filter(n => typeof n === 'string' && n.trim());
  const party = read().find(p => p.partyId === partyId && now - (p.lastAt ?? 0) < SAME_PARTY_MS);
  if (!party || sung.every(n => party.singers.includes(n))) return; // nobody new: nothing to write
  update(partyId, (p) => {
    for (const n of sung) if (!p.singers.includes(n)) p.singers.push(n);
    p.singers = p.singers.slice(0, MAX_SINGERS);
  }, now);
}

/**
 * The party's queue as it is now, from the host's page (songs being charted
 * are left out: they have no song yet). It may come before the first song
 * has started (Start again fills the queue as the party opens).
 */
export function notePartyQueue(partyId: string, queue: readonly (HistorySongInput & { job?: unknown })[] | undefined, { now = Date.now() }: { now?: number } = {}) {
  const songs = (queue ?? []).map(songOf).filter(s => s !== null).slice(0, MAX_SONGS);
  if (!songs.length && !known(partyId, now)) return;
  update(partyId, (p) => { p.host = true; p.queue = songs; }, now);
}

/** The party started from this playlist (the host's page, as the playlist's other songs join its queue) */
export function notePartyPlaylist(partyId: string, playlistId: string, { now = Date.now() }: { now?: number } = {}) {
  if (playlistId) update(partyId, (p) => { p.playlistId = playlistId; }, now);
}

/** The parties, most recent first */
export const loadParties = () => read();

let recordCache: { raw: string | null; partyId: string; record: PartyRecord | null } | null = null;

/** This browser's record of the party going on under this code, or null (the same object while nothing changed) */
export function partyRecord(partyId: string, now = Date.now()): PartyRecord | null {
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return null; }
  if (recordCache && recordCache.raw === raw && recordCache.partyId === partyId) return recordCache.record;
  const record = read().find(p => p.partyId === partyId && now - (p.lastAt ?? 0) < SAME_PARTY_MS) ?? null;
  recordCache = { raw, partyId, record };
  return record;
}

/** The party's record, kept current while its songs play (the queue's Played list, Save as playlist) */
export function usePartyRecord(partyId: string | null | undefined): PartyRecord | null {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener(CHANGED, onChange);
      window.addEventListener('storage', onChange);
      return () => { window.removeEventListener(CHANGED, onChange); window.removeEventListener('storage', onChange); };
    },
    () => (partyId ? partyRecord(partyId) : null),
    () => null,
  );
}

/** The last party this browser hosted that played something, or null */
export function lastHostedParty(parties = read()): PartyRecord | null {
  return parties.find(p => p.host && p.songs.length > 0) ?? null;
}

/** Songs queued in it that never played */
// (`?? []`: a record comes from storage, and read() checks only its partyId and songs)
export const missedSongs = (party: PartyRecord): HistorySong[] => (party.queue ?? []).filter(q => !party.songs.some(s => s.songId === q.songId));

export const isLongParty = (party: PartyRecord | null): boolean => party !== null && (party.songs.length >= LONG_PARTY_SONGS || (party.lastAt - party.startedAt) >= LONG_PARTY_MS);

/**
 * The entry page mentions the last hosted party only when it left several
 * songs in the queue that never played, for a while after, and until its ✕:
 * a nudge to sing those, not an ad for the party (the user's call, 19 Oct).
 */
export const LEFTOVER_MIN = 3;
export const LEFTOVER_FOR_MS = 14 * 24 * 3600 * 1000;

/** That party, or null (an older party with leftovers does not count once a newer one was hosted) */
export function leftoverParty(parties = read(), now = Date.now()): PartyRecord | null {
  const party = lastHostedParty(parties);
  if (!party || party.dismissed || now - party.lastAt > LEFTOVER_FOR_MS) return null;
  return missedSongs(party).length >= LEFTOVER_MIN ? party : null;
}

/** Its ✕: not mentioned again (the songs stay in the history "For you" reads) */
export function dismissParty(partyId: string, startedAt: number) {
  write(read().map(p => (p.partyId === partyId && p.startedAt === startedAt ? { ...p, dismissed: true } : p)));
}

/** Every song this browser's parties played, most recent first, each once ("For you") */
export function historySongIds(parties = read(), limit = 100): string[] {
  const out: string[] = [];
  for (const p of parties) {
    for (let i = p.songs.length - 1; i >= 0; i--) {
      const id = p.songs[i].songId;
      if (!out.includes(id)) out.push(id);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * Start again: the songs after the first wait in sessionStorage until the
 * new party's page is in its party (takePendingQueue), the first is the song
 * the page opens with. `playlistId`: they are a playlist's (its Start), which
 * the party then remembers (notePartyPlaylist). `noSinger`: they join the
 * queue without a name, for the party to share out (the playlists' "Start
 * without singers"); otherwise they are the host's. `fresh`: they take the
 * queue's place (a playlist started in a party that still has songs queued
 * has "Start fresh" for it); otherwise they join what is there. `append`:
 * the whole list, for the end of the queue of a party that goes on as it is
 * (the playlists' "Add to queue": the page opens with no song of its own,
 * /sing/none, and takes up the party's).
 */
export function savePendingQueue(songs: readonly HistorySongInput[], { now = Date.now(), playlistId, noSinger, fresh, append }: { now?: number; playlistId?: string; noSinger?: boolean; fresh?: boolean; append?: boolean } = {}) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({
      at: now, songs: songs.map(songOf).filter(Boolean).slice(0, MAX_SONGS), ...(playlistId ? { playlistId } : {}), ...(noSinger ? { noSinger: true } : {}), ...(fresh ? { fresh: true } : {}),
      ...(append && !fresh ? { append: true } : {}),
    }));
  } catch { /* */ }
}

/** Are songs waiting to join the end of a party's queue (savePendingQueue's `append`)? The page that opens for
 *  them has no song to show until its party says what is on */
export function pendingQueueAppends(now = Date.now()): boolean {
  try {
    const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null') as { at?: number; append?: unknown } | null;
    return pending?.append === true && now - Number(pending.at) <= PENDING_MS;
  } catch { return false; }
}

/** The songs waiting for this party's queue (once: they are gone after), minus what it has already: what is queued
 *  (not with `fresh`, they take the queue's place) and the song that is on. That is the one the page opens with
 *  (`opensWith`, the list's first), not the one the party had before: a list started again after its second song
 *  has that song in its queue again. With `append` they join the queue's end while the party goes on, and the song
 *  on is the party's, unless its play is over. Also the playlist they came from, and whether they join without a
 *  singer's name */
export function takePendingQueue(party: PartyQueueState = {}, now = Date.now()): { songs: HistorySong[]; playlistId: string | null; noSinger: boolean; fresh: boolean; append: boolean } {
  const none = () => ({ songs: [], playlistId: null, noSinger: false, fresh: false, append: false });
  let pending: { at: number; songs: HistorySong[]; playlistId?: unknown; noSinger?: unknown; fresh?: unknown; append?: unknown } | null = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null');
    sessionStorage.removeItem(PENDING_KEY);
  } catch { return none(); }
  if (!pending || !Array.isArray(pending.songs) || now - pending.at > PENDING_MS) return none();
  const fresh = pending.fresh === true;
  const append = pending.append === true && !fresh;
  const on = append ? (party.currentSong?.ended === true ? null : party.currentSong?.songId) : party.opensWith || party.currentSong?.songId;
  const has = new Set([on, ...(fresh ? [] : party.queue ?? []).map(e => e.songId)].filter(Boolean));
  return {
    songs: pending.songs.filter(s => s?.songId && !has.has(s.songId)),
    playlistId: typeof pending.playlistId === 'string' && pending.playlistId ? pending.playlistId : null,
    noSinger: pending.noSinger === true,
    fresh,
    append,
  };
}
