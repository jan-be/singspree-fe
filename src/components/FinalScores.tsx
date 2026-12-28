import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import Avatar from "./Avatar";
import type { FinalScore } from "../types/party-messages";

/** What the party page hands over with its end (party:closed): the scores, and who and what this page was there */
export interface PartyFinal {
  players: FinalScore[];
  me: string;
  host: boolean;
}

export interface FinalScoresProps {
  final: PartyFinal;
  onClose: () => void;
}

const MEDALS = ["\u{1F451}", "\u{1F948}", "\u{1F949}"];
// Gold, silver, bronze, as on a song's score screen (PartyPage)
const TINTS = [
  "from-[#ffc83d]/[0.2] to-[#ffc83d]/[0.06] ring-[#ffc83d]/45",
  "from-white/[0.13] to-white/[0.05] ring-white/25",
  "from-[#e98a4c]/[0.18] to-[#e98a4c]/[0.05] ring-[#e98a4c]/35",
];
const REST_TINT = "from-white/[0.06] to-white/[0.06] ring-white/[0.1]";
const NUMBERS = ["text-[#ffd25e]", "text-white/90", "text-[#f3a26c]"];
const REVEAL_FROM = 5; // the first places come in one after the other, the winner last; everyone below is there at once
const REVEAL_MS = 450;

/**
 * The end of a party: who sang how much over the whole evening, on the
 * host's screen and on every phone, over the home page they go back to.
 * Everything on it is sized by the screen's height, so a TV's is read from
 * the sofa. A joiner's own night (PartyRecap) waits underneath.
 */
const FinalScores = ({ final: { players, me, host }, onClose }: FinalScoresProps) => {
  const { t, i18n } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { buttonRef.current?.focus({ preventScroll: true }); }, []); // (a remote's OK goes on)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const top = players[0]?.total || 1;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="final-scores-title" data-final-scores=""
      className="fixed inset-0 z-[90] bg-[rgb(20,15,44)]"
      // (more singers than fit at the full size: smaller, as far as it stays readable, before the list scrolls)
      style={{ fontSize: `clamp(16px, ${Math.min(2.3, 18.4 / players.length).toFixed(2)}vh, 44px)` }}>
      <div className="h-full flex flex-col items-center text-center p-[1em] pt-[1.6em] short:pt-[0.8em]">
        <h2 id="final-scores-title" className="text-[2em] short:text-[1.5em] font-bold tracking-[-0.03em] text-white leading-tight mb-[0.6em] short:mb-[0.3em] animate-slide-up">
          {t('party.finalScores')}
        </h2>
        <ol className="w-full max-w-[34em] min-h-0 overflow-y-auto overscroll-contain px-1 pt-1 my-auto [--fade:1rem] pb-(--fade) [mask-image:linear-gradient(to_bottom,#000_calc(100%_-_var(--fade)),transparent)] space-y-[0.5em] short:space-y-[0.3em]">
          {players.map((p, i) => {
            const rank = players.findIndex(q => q.total === p.total); // (tied totals share a place)
            const mine = p.username === me;
            return (
              <li key={i} aria-current={mine || undefined}
                className={`relative rounded-[0.9em] ring-1 ring-inset bg-gradient-to-r ${TINTS[rank] ?? REST_TINT} overflow-hidden animate-slide-up`}
                style={{ animationDelay: `${Math.max(0, Math.min(players.length, REVEAL_FROM) - 1 - i) * REVEAL_MS}ms` }}
              >
                <div aria-hidden="true" className="absolute inset-y-0 start-0 bg-white/[0.06]" style={{ width: `${Math.max(3, (p.total / top) * 100)}%` }} />
                <div className="relative flex items-center gap-[0.7em] px-[0.9em] py-[0.6em] short:py-[0.35em]">
                  <span className={`text-center flex-shrink-0 ${rank < 3 ? "text-[1.25em] w-[1.6em]" : "w-[2em] font-semibold text-white/50 tabular-nums"}`}>{MEDALS[rank] ?? `#${rank + 1}`}</span>
                  <Avatar username={p.username} src={p.avatar} hue={p.color} className="!w-[2em] !h-[2em] !text-[1.2em]" />
                  <div className="flex-1 min-w-0 text-start">
                    <div className={`flex items-baseline font-semibold tracking-[-0.01em] ${rank === 0 ? "text-[1.15em] text-white" : "text-white/90"}`}>
                      <span dir="auto" className="min-w-0 truncate">{p.username}</span>
                      {mine && <span className="ms-[0.5em] flex-shrink-0 text-[0.7em] font-normal text-white/55">({t('party.you')})</span>}
                    </div>
                    <div className="text-[0.75em] leading-tight text-white/55 tabular-nums">{t('party.recap.songs')}: {p.songs.toLocaleString(i18n.language)}</div>
                  </div>
                  <div className={`font-bold tabular-nums tracking-[-0.02em] flex-shrink-0 ${rank === 0 ? "text-[1.5em]" : "text-[1.2em]"} ${NUMBERS[rank] ?? "text-white/90"}`}>
                    {p.total.toLocaleString(i18n.language)}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <button ref={buttonRef} type="button" onClick={onClose} className="btn btn-primary btn-lg !text-[1em] !h-[3em] !px-[1.75em] short:!h-[2.5em] flex-shrink-0 mt-[0.6em] short:mt-[0.2em]">
          {t(!host && players.some(p => p.username === me) ? 'party.recap.yourSongs' : 'party.browseSongs')}
        </button>
      </div>
    </div>
  );
};

export default FinalScores;
