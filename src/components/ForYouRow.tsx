import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiUrl } from "../GlobalConsts";
import { useAuth } from "../logic/AuthContext";
import { useSongNames } from "../logic/useSongNames";
import { historySongIds } from "../logic/partyHistory";
import { trackPick } from "../logic/track";
import { languageLabel } from "../logic/languageName";
import { RowSongCard, SongRow, type RowSong } from "./SongRow";
import type { TFunction } from "i18next";
import type { SongNamesSource } from "../logic/lyricsScripts";

/** A song of the row (backend recommendations.ts): the song card, and why it is here */
interface ForYouSong extends RowSong {
  /** 'together' | 'artist' (from `because`), else the language's popular songs */
  reason?: string;
  /** the song of theirs it comes from */
  because?: SongNamesSource | null;
}

/** A song's names as this viewer reads them (useSongNames) */
type NamesOf = ReturnType<typeof useSongNames>;

const HIDE_KEY = 'singspree_for_you';
/** Fewer than this says too little to make a row of */
const MIN_SONGS = 4;

const storedGuestId = () => {
  try { return localStorage.getItem('singspree_guest'); } catch { return null; }
};

/** Phones scroll the whole row; wider screens show one line of 4 (6 on wide ones) */
const wideClass = (i: number) => (i >= 6 ? 'sm:hidden' : i >= 4 ? 'sm:hidden xl:block' : '');

/**
 * Why a song is here: the song of theirs it was sung with or shares an artist
 * with. One that is here for its language only (most of the row) says it is
 * popular in that language rather than pinning it on one song of theirs.
 */
function whyLine(song: ForYouSong, t: TFunction, names: NamesOf, locale: string) {
  if (song.because && (song.reason === 'together' || song.reason === 'artist')) return t('forYou.because', { song: names(song.because).title });
  return song.language ? `${t('forYou.popular')} · ${languageLabel(song.language, locale)}` : t('forYou.popular');
}

const WhyLine = ({ song }: { song: ForYouSong }) => {
  const { t, i18n } = useTranslation();
  const names = useSongNames();
  return (
    <div className="text-white/40 text-[12px] leading-snug line-clamp-2 mt-0.5" title={t(`forYou.reason.${song.reason}`, { defaultValue: '' }) || undefined}>
      {whyLine(song, t, names, i18n.language)}
    </div>
  );
};

/**
 * "For you" above the entry page's grid, once this browser or account has
 * sung something: songs that go with theirs (backend recommendations.ts),
 * each with the song of theirs it comes from. Their own history only, and
 * the row can be hidden for good on this browser.
 */
export default function ForYouRow() {
  const { t } = useTranslation();
  // AuthContext's default value says user: null; signed in, it is the account
  const { user, loading } = useAuth();
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(HIDE_KEY) === 'hidden'; } catch { return false; }
  });
  const [justHidden, setJustHidden] = useState(false);
  const owner = user?.id ?? null;
  const [row, setRow] = useState<{ owner: number | null; songs: ForYouSong[] } | null>(null); // whose, too: signed out or in, it is not theirs

  useEffect(() => {
    if (hidden || loading) return undefined;
    const local = historySongIds();
    const guestId = user ? null : storedGuestId(); // a browser that played before has one; none is made here
    if (!local.length && !user && !guestId) return undefined;
    let gone = false;
    fetch(`${apiUrl}/recommendations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ songs: local, ...(guestId ? { guestId } : {}), limit: 12 }),
    })
      .then(r => r.json())
      .then(j => { if (!gone) setRow({ owner, songs: j.data ?? [] }); })
      .catch(() => {});
    return () => { gone = true; };
  }, [hidden, loading, owner]); // eslint-disable-line react-hooks/exhaustive-deps

  const hide = (on: boolean) => {
    try { if (on) localStorage.setItem(HIDE_KEY, 'hidden'); else localStorage.removeItem(HIDE_KEY); } catch { /* this view only */ }
    setHidden(on);
    setJustHidden(on);
  };

  if (hidden) {
    if (!justHidden) return null;
    return (
      <div role="status" className="mb-6 text-sm text-white/50">
        {t('forYou.hidden')}{' '}
        <button type="button" onClick={() => hide(false)} className="text-white/80 hover:text-white underline decoration-white/30 underline-offset-4 cursor-pointer">
          {t('forYou.show')}
        </button>
      </div>
    );
  }
  const songs = row?.owner === owner ? row.songs : [];
  if (songs.length < MIN_SONGS) return null;

  return (
    <SongRow
      id="for-you-title"
      title={t('forYou.title')}
      explain={t('forYou.explain')}
      action={(
        <button
          type="button"
          onClick={() => hide(true)}
          className="flex-shrink-0 text-sm text-white/45 hover:text-white underline decoration-white/20 underline-offset-4 transition-colors cursor-pointer"
        >
          {t('forYou.hide')}
        </button>
      )}
    >
      {songs.map((s, i) => (
        <RowSongCard key={s.songId} song={s} className={wideClass(i)} onPick={() => trackPick('for-you', { songId: s.songId, position: i })}><WhyLine song={s} /></RowSongCard>
      ))}
    </SongRow>
  );
}
