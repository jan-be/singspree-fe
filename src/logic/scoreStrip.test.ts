import { describe, it, expect } from 'vitest';
import { boardOf, partSingers, rankSingers, withName } from './scoreStrip';

describe('boardOf', () => {
  it('whoever has a microphone on is there at 0 before their first note, a score that is there stays', () => {
    const scores = { Ann: { score: 900, cumulativeScore: 5000 } };
    const board = boardOf(scores, ['Ann', 'Bob']);
    expect(board).toEqual({ Ann: { score: 900, cumulativeScore: 5000 }, Bob: { score: 0 } });
    expect(rankSingers({ scores: board, live: {}, me: 'Bob' }).rows.map(r => [r.username, r.score])).toEqual([['Ann', 900], ['Bob', 0]]);
    expect(rankSingers({ scores: board, live: { Bob: 1000 }, me: 'Bob' }).rows.map(r => r.username)).toEqual(['Bob', 'Ann']);
  });

  it('a new song (no scores yet): everyone at 0; no microphone on: the board as it is', () => {
    expect(boardOf(null, new Set(['Bob']))).toEqual({ Bob: { score: 0 } });
    expect(boardOf(null, [])).toBeNull();
    const scores = { Ann: { score: 900 } };
    expect(boardOf(scores, ['Ann'])).toBe(scores);
    expect(boardOf({}, ['constructor'])).toEqual({ constructor: { score: 0 } });
  });
});

describe('withName', () => {
  it('adds and takes away, the same set where nothing changes', () => {
    const names = new Set(['Ann']);
    expect([...withName(names, 'Bob', true)]).toEqual(['Ann', 'Bob']);
    expect([...withName(names, 'Ann', false)]).toEqual([]);
    expect(withName(names, 'Ann', true)).toBe(names);
    expect(withName(names, 'Bob', false)).toBe(names);
  });
});

describe('rankSingers', () => {
  it('best first, the score that rode on the newest note winning over the board', () => {
    const { rows } = rankSingers({ scores: { Ann: { score: 900 }, Bob: { score: 2000 } }, live: { Ann: 2500 }, me: 'Bob' });
    expect(rows.map(r => [r.username, r.score, r.rank])).toEqual([['Ann', 2500, 1], ['Bob', 2000, 2]]);
  });

  it('a singer who only has a live score yet is on it; nobody sang: empty', () => {
    expect(rankSingers({ scores: null, live: { Cat: 10 }, me: 'x' }).rows.map(r => r.username)).toEqual(['Cat']);
    expect(rankSingers({ scores: {}, live: {}, me: 'x' }).rows).toEqual([]);
  });

  it('more than fit: the best, and your own place as the last chip', () => {
    const scores = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`p${i}`, { score: 1000 - i * 10 }]));
    const { rows } = rankSingers({ scores, live: {}, me: 'p9', max: 4 });
    expect(rows.map(r => `${r.username}#${r.rank}`)).toEqual(['p0#1', 'p1#2', 'p2#3', 'p9#10']);
    expect(rankSingers({ scores, live: {}, me: 'p1', max: 4 }).rows.map(r => r.username)).toEqual(['p0', 'p1', 'p2', 'p3']);
  });

  it('in a crowd: who the server put on screen, and your rank among everyone', () => {
    const lanes = { pinned: ['Ann'], spotlight: ['Bob', 'Cat'] };
    const live = { Ann: 500, Bob: 4000, Cat: 3000, Me: 100 };
    const out = rankSingers({ scores: {}, live, lanes, standing: { rank: 57, total: 200, score: 100 }, me: 'Me' });
    expect(out.rows.map(r => r.username)).toEqual(['Bob', 'Cat', 'Ann']);
    expect(out.mine).toEqual({ rank: 57, total: 200, score: 100 });
  });

  it('the key only moves when who is shown or the order changes, not with every point', () => {
    const a = rankSingers({ scores: {}, live: { Ann: 100, Bob: 50 }, me: 'Ann' });
    const b = rankSingers({ scores: {}, live: { Ann: 180, Bob: 60 }, me: 'Ann' });
    const c = rankSingers({ scores: {}, live: { Ann: 180, Bob: 200 }, me: 'Ann' });
    expect(b.key).toBe(a.key);
    expect(c.key).not.toBe(a.key);
  });
});

describe('partSingers', () => {
  const base = { parts: { Ann: 2, Bob: 1, Cid: 2, Me: 2 }, scores: { Ann: {}, Bob: {} }, live: { Cid: 40 }, me: 'Me', here: [] };
  it('everyone who sings, under the part that is theirs', () => {
    expect(partSingers({ ...base, part: 1 })).toEqual(['Bob']);
    expect(partSingers({ ...base, part: 2 })).toEqual(['Ann', 'Cid']); // (Me only watches)
  });
  it('whoever has a microphone on here before their first note, you first', () => {
    expect(partSingers({ ...base, part: 2, here: ['Me', 'Mic 2'] })).toEqual(['Me', 'Ann', 'Cid']);
    expect(partSingers({ ...base, part: 1, here: ['Me', 'Mic 2'] })).toEqual(['Bob', 'Mic 2']); // (no part told yet: the first)
  });
  it('in a crowd only those the server puts on the screen', () => {
    expect(partSingers({ ...base, part: 2, lanes: { pinned: ['Cid'], spotlight: ['Bob'] } })).toEqual(['Cid']);
  });
});
