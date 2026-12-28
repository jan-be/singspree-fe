import type { Translate } from '../types/i18n';

/**
 * A duet's two parts are called by whose voice they are, "Male voice" and "Female voice", as far as the server knows
 * it (backend songSingers.ts). Which of the two a singer has, they pick in the microphone panel, on any song: this
 * browser keeps it (each of the more microphones its own, in its slot: extraSingers.ts), and a duet that has one of
 * each gives them theirs. It only decides the part: nothing else is done with it, and it is not sent anywhere.
 */
export type Voice = 'male' | 'female' | 'mixed';
/** Which of a duet's two parts */
export type DuetPart = 1 | 2;
export interface Singer {
  name: string | null;
  /** null: not known */
  voice: Voice | null;
}
/** The original's singers, by part (a part nobody knows anything about may be missing) */
export type Singers = Partial<Record<DuetPart, Singer>>;
export type PartVoices = Partial<Record<DuetPart, Voice | null>>;

/** What a singer can pick for themselves */
export const VOICE_CHOICES = ['male', 'female'] as const;
export type VoiceChoice = typeof VOICE_CHOICES[number];

const KEY = 'singspree_voice';
export const isVoiceChoice = (v: unknown): v is VoiceChoice => VOICE_CHOICES.some(voice => voice === v);
export const loadVoice = (): VoiceChoice | null => {
  try {
    const stored = localStorage.getItem(KEY);
    return isVoiceChoice(stored) ? stored : null;
  } catch { return null; }
};
export const storeVoice = (voice: VoiceChoice | null) => {
  try { if (voice) localStorage.setItem(KEY, voice); else localStorage.removeItem(KEY); } catch { /* it holds for this page */ }
};

export const voicesOf = (singers: Singers | null | undefined): PartVoices => ({ 1: singers?.[1]?.voice ?? null, 2: singers?.[2]?.voice ?? null });
const other = (part: DuetPart): DuetPart => (part === 1 ? 2 : 1);
const known = (part: DuetPart, voices: PartVoices | null | undefined) => {
  const voice = voices?.[part] ?? null;
  return { voice, twice: voice === (voices?.[other(part)] ?? null) };
};

/** "Male voice"; "Male voice 2" where both parts are one; "Voice 2" where it is not known (the number never on a line of its own) */
export const partText = (t: Translate, part: DuetPart, voices: PartVoices | null | undefined): string => {
  const { voice, twice } = known(part, voices);
  if (!voice) return t('voice.unknown', { n: part }).replace(' ', '\u00A0');
  return `${t(`voice.${voice}`)}${twice ? `\u00A0${part}` : ''}`;
};

/** The same where there is only room for a sign (as text: some systems would draw a coloured picture) */
export const partSign = (part: DuetPart, voices: PartVoices | null | undefined): string => {
  const { voice, twice } = known(part, voices);
  if (!voice) return `P${part}`;
  return `${{ male: '♂\uFE0E', female: '♀\uFE0E', mixed: '♂\uFE0E♀\uFE0E' }[voice]}${twice ? part : ''}`;
};

/** The parts as the panel lists them: the male voice first, as it does without a duet */
export const partOrder = (voices: PartVoices): DuetPart[] => {
  const rank = (part: DuetPart) => ['male', 'female', 'mixed', null].indexOf(voices[part] ?? null);
  return rank(2) < rank(1) ? [2, 1] : [1, 2];
};

/** The part of whoever has picked this voice; null where the song does not say, or both would do */
export const partFor = (choice: VoiceChoice | null | undefined, voices: PartVoices): DuetPart | null => {
  if (!choice) return null;
  const fit = (part: DuetPart) => { const v = voices[part] ?? null; return v === choice ? 2 : v === 'mixed' || !v ? 1 : 0; };
  return fit(1) === fit(2) ? null : fit(1) > fit(2) ? 1 : 2;
};

/** The voice a part taken in a duet says its singer has: only between a man's and a woman's, else it says nothing */
export const choiceOf = (part: DuetPart, voices: PartVoices): VoiceChoice | null => {
  const voice = voices[part], against = voices[other(part)];
  return isVoiceChoice(voice) && isVoiceChoice(against) && voice !== against ? voice : null;
};
