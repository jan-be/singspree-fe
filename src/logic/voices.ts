/**
 * Everyone who sings has a voice, "Male duet voice" or "Female duet voice", picked once in the microphone panel and
 * theirs from then on: the account keeps it (AuthContext.tsx), for a guest this browser (each of the more microphones
 * its own, in its slot: extraSingers.ts). It says which part they get in every duet, also in one of two men, two women or groups, where one
 * of the parts simply is the male one: nobody has to change anything from song to song. Whose voices the parts are in
 * the original is the server's to know (backend songSingers.ts). A party hears only of the part.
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
/** Which of a song's two parts is the male one: a man's, else the one that is not a woman's. Between two women it is the second, as the female one is between two men: the first is for whoever has the original's voice. The first where nobody knows */
const malePart = (voices: PartVoices): DuetPart => {
  const male = (part: DuetPart) => ({ male: 2, mixed: 1, female: 0 })[voices[part] ?? 'mixed'];
  return male(2) > male(1) || (voices[1] === 'female' && voices[2] === 'female') ? 2 : 1;
};

/** The part whoever has this voice sings */
export const partFor = (voice: VoiceChoice, voices: PartVoices): DuetPart => {
  const male = malePart(voices);
  return voice === 'male' ? male : male === 1 ? 2 : 1;
};

/** Everyone's voice, by whose it is: what they picked, and for those who did not yet, the one that fewer here have */
export const everyVoice = (picked: readonly (readonly [id: string, voice: VoiceChoice | null | undefined])[]): Record<string, VoiceChoice> => {
  const all: Record<string, VoiceChoice> = {};
  for (const [id, voice] of picked) if (voice) all[id] = voice;
  const have = (voice: VoiceChoice) => Object.values(all).filter(v => v === voice).length;
  for (const [id, voice] of picked) if (!voice) all[id] = have('female') < have('male') ? 'female' : 'male';
  return all;
};
