import { describe, expect, it } from 'vitest';
import { everyVoice, isKeptSolo, keepSolo, partFor, type PartVoices } from './voices';

const parts = (voices: PartVoices) => [partFor('male', voices), partFor('female', voices)];

describe('the part of a duet a voice gets', () => {
  it('is the one of the same voice in the original', () => {
    expect(parts({ 1: 'male', 2: 'female' })).toEqual([1, 2]);
    expect(parts({ 1: 'female', 2: 'male' })).toEqual([2, 1]);
  });
  it('is what the other one leaves, where only one of them says', () => {
    expect(parts({ 1: 'female', 2: 'mixed' })).toEqual([2, 1]);
    expect(parts({ 1: 'mixed', 2: 'male' })).toEqual([2, 1]);
    expect(parts({ 1: null, 2: 'female' })).toEqual([1, 2]);
    expect(parts({ 1: 'female' })).toEqual([2, 1]);
  });
  it('is the second for a woman between two men, and for a man between two women', () => {
    expect(parts({ 1: 'male', 2: 'male' })).toEqual([1, 2]);
    expect(parts({ 1: 'female', 2: 'female' })).toEqual([2, 1]);
  });
  it('is one each between groups or singers nobody knows', () => {
    expect(parts({ 1: 'mixed', 2: 'mixed' })).toEqual([1, 2]);
    expect(parts({})).toEqual([1, 2]);
  });
});

describe('everyone\'s voice', () => {
  it('is the one they picked', () => {
    expect(everyVoice([['', 'female'], ['b', 'female']])).toEqual({ '': 'female', b: 'female' });
  });
  it('is the one fewer have for those who did not', () => {
    expect(everyVoice([['', null]])).toEqual({ '': 'male' });
    expect(everyVoice([['', null], ['b', undefined]])).toEqual({ '': 'male', b: 'female' });
    expect(everyVoice([['', null], ['b', 'male']])).toEqual({ '': 'female', b: 'male' });
  });
});

describe('a duet that was switched off', () => {
  it('stays off for that song only, until it is switched on again', () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
    expect(isKeptSolo('a', storage)).toBe(false);
    keepSolo('a', storage);
    expect([isKeptSolo('a', storage), isKeptSolo('b', storage)]).toEqual([true, false]);
    keepSolo(null, storage);
    expect(isKeptSolo('a', storage)).toBe(false);
  });
});
