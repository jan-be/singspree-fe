// speakerNetFlag.ts — who has the speaker network (speakerNet.ts) and the
// singing gate refitted with it (singingGate.ts GATE_2027) while they are on
// trial: admins, on every device they are signed in on. `?speakernet=0` turns
// both off for a browser, to compare, `?speakernet=1` on again (urlFlag.ts).

import { isFlagOn, syncOffFlagFromUrl } from './urlFlag';

const OFF_KEY = 'singspree_speaker_net_off';

/** Call once at startup: a ?speakernet= parameter updates the stored choice. */
export function syncSpeakerNetFlagFromUrl(): void {
  syncOffFlagFromUrl('speakernet', OFF_KEY);
}

export const isSpeakerNetOn = (user: { isAdmin?: boolean } | null | undefined): boolean => !!user?.isAdmin && !isFlagOn(OFF_KEY);
