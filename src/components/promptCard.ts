import { useEffect } from "react";
import type { PromptPlace } from "../logic/songPrompt";

/** The home page asks a moment after it has settled, not as it appears */
const HOME_DELAY_MS = 2500;

/** Where on the screen the card sits */
export const promptPlaceClass = (where: PromptPlace) => (where === 'party'
  ? 'z-[60] bottom-2 inset-x-2 mx-auto max-w-sm lg:bottom-4 lg:inset-x-auto lg:right-4 lg:rtl:right-auto lg:rtl:left-4 lg:mx-0 lg:w-80'
  : 'z-50 bottom-14 inset-x-3 sm:inset-x-auto sm:right-4 sm:rtl:right-auto sm:rtl:left-4 sm:w-80');

/** Opens and takes away a card (`ask` and `moveOn` of its songPrompt) at the moments that suit the page. `between`: the score screen is up. */
export function usePromptMoments(where: PromptPlace, between: boolean, { ask, moveOn }: { ask: (where: PromptPlace) => unknown; moveOn: (force?: boolean) => void }) {
  // The party page asks when the score screen comes up; the next song takes an untouched card away
  useEffect(() => {
    if (where !== 'party') return;
    if (between) ask('party'); else moveOn();
  }, [where, between, ask, moveOn]);

  // The home page asks once it has settled
  useEffect(() => {
    if (where !== 'home') return undefined;
    const timer = setTimeout(() => ask('home'), HOME_DELAY_MS);
    return () => clearTimeout(timer);
  }, [where, ask]);

  // Leaving the page takes the card along, touched or not
  useEffect(() => () => moveOn(true), [moveOn]);
}
