import { afterEach, assert, describe, expect, it, vi } from 'vitest';
import { ApiError } from './authApi';
import { chartOffer, etaWords, forgetChartAccess, getChartAccess, newerJob, progressAt, reasonKey, stageKey, startErrorKey, waitForChartJob, type ChartJob, type ChartJobStatus } from './chartJobs';

/** The next of a fake server's answers (a test that runs out of them fails) */
function next<T>(list: T[]): T {
  const x = list.shift();
  assert(x !== undefined, 'no more answers');
  return x;
}

describe('waitForChartJob', () => {
  it('reports each change once and resolves with the finished job', async () => {
    const states: ChartJobStatus[] = ['queued', 'queued', 'downloading', 'generating', 'generating', 'done'];
    const seen: string[] = [];
    const job = await waitForChartJob(7, {
      getJob: async () => ({ id: 7, status: next(states), songId: states.length ? null : 'abc' }),
      onUpdate: (j) => seen.push(j.status), sleep: async () => {},
    });
    expect(seen).toEqual(['queued', 'downloading', 'generating', 'done']);
    expect(job.songId).toBe('abc');
  });

  it('reports a new stage, place in line or time left within a status', async () => {
    const copies: ChartJob[] = [
      { id: 7, status: 'queued', progress: { stage: 'queued', position: 2, eta: 300 } },
      { id: 7, status: 'queued', progress: { stage: 'queued', position: 1, eta: 200 } },
      { id: 7, status: 'generating', progress: { stage: 'separate', eta: 120 } },
      { id: 7, status: 'generating', progress: { stage: 'separate', eta: 120 } },
      { id: 7, status: 'generating', progress: { stage: 'separate', eta: 100 } },
      { id: 7, status: 'generating', progress: { stage: 'notes', eta: 30 } },
      { id: 7, status: 'done', songId: 'x', progress: { stage: 'done' } },
    ];
    const seen: string[] = [];
    await waitForChartJob(7, { getJob: async () => next(copies), onUpdate: j => seen.push(`${j.progress?.stage}:${j.progress?.position ?? j.progress?.eta ?? ''}`), sleep: async () => {} });
    expect(seen).toEqual(['queued:2', 'queued:1', 'separate:120', 'separate:100', 'notes:30', 'done:']);
  });

  it('rides out network hiccups and a restarting backend, but not real errors', async () => {
    const hiccups = [new ApiError('network', 'x', 0), new ApiError('backend_away', 'x', 503), new ApiError('rate_limited', 'x', 429)];
    const job = await waitForChartJob(7, {
      getJob: async () => { if (hiccups.length) throw next(hiccups); return { id: 7, status: 'failed', error: 'download' }; },
      sleep: async () => {},
    });
    expect(job.status).toBe('failed');
    await expect(waitForChartJob(7, { getJob: async () => { throw new ApiError('not_found', 'x', 404); }, sleep: async () => {} }))
      .rejects.toMatchObject({ code: 'not_found' });
  });

  it('stops when aborted', async () => {
    const c = new AbortController();
    const p = waitForChartJob(7, { getJob: async () => ({ id: 7, status: 'generating' }), signal: c.signal, sleep: async () => { c.abort(); } });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('words for a job', () => {
  it('the stage now running, also from a backend or generator that reports none', () => {
    expect(stageKey({ status: 'queued', progress: { stage: 'queued', position: 2 } })).toBe('queued');
    expect(stageKey({ status: 'generating', progress: { stage: 'transcribe' } })).toBe('transcribe');
    expect(stageKey({ status: 'generating', progress: { stage: 'pitch' } })).toBe('pitch');
    expect(stageKey({ status: 'generating', progress: { stage: 'generating' } })).toBe('generating');
    expect(stageKey({ status: 'generating' })).toBe('generating');
    expect(stageKey({ status: 'downloading' })).toBe('download');
    expect(stageKey({ status: 'generating', progress: { stage: 'something new' } })).toBe('generating');
    expect(stageKey({ status: 'done' })).toBe('done');
    expect(stageKey({ status: 'failed' })).toBe(null);
    expect(reasonKey({ status: 'rejected' })).toBe('rejected');
    expect(reasonKey({ status: 'failed', error: 'live' })).toBe('live');
    expect(reasonKey({ status: 'failed', error: 'download' })).toBe('failed');
  });

  it('the time left in round numbers', () => {
    expect(etaWords(null)).toBe(null);
    expect(etaWords(4)).toEqual({ key: 'almost', count: 0 });
    expect(etaWords(31)).toEqual({ key: 'seconds', count: 40 });
    expect(etaWords(55)).toEqual({ key: 'minutes', count: 1 });
    expect(etaWords(100)).toEqual({ key: 'minutes', count: 2 });
    expect(etaWords(185)).toEqual({ key: 'minutes', count: 3 });
  });
});

describe('progressAt', () => {
  const job = { status: 'generating', progress: { stage: 'separate', fraction: 0.4, eta: 60 } };

  it('moves on between reports at the pace the estimate predicts, and stops short of the end', () => {
    expect(progressAt(job, 0)).toEqual({ fraction: 0.4, eta: 60 });
    const half = progressAt(job, 30_000);
    expect(half.eta).toBe(30);
    expect(half.fraction).toBeCloseTo(0.7, 5);
    expect(progressAt(job, 600_000)).toEqual({ fraction: 0.99, eta: 0 });
  });

  it('a queued job only counts down; done is full; no report is no bar', () => {
    expect(progressAt({ status: 'queued', progress: { stage: 'queued', fraction: 0, eta: 100 } }, 10_000)).toEqual({ fraction: 0, eta: 90 });
    expect(progressAt({ status: 'done' }, 0)).toEqual({ fraction: 1, eta: 0 });
    expect(progressAt({ status: 'generating' }, 5000)).toEqual({ fraction: 0, eta: null });
  });

  it('of two copies the newer one wins', () => {
    const a = { id: 1, at: 5 }, b = { id: 1, at: 9 };
    expect(newerJob(a, b)).toBe(b);
    expect(newerJob(b, a)).toBe(b);
    expect(newerJob(null, a)).toBe(a);
  });
});

describe('getChartAccess', () => {
  afterEach(() => { vi.unstubAllGlobals(); forgetChartAccess(); });
  it('keeps an old server\'s 404 as its answer, but asks again after a restarting backend\'s 503', async () => {
    const answers = [
      { ok: false, status: 503, json: async () => ({ success: false, code: 'backend_away' }) },
      { ok: true, status: 200, json: async () => ({ success: true, enabled: true, access: 'everyone', maxPending: 2 }) },
      { ok: false, status: 404 },
    ];
    vi.stubGlobal('fetch', async () => next(answers));
    expect((await getChartAccess()).access).toBe('admins');
    expect(await getChartAccess()).toEqual({ enabled: true, access: 'everyone', maxPending: 2 });
    forgetChartAccess();
    expect((await getChartAccess()).access).toBe('admins');
    expect((await getChartAccess()).access).toBe('admins'); // (not asked again: no answers left)
  });
});

describe('chartOffer: the one switch, as the backend reports it', () => {
  const admin = { isAdmin: true }, user = { isAdmin: false };
  it('admins only: admins get the button, nobody else anything', () => {
    const access = { enabled: true, access: 'admins' };
    expect(chartOffer(access, admin)).toBe('offer');
    expect(chartOffer(access, user)).toBe(null);
    expect(chartOffer(access, null)).toBe(null);
  });
  it('everyone: signed-in users get the button, signed-out ones a sign-in link', () => {
    const access = { enabled: true, access: 'everyone' };
    expect(chartOffer(access, user)).toBe('offer');
    expect(chartOffer(access, null)).toBe('signIn');
  });
  it('switched off or not known yet: nothing', () => {
    expect(chartOffer({ enabled: false, access: 'everyone' }, admin)).toBe(null);
    expect(chartOffer({ enabled: true, access: 'off' }, admin)).toBe(null);
    expect(chartOffer(null, admin)).toBe(null);
  });
});

describe('startErrorKey', () => {
  const refused = (code: string) => startErrorKey(new ApiError(code, 'English', 400));
  it('has words for each refusal, the general ones for what it does not know', () => {
    expect(['rate_limited', 'forbidden', 'download', 'bad_video'].map(refused)).toEqual(['tooMany', 'unavailable', 'notRead', 'badVideo']);
    expect(refused('limit_user')).toBe('limitUser');
    expect(refused('something_new')).toBe('failed');
    expect(startErrorKey(new Error('x'))).toBe('failed');
  });
});
