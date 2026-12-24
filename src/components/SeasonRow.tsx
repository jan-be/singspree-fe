import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiUrl } from "../GlobalConsts";
import { trackPick } from "../logic/track";
import { RowSongCard, SongRow, type RowSong } from "./SongRow";
import type { Season } from "../seasons/seasons";

/** Wider screens show two lines (4 a line, 6 on wide ones) until "More" opens the rest; phones scroll through all */
const FOLDED = 8;
const FOLDED_WIDE = 12;
const foldClass = (i: number) => (i >= FOLDED_WIDE ? 'sm:hidden' : i >= FOLDED ? 'sm:hidden xl:block' : '');

/**
 * The season's songs (src/seasons) at the top of the entry page's grid, while
 * one is on: Halloween's in the last week of October, and so on.
 */
export default function SeasonRow({ season }: { season: Season }) {
  const { t, i18n } = useTranslation();
  const [songs, setSongs] = useState<RowSong[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let gone = false;
    fetch(`${apiUrl}/songs/cards?ids=${season.songs.join(',')}`)
      .then(r => r.json())
      .then(j => { if (!gone) setSongs(j.data ?? []); })
      .catch(() => {});
    return () => { gone = true; };
  }, [season]);

  // (a season without its strings shows no row rather than the bare key "season.<id>.title"; seasons.test.ts checks them all)
  if (!songs?.length || !i18n.exists(`season.${season.id}.title`)) return null;
  const more = songs.length > FOLDED;

  return (
    <SongRow
      id="season-title"
      title={t(`season.${season.id}.title`)}
      explain={t(`season.${season.id}.explain`)}
      action={more && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className={`max-sm:hidden flex-shrink-0 text-sm text-white/45 hover:text-white underline decoration-white/20 underline-offset-4 transition-colors cursor-pointer ${songs.length <= FOLDED_WIDE ? 'xl:hidden' : ''}`}
        >
          {open ? t('season.less') : t('season.more')}
        </button>
      )}
    >
      {songs.map((s, i) => (
        <RowSongCard key={s.songId} song={s} glow className={open ? '' : foldClass(i)} onPick={() => trackPick('season', { songId: s.songId, position: i, season: season.id })} />
      ))}
    </SongRow>
  );
}
