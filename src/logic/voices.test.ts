import { describe, expect, it } from 'vitest';
import type { Translate } from '../types/i18n';
import { choiceOf, partFor, partOrder, partSign, partText, voicesOf, type PartVoices } from './voices';

const t = ((key: string, o?: { n: number }) => ({ 'voice.male': 'Male voice', 'voice.female': 'Female voice', 'voice.mixed': 'Mixed voices', 'voice.unknown': `Voice ${o?.n}` })[key]) as unknown as Translate;
const both = (voices: PartVoices | null) => ([1, 2] as const).map(part => partText(t, part, voices).replace(/\u00A0/g, ' '));

describe('the names of a duet\'s parts', () => {
  it('are whose voices they are', () => {
    expect(both({ 1: 'male', 2: 'female' })).toEqual(['Male voice', 'Female voice']);
    expect(both({ 1: 'female', 2: 'mixed' })).toEqual(['Female voice', 'Mixed voices']);
  });
  it('are numbered where both are one, or nobody knows', () => {
    expect(both({ 1: 'male', 2: 'male' })).toEqual(['Male voice 1', 'Male voice 2']);
    expect(both({ 1: 'mixed', 2: 'mixed' })).toEqual(['Mixed voices 1', 'Mixed voices 2']);
    expect(both(null)).toEqual(['Voice 1', 'Voice 2']);
    expect(both(voicesOf({ 1: { name: 'Kiki Dee', voice: 'female' } }))).toEqual(['Female voice', 'Voice 2']);
  });
  it('have a short form', () => {
    expect([partSign(1, { 1: 'male', 2: 'male' }), partSign(2, { 1: 'male', 2: 'female' }), partSign(2, null)]).toEqual(['♂\uFE0E1', '♀\uFE0E', 'P2']);
  });
  it('come with the male voice first, else in the song\'s order', () => {
    expect(partOrder({ 1: 'female', 2: 'male' })).toEqual([2, 1]);
    expect(partOrder({ 1: 'female', 2: 'female' })).toEqual([1, 2]);
    expect(partOrder({ 1: null, 2: 'female' })).toEqual([2, 1]);
    expect(partOrder({})).toEqual([1, 2]);
  });
});

describe('the voice a singer picked', () => {
  it('gives them the part that is theirs', () => {
    expect(partFor('female', { 1: 'male', 2: 'female' })).toBe(2);
    expect(partFor('male', { 1: 'female', 2: 'male' })).toBe(2);
    expect(partFor('female', { 1: 'male', 2: 'mixed' })).toBe(2);
    expect(partFor('female', { 1: null, 2: 'male' })).toBe(1);
  });
  it('decides nothing where both would do, neither, or none was picked', () => {
    expect(partFor('male', { 1: 'male', 2: 'male' })).toBeNull();
    expect(partFor('female', { 1: 'male', 2: 'male' })).toBeNull();
    expect(partFor('male', {})).toBeNull();
    expect(partFor(null, { 1: 'male', 2: 'female' })).toBeNull();
  });
  it('is read from the part taken only between a man\'s and a woman\'s', () => {
    expect(choiceOf(2, { 1: 'male', 2: 'female' })).toBe('female');
    expect(choiceOf(1, { 1: 'male', 2: 'male' })).toBeNull();
    expect(choiceOf(1, { 1: 'male', 2: 'mixed' })).toBeNull();
  });
});
