import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getBlocks: vi.fn(async () => [] as { username: string; avatar: string | null }[]),
  putBlock: vi.fn(async () => ({})),
  deleteBlock: vi.fn(async () => ({})),
}));
vi.mock('./authApi', () => api);
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));

import { blockKey, blockPerson, blocksNow, readBlocks, unblockPerson } from './blocks';

const bob = { username: 'Bob', avatar: '/users/9/avatar?v=1' };
const cat = { username: 'Cat', avatar: null };
const names = () => blocksNow().list.map(p => p.username);
const settled = () => new Promise(resolve => setTimeout(resolve, 0));

/** localStorage as far as the list uses it */
function storage(initial: Record<string, string> = {}) {
  const kept = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => { kept.set(k, v); },
    removeItem: (k: string) => { kept.delete(k); },
  });
  return kept;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getBlocks.mockResolvedValue([]);
  api.putBlock.mockResolvedValue({});
  storage();
  readBlocks('nobody-yet'); // another owner than any test's, so each test reads anew
});

describe('blocks without an account', () => {
  it('are kept in this browser, the latest first, and never sent anywhere', async () => {
    const kept = storage();
    readBlocks(null);
    await blockPerson(bob);
    await blockPerson(cat);
    expect(names()).toEqual(['Cat', 'Bob']);
    expect(JSON.parse(kept.get('singspree_blocked') ?? '[]')).toEqual([cat, bob]);
    expect(api.putBlock).not.toHaveBeenCalled();
  });

  it('are there again on the next page', () => {
    storage({ singspree_blocked: JSON.stringify([bob]) });
    readBlocks(null);
    expect(names()).toEqual(['Bob']);
  });

  it('blocking twice, in any spelling, is one entry', async () => {
    readBlocks(null);
    await blockPerson(bob);
    await blockPerson({ username: 'BOB', avatar: null });
    expect(names()).toEqual(['BOB']);
  });

  it('unblocking the last one leaves nothing behind', async () => {
    const kept = storage({ singspree_blocked: JSON.stringify([bob]) });
    readBlocks(null);
    await unblockPerson('bob');
    expect(names()).toEqual([]);
    expect(kept.has('singspree_blocked')).toBe(false);
  });

  it('what is not a list of people is no list', () => {
    storage({ singspree_blocked: '{"username":"Bob"}' });
    readBlocks(null);
    expect(names()).toEqual([]);
    storage({ singspree_blocked: JSON.stringify([null, { username: 5 }, { username: '' }, { username: 'Dee', avatar: 7 }]) });
    readBlocks('someone');
    readBlocks(null);
    expect(blocksNow().list).toEqual([{ username: 'Dee', avatar: null }]);
  });
});

describe('an account\'s blocks', () => {
  it('come from the server, not from the browser', async () => {
    storage({ singspree_blocked: JSON.stringify([cat]) });
    api.getBlocks.mockResolvedValue([bob]);
    readBlocks('4');
    expect(names()).toEqual([]);
    await settled();
    expect(names()).toEqual(['Bob']);
  });

  it('are sent to the server and leave the browser\'s own list alone', async () => {
    const kept = storage();
    readBlocks('4');
    await settled();
    await blockPerson(bob);
    expect(api.putBlock).toHaveBeenCalledWith('Bob');
    expect(names()).toEqual(['Bob']);
    expect(kept.has('singspree_blocked')).toBe(false);
    await unblockPerson('Bob');
    expect(api.deleteBlock).toHaveBeenCalledWith('Bob');
    expect(names()).toEqual([]);
  });

  it('a refusal changes nothing', async () => {
    readBlocks('4');
    await settled();
    api.putBlock.mockRejectedValue(Object.assign(new Error('full'), { code: 'limit' }));
    await expect(blockPerson(bob)).rejects.toMatchObject({ code: 'limit' });
    expect(names()).toEqual([]);
  });

  it('a list that arrives after signing out is not shown', async () => {
    let arrive: (list: typeof bob[]) => void = () => {};
    api.getBlocks.mockReturnValue(new Promise(resolve => { arrive = resolve; }));
    readBlocks('4');
    readBlocks(null);
    arrive([bob]);
    await settled();
    expect(names()).toEqual([]);
  });
});

describe('blockKey', () => {
  it('compares names as the server does', () => {
    expect(blockKey('BoB')).toBe(blockKey('bob'));
    expect(blockKey('Bob')).not.toBe(blockKey('Bobby'));
  });
});

describe('an account\'s list that is slow or fails', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('keeps what was blocked and unblocked while it was on its way', async () => {
    let arrive: (list: { username: string; avatar: string | null }[]) => void = () => {};
    api.getBlocks.mockReturnValue(new Promise(resolve => { arrive = resolve; }));
    readBlocks('4');
    await blockPerson(bob);
    await blockPerson({ username: 'Dee', avatar: null });
    await unblockPerson('cat');
    arrive([cat, { username: 'BOB', avatar: null }, { username: 'Eve', avatar: null }]);
    await settled();
    expect(names()).toEqual(['Dee', 'Bob', 'Eve']);
  });

  it('is asked for again, a few times at most', async () => {
    vi.useFakeTimers();
    api.getBlocks.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([bob]);
    readBlocks('4');
    await vi.advanceTimersByTimeAsync(4_000);
    expect(names()).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(names()).toEqual(['Bob']);

    api.getBlocks.mockClear();
    api.getBlocks.mockRejectedValue(new Error('offline'));
    readBlocks('5');
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(api.getBlocks).toHaveBeenCalledTimes(4);
  });

  it('is not asked for again once someone else is here', async () => {
    vi.useFakeTimers();
    api.getBlocks.mockClear();
    api.getBlocks.mockRejectedValue(new Error('offline'));
    readBlocks('4');
    await vi.advanceTimersByTimeAsync(100);
    readBlocks(null);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(api.getBlocks).toHaveBeenCalledTimes(1);
  });
});
