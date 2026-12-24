import React from "react";
import { Link } from "react-router-dom";
import { useSongNames } from "../logic/useSongNames";
import { DuetIcon } from "./Icons";
import { useHoverPreview } from "./HoverPreview";
import type { SongNamesSource } from "../logic/lyricsScripts";

/** A song of a row above the entry page's grid: what its card shows */
export interface RowSong extends SongNamesSource {
  songId: string;
  videoId: string;
  isDuet?: boolean;
  /** the second its chorus starts at (HoverPreview) */
  preview?: number;
}

/** A row above the entry page's grid ("For you", the season's songs): its heading, `action` across from it, and the cards. Phones scroll it sideways. */
export const SongRow = ({ id, title, explain, action, children }: { id: string; title: string; explain: string; action?: React.ReactNode; children: React.ReactNode }) => (
  <section className="mb-8 sm:mb-10" aria-labelledby={id}>
    <div className="flex items-baseline justify-between gap-4 mb-3">
      <div className="min-w-0">
        <h2 id={id} className="m-0 text-white text-lg sm:text-xl font-semibold tracking-[-0.01em]">{title}</h2>
        <p className="m-0 mt-0.5 text-white/45 text-[13px]">{explain}</p>
      </div>
      {action}
    </div>
    <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 sm:scroll-px-0 sm:pb-0 sm:overflow-visible sm:grid sm:grid-cols-4 xl:grid-cols-6 sm:gap-4 sm:gap-y-5 [scrollbar-width:none]">
      {children}
    </div>
  </section>
);

/** One song of the row. `children`: a line under its names; `glow`: lit under the mouse */
export const RowSongCard = ({ song, onPick, className, glow = false, children }: { song: RowSong; onPick: () => void; className: string; glow?: boolean; children?: React.ReactNode }) => {
  const names = useSongNames()(song);
  const hover = useHoverPreview(song.videoId, song.preview);
  return (
    <Link
      to={`/sing/${song.songId}`}
      onClick={onPick}
      className={`group block w-[180px] sm:w-auto flex-shrink-0 snap-start rounded-xl no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/70 ${className}`}
    >
      <div {...hover} className={`relative aspect-video overflow-hidden rounded-xl bg-white/[0.04] ring-1 ring-inset ring-white/[0.1] ${glow ? 'transition-shadow duration-300 group-hover:shadow-[0_14px_32px_-14px_rgba(var(--hot-glow),0.6)]' : ''}`}>
        <img
          src={`https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`}
          alt={`${names.artist} - ${names.title}`}
          className="w-full h-full object-cover"
          loading="lazy"
        />
        {song.isDuet && (
          <span className="absolute top-1.5 right-1.5 rtl:right-auto rtl:left-1.5 h-5 px-1 rounded-full bg-black/65 text-white flex items-center"><DuetIcon size={11} strokeWidth={2.2} /></span>
        )}
      </div>
      <div className="pt-2 px-0.5" lang={names.lang} title={names.roman}>
        <div dir="auto" className="own-dir text-white font-semibold text-[14px] leading-snug truncate">{names.title}</div>
        <div dir="auto" className="own-dir text-white/50 text-[12.5px] leading-snug truncate">{names.artist}</div>
        {children}
      </div>
    </Link>
  );
};
