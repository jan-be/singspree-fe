import { assert, describe, test, expect, beforeEach, vi } from 'vitest';
import {
  notePartySong, notePartySingers, notePartyQueue, loadParties, lastHostedParty, missedSongs,
  isLongParty, leftoverParty, dismissParty, LEFTOVER_FOR_MS, historySongIds, savePendingQueue, takePendingQueue, pendingQueueAppends,
  notePartyPlaylist, partyRecord, partiedBefore,
} from './partyHistory';

// vitest runs in node: minimal storage stand-ins
const store = () => {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: unknown) => { items.set(k, String(v)); },
    removeItem: (k: string) => { items.delete(k); },
    clear: () => items.clear(),
  };
};
vi.stubGlobal('localStorage', store());
vi.stubGlobal('sessionStorage', store());

/** The last hosted party, which the test has just made */
function hosted() {
  const party = lastHostedParty();
  assert(party, 'no hosted party');
  return party;
}

const song = (id: string) => ({ songId: id, artist: `Artist ${id}`, title: `Title ${id}`, videoId: `v${id}`, extra: 'dropped' });
const T = Date.parse('2026-10-18T19:00:00Z');
const MIN = 60_000;

describe('partyHistory', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

  test('a hosted party: its songs once each, who sang, and what was left in the queue', () => {
    notePartySong('K7QX', song('a'), { host: true, me: 'Host', now: T });
    notePartyQueue('K7QX', [song('b'), song('c'), { songId: null, title: 'being charted', job: { id: 3 } }], { now: T + MIN });
    notePartySong('K7QX', song('b'), { host: true, me: 'Host', now: T + 4 * MIN });
    notePartySong('K7QX', song('a'), { host: true, me: 'Host', now: T + 8 * MIN }); // again
    notePartySingers('K7QX', ['Host', 'Anna'], { now: T + 9 * MIN });
    notePartySingers('K7QX', ['Ben', 'Anna', ''], { now: T + 10 * MIN });
    notePartyQueue('K7QX', [song('c'), song('d')], { now: T + 11 * MIN });

    const party = hosted();
    expect(party.songs).toEqual([
      { songId: 'a', artist: 'Artist a', title: 'Title a', videoId: 'va' },
      { songId: 'b', artist: 'Artist b', title: 'Title b', videoId: 'vb' },
    ]);
    expect(party.singers).toEqual(['Host', 'Anna', 'Ben']);
    expect(missedSongs(party).map(s => s.songId)).toEqual(['c', 'd']);
    expect(party.startedAt).toBe(T);
    expect(party.lastAt).toBe(T + 11 * MIN);
  });

  test("a joiner's party is history for For you, not a party to start again", () => {
    notePartySong('ZZZZ', song('j'), { host: false, now: T });
    expect(lastHostedParty()).toBe(null);
    expect(historySongIds()).toEqual(['j']);
  });

  test('the same code hours later is another party; the most recent comes first', () => {
    notePartySong('K7QX', song('a'), { host: true, now: T });
    notePartySong('K7QX', song('b'), { host: true, now: T + 7 * 60 * MIN });
    expect(loadParties().map(p => p.songs.map(s => s.songId).join())).toEqual(['b', 'a']);
    // singers only ever go to a party that is on; an empty queue makes no party
    notePartySingers('OLD1', ['Anna'], { now: T });
    notePartyQueue('OLD1', [], { now: T });
    expect(loadParties()).toHaveLength(2);
  });

  test("the host's queue may come before the first song (Start again fills it as the party opens)", () => {
    notePartyQueue('NEW1', [song('b')], { now: T });
    notePartySong('NEW1', song('a'), { host: true, now: T + MIN });
    const party = hosted();
    expect([party.partyId, party.songs.map(s => s.songId), missedSongs(party).map(s => s.songId)]).toEqual(['NEW1', ['a'], ['b']]);
  });

  test('historySongIds: most recent first across parties, each once', () => {
    notePartySong('P1', song('a'), { now: T });
    notePartySong('P1', song('b'), { now: T + MIN });
    notePartySong('P2', song('c'), { now: T + 2 * MIN });
    notePartySong('P2', song('a'), { now: T + 3 * MIN });
    expect(historySongIds()).toEqual(['a', 'c', 'b']);
  });

  test('long parties, and at most ten kept', () => {
    for (let i = 0; i < 5; i++) notePartySong('LONG', song(`s${i}`), { host: true, now: T + i * MIN });
    expect(isLongParty(lastHostedParty())).toBe(true);
    notePartySong('SHRT', song('x'), { host: true, now: T + 10 * MIN });
    expect(isLongParty(lastHostedParty())).toBe(false);
    for (let i = 0; i < 12; i++) notePartySong(`P${i}`, song('y'), { now: T + (20 + i) * MIN });
    expect(loadParties()).toHaveLength(10);
  });

  test('the home page mentions only the last hosted party, only with 3+ unsung songs, for two weeks, until its ✕', () => {
    notePartySong('P1', song('a'), { host: true, now: T });
    notePartyQueue('P1', [song('b'), song('c')], { now: T + MIN });
    expect(leftoverParty(loadParties(), T + 2 * MIN)).toBe(null); // two left: not several
    notePartyQueue('P1', [song('b'), song('c'), song('d')], { now: T + 2 * MIN });
    expect(leftoverParty(loadParties(), T + 3 * MIN)?.partyId).toBe('P1');
    expect(leftoverParty(loadParties(), T + 2 * MIN + LEFTOVER_FOR_MS + 1)).toBe(null); // too long ago
    // a joiner's party changes nothing; a newer hosted one without leftovers ends the mention
    notePartySong('P2', song('x'), { host: false, now: T + 10 * MIN });
    expect(leftoverParty(loadParties(), T + 11 * MIN)?.partyId).toBe('P1');
    notePartySong('P3', song('y'), { host: true, now: T + 20 * MIN });
    expect(leftoverParty(loadParties(), T + 21 * MIN)).toBe(null);
  });

  test('its ✕ stops the mention for that party, and its songs stay history', () => {
    notePartySong('P1', song('a'), { host: true, now: T });
    notePartyQueue('P1', [song('b'), song('c'), song('d')], { now: T + MIN });
    const p = leftoverParty(loadParties(), T + 2 * MIN);
    assert(p, 'no leftover party');
    dismissParty(p.partyId, p.startedAt);
    expect(leftoverParty(loadParties(), T + 2 * MIN)).toBe(null);
    expect(historySongIds()).toEqual(['a']);
  });

  test('broken or blocked storage keeps nothing and throws nothing', () => {
    localStorage.setItem('singspree_parties', '{not json');
    expect(loadParties()).toEqual([]);
    const real = globalThis.localStorage;
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    try {
      expect(() => notePartySong('K7QX', song('a'), { host: true })).not.toThrow();
      expect(lastHostedParty()).toBe(null);
    } finally {
      vi.stubGlobal('localStorage', real);
    }
  });
});

describe('pending queue (Start again)', () => {
  beforeEach(() => sessionStorage.clear());

  test('taken once, without what the party already has', () => {
    savePendingQueue([song('b'), song('c'), song('d')], { now: T });
    expect(takePendingQueue({ currentSong: { songId: 'b' }, queue: [song('d')] }, T + MIN)).toEqual({ songs: [{ songId: 'c', artist: 'Artist c', title: 'Title c', videoId: 'vc' }], playlistId: null, noSinger: false, fresh: false, append: false });
    expect(takePendingQueue({}, T + MIN)).toEqual({ songs: [], playlistId: null, noSinger: false, fresh: false, append: false });
  });

  test('a stale one is dropped', () => {
    savePendingQueue([song('b')], { now: T, playlistId: 'p1' });
    expect(takePendingQueue({}, T + 11 * MIN)).toEqual({ songs: [], playlistId: null, noSinger: false, fresh: false, append: false });
  });

  test("a playlist's songs say which playlist they are", () => {
    savePendingQueue([song('b')], { now: T, playlistId: 'p1' });
    expect(takePendingQueue({}, T + MIN).playlistId).toBe('p1');
  });

  test('started without singers, they say so (once)', () => {
    savePendingQueue([song('b')], { now: T, playlistId: 'p1', noSinger: true });
    expect(takePendingQueue({}, T + MIN)).toMatchObject({ playlistId: 'p1', noSinger: true });
    savePendingQueue([song('b')], { now: T });
    expect(takePendingQueue({}, T + MIN).noSinger).toBe(false);
  });

  test("a playlist started fresh takes the queue's place: its songs are not held back by what was queued", () => {
    savePendingQueue([song('b'), song('c'), song('d')], { now: T, playlistId: 'p1', fresh: true });
    const taken = takePendingQueue({ currentSong: { songId: 'b' }, queue: [song('d'), song('x')] }, T + MIN);
    expect(taken.fresh).toBe(true);
    expect(taken.songs.map(s => s.songId)).toEqual(['c', 'd']); // (b is on already)
    savePendingQueue([song('b')], { now: T });
    expect(takePendingQueue({}, T + MIN).fresh).toBe(false);
  });

  test('a playlist added to the queue: the whole list, minus what is queued and the song that is on', () => {
    savePendingQueue([song('a'), song('b'), song('c'), song('d')], { now: T, playlistId: 'p1', append: true });
    expect(pendingQueueAppends(T + MIN)).toBe(true);
    const taken = takePendingQueue({ currentSong: { songId: 'a', ended: false }, queue: [song('c'), song('x')] }, T + MIN);
    expect(taken).toMatchObject({ append: true, fresh: false, playlistId: 'p1' });
    expect(taken.songs.map(s => s.songId)).toEqual(['b', 'd']);
    expect(pendingQueueAppends(T + MIN)).toBe(false); // (taken)
  });

  test('added to the queue after a song that is over: that song may come again', () => {
    savePendingQueue([song('a'), song('b')], { now: T, append: true });
    expect(takePendingQueue({ currentSong: { songId: 'a', ended: true }, queue: [] }, T + MIN).songs.map(s => s.songId)).toEqual(['a', 'b']);
    // (started, not added: the song on is the list's first, whatever its play)
    savePendingQueue([song('a'), song('b')], { now: T });
    expect(takePendingQueue({ currentSong: { songId: 'a', ended: true }, queue: [] }, T + MIN).songs.map(s => s.songId)).toEqual(['b']);
  });

  test('started in a party that last sang one of its songs: that song is queued again, the one the page opens with is not', () => {
    for (const fresh of [false, true]) {
      savePendingQueue([song('b'), song('c')], { now: T, fresh });
      expect(takePendingQueue({ currentSong: { songId: 'b', ended: true }, opensWith: 'a', queue: [] }, T + MIN).songs.map(s => s.songId)).toEqual(['b', 'c']);
      savePendingQueue([song('a'), song('b')], { now: T, fresh });
      expect(takePendingQueue({ currentSong: null, opensWith: 'a', queue: [] }, T + MIN).songs.map(s => s.songId)).toEqual(['b']);
    }
    // (added to the queue, the page opens with no song of its own: the party's counts)
    savePendingQueue([song('a'), song('b')], { now: T, append: true });
    expect(takePendingQueue({ currentSong: { songId: 'a', ended: false }, opensWith: 'none', queue: [] }, T + MIN).songs.map(s => s.songId)).toEqual(['b']);
  });

  test('songs that only wait to be started are not ones to add; a stale list adds nothing', () => {
    savePendingQueue([song('b')], { now: T });
    expect(pendingQueueAppends(T + MIN)).toBe(false);
    savePendingQueue([song('b')], { now: T, append: true });
    expect(pendingQueueAppends(T + 11 * MIN)).toBe(false);
    expect(takePendingQueue({}, T + 11 * MIN).append).toBe(false);
  });
});

describe('partiedBefore (the party page tour is for a first party)', () => {
  beforeEach(() => localStorage.clear());

  test('no history, or only this party (also from a reload), is a first party', () => {
    expect(partiedBefore('NEW1', T)).toBe(false);
    notePartySong('NEW1', song('a'), { now: T });
    expect(partiedBefore('NEW1', T + 10 * MIN)).toBe(false);
  });

  test('another party, or the same code long ago, is not', () => {
    notePartySong('OLD1', song('a'), { now: T });
    expect(partiedBefore('NEW1', T + 10 * MIN)).toBe(true);
    localStorage.clear();
    notePartySong('SAME', song('a'), { now: T });
    expect(partiedBefore('SAME', T + 24 * 60 * MIN)).toBe(true);
  });
});

describe('the party record (Played, the playlist it started from)', () => {
  beforeEach(() => localStorage.clear());

  test('the songs played and the playlist, for the party going on under the code', () => {
    notePartySong('PL1', song('a'), { host: true, now: T });
    notePartyPlaylist('PL1', 'list-1', { now: T + MIN });
    notePartySong('PL1', song('b'), { host: true, now: T + 5 * MIN });
    const record = partyRecord('PL1', T + 6 * MIN);
    expect(record?.songs.map(s => s.songId)).toEqual(['a', 'b']);
    expect(record?.playlistId).toBe('list-1');
    // nothing changed: the same object (what useSyncExternalStore needs)
    expect(partyRecord('PL1', T + 6 * MIN)).toBe(record);
    // the same code a day later is another party
    notePartySong('OTHER', song('c'), { now: T + 30 * 60 * MIN });
    expect(partyRecord('PL1', T + 30 * 60 * MIN)).toBe(null);
  });
});
