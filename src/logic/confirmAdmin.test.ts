import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmed, confirmWith } from './confirmAdmin';

const refusal = Object.assign(new Error('Confirm that it is you first'), { code: 'confirm_needed' });
/** An action refused until `proof.given` */
const guarded = (proof: { given: boolean }) => vi.fn(async () => { if (!proof.given) throw refusal; return 'done'; });

afterEach(() => { confirmWith(null); vi.useRealTimers(); });

describe('confirmed', () => {
  it('asks when the backend wants a proof, then does what was refused', async () => {
    const proof = { given: false };
    const ask = vi.fn(async () => { proof.given = true; return true; });
    confirmWith(ask);
    const action = guarded(proof);
    expect(await confirmed(action)).toBe('done');
    expect(action).toHaveBeenCalledTimes(2);
    expect(await confirmed(action)).toBe('done');
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('dismissed: the refusal is the answer, and nothing is tried again', async () => {
    confirmWith(async () => false);
    const action = guarded({ given: false });
    await expect(confirmed(action)).rejects.toBe(refusal);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('a proof the home site hears of a moment later still counts', async () => {
    vi.useFakeTimers();
    const proof = { given: false };
    confirmWith(async () => { setTimeout(() => { proof.given = true; }, 900); return true; });
    const done = confirmed(guarded(proof));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await done).toBe('done');
  });

  it('a proof that did not count is not asked for over and over', async () => {
    vi.useFakeTimers();
    const ask = vi.fn(async () => true);
    confirmWith(ask);
    const refusedStill = expect(confirmed(guarded({ given: false }))).rejects.toBe(refusal);
    await vi.advanceTimersByTimeAsync(10_000);
    await refusedStill;
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('two refused at once ask one question', async () => {
    const proof = { given: false };
    const ask = vi.fn(async () => { await Promise.resolve(); proof.given = true; return true; });
    confirmWith(ask);
    expect(await Promise.all([confirmed(guarded(proof)), confirmed(guarded(proof))])).toEqual(['done', 'done']);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('any other failure goes straight through', async () => {
    const ask = vi.fn(async () => true);
    confirmWith(ask);
    const other = Object.assign(new Error('no'), { code: 'forbidden' });
    await expect(confirmed(async () => { throw other; })).rejects.toBe(other);
    expect(ask).not.toHaveBeenCalled();
  });
});
