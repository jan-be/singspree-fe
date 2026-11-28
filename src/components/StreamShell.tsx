import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Wordmark from "./Wordmark";
import AccountMenu from "./AccountMenu";
import AdminLink from "./AdminLink";
import FooterMenuItems from "./FooterMenuItems";
import { PlaylistsDialog } from "./PlaylistsButton";
import { DuetIcon, PlaylistIcon } from "./Icons";
import { hasTagFilters, type SongFilters } from "../logic/songFilters";
import { inTvApp } from "../logic/tvApp";

/** Where the rail has room beside the page (Tailwind's lg) */
const WIDE = '(min-width: 1024px)';
const RAIL_KEY = 'singspree_rail_closed';

const MenuIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 6h16M4 12h16M4 18h16" />
  </svg>
);

export interface StreamBarProps {
  /** the ☰ at the bar's start (none: no button) */
  onMenu?: () => void;
  menuOpen?: boolean;
  /** the wordmark's click, before it goes home (a party page says goodbye first) */
  onHome?: () => void;
  /** the middle of the bar: the search */
  children?: React.ReactNode;
  /** before the account, at the bar's end (Join Party) */
  actions?: React.ReactNode;
  /** no blur behind the bar: the watch page's, which a playing video scrolls under (a blur reads it every frame) */
  solid?: boolean;
}

/**
 * A streaming site's top bar (the front page and the watch page): the menu
 * button and the wordmark, the search in the
 * middle (on a phone: on a line of its own under them), the account at the
 * end. It stays at the top while the page scrolls.
 *
 * The bar grows downwards with what the search box shows under itself (a
 * pasted link's card, the listening panel); everything else keeps to the
 * first line.
 */
export const StreamBar = ({ onMenu, menuOpen, onHome, children, actions, solid = false }: StreamBarProps) => {
  const { t } = useTranslation();
  return (
    <header className={`sticky top-0 z-40 border-b border-white/[0.07] ${solid ? 'bg-ink' : 'bg-ink/90 backdrop-blur-md'}`}>
      <div className="flex flex-wrap sm:flex-nowrap items-start gap-2 sm:gap-4 px-3 sm:px-4 py-2">
        <div className="h-10 flex items-center gap-1 flex-shrink-0">
          {onMenu && (
            <button type="button" onClick={onMenu} aria-expanded={menuOpen} aria-label={t('footer.menu')} title={t('footer.menu')} className="btn-icon aria-expanded:bg-transparent">
              <MenuIcon />
            </button>
          )}
          <Link to="/" onClick={onHome} className="flex items-center no-underline">
            <Wordmark height={34} className="-my-1.5 max-sm:w-[104px] max-sm:h-auto" />
          </Link>
        </div>
        {/* On a phone the search has the bar's second line to itself */}
        {children && (
          <div className="order-last basis-full sm:order-none sm:basis-0 sm:flex-[2] min-w-0 flex justify-center">
            <div className="w-full max-w-2xl">{children}</div>
          </div>
        )}
        {/* relative: the anchor of Join Party's drop-down (as in WrapperPage) */}
        <div className="relative h-10 flex flex-1 min-w-0 items-center justify-end gap-1.5 sm:gap-2.5">
          {actions}
          <AdminLink />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
};

const RailItem = ({ icon, label, active = false, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    className={`menu-item gap-3 py-2.5 ${active ? 'bg-white/[0.12] text-white font-semibold' : ''}`}
  >
    <span className={`w-5 grid place-items-center ${active ? 'text-hot' : 'text-white/60'}`}>{icon}</span>
    {label}
  </button>
);

const icon = (d: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);
const HOME = icon('M3 11.5 12 4l9 7.5M5.5 10v9.5h4.5v-6h4v6h4.5V10');
const FLAME = icon('M12 3c1 3.5 5 5.200 5 10a5 5 0 0 1-10 0c0-1.800 0.800-3 2-4 0.300 1.500 1 2.300 2 2.500 0-3 0-5.500 1-8.500z');
const SPARK = icon('M12 3v5M12 16v5M3 12h5M16 12h5M6.500 6.500l2.500 2.500M15 15l2.500 2.500M17.500 6.500 15 9M9 15l-2.500 2.500');

export interface StreamShellProps {
  /** the top bar's middle: the search box */
  search: React.ReactNode;
  /** the top bar's end, before the account */
  actions?: React.ReactNode;
  filters: SongFilters;
  onChange: (patch: Partial<SongFilters>) => void;
  children?: React.ReactNode;
}

/**
 * The front page's frame: the top bar (StreamBar) and a rail down the left
 * with what a page would spread over a top bar, a filter row and a footer:
 * the lists to browse (the order as
 * places to go: Home, Popular at Parties, New; Duets), Playlists, and at its
 * foot the language, the legal pages and SingSpree elsewhere (not on a TV,
 * where such a link could only say "open it on your phone").
 *
 * From lg on the rail stands beside the page and the ☰ folds it away (kept in
 * this browser); below, the ☰ slides it in over the page.
 */
const StreamShell = ({ search, actions, filters, onChange, children }: StreamShellProps) => {
  const { t } = useTranslation();
  const [closed, setClosed] = useState(() => { try { return localStorage.getItem(RAIL_KEY) === '1'; } catch { return false; } });
  const [drawer, setDrawer] = useState(false);
  const [playlists, setPlaylists] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [tv] = useState(() => inTvApp());

  const toggle = () => {
    if (window.matchMedia(WIDE).matches) {
      setClosed(c => {
        try { localStorage.setItem(RAIL_KEY, c ? '0' : '1'); } catch { /* not kept */ }
        return !c;
      });
    } else {
      setDrawer(d => !d);
    }
  };

  useEffect(() => {
    if (!drawer) return undefined;
    closeRef.current?.focus();
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setDrawer(false); };
    const wide = window.matchMedia(WIDE);
    const grown = () => { if (wide.matches) setDrawer(false); };
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', escape);
    wide.addEventListener?.('change', grown);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', escape);
      wide.removeEventListener?.('change', grown);
    };
  }, [drawer]);

  const plain = !filters.q && !hasTagFilters(filters);
  const go = (patch: Partial<SongFilters>) => { onChange(patch); setDrawer(false); window.scrollTo({ top: 0 }); };
  const nav = (
    <>
      <div className="p-2">
        <RailItem icon={HOME} label={t('sections.home')} active={plain && filters.sort === 'recommended'}
          onClick={() => go({ q: null, sort: 'recommended', duet: false, language: null, voice: null })} />
        <RailItem icon={FLAME} label={t('sections.popularAtParties')} active={!filters.q && filters.sort === 'popular'}
          onClick={() => go({ q: null, sort: 'popular' })} />
        <RailItem icon={SPARK} label={t('sections.newest')} active={!filters.q && filters.sort === 'new'}
          onClick={() => go({ q: null, sort: 'new' })} />
        <RailItem icon={<DuetIcon size={18} />} label={t('sections.duets')} active={filters.duet}
          onClick={() => go({ duet: !filters.duet })} />
      </div>
      <div className="p-2 border-t border-white/[0.07]">
        <RailItem icon={<PlaylistIcon size={18} />} label={t('playlists.title')} onClick={() => { setDrawer(false); setPlaylists(true); }} />
      </div>
      <div className="mt-auto p-2 border-t border-white/[0.07]">
        <FooterMenuItems onNavigate={() => setDrawer(false)} out={tv ? undefined : 'rail'} />
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex flex-col">
      <StreamBar onMenu={toggle} menuOpen={drawer} actions={actions}>{search}</StreamBar>

      <div className="flex-1 flex min-w-0">
        {/* Beside the page, from lg on */}
        {!closed && (
          <aside className="hidden lg:flex flex-col w-60 flex-shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto overscroll-contain border-r border-white/[0.06]">
            {nav}
          </aside>
        )}
        <main className="flex-1 min-w-0 px-4 sm:px-6 pb-16">
          {children}
        </main>
      </div>

      {/* Over the page, below lg */}
      <div className="lg:hidden">
        <div
          aria-hidden="true"
          onClick={() => setDrawer(false)}
          className={`fixed inset-0 z-[60] bg-black/55 transition-opacity duration-200 motion-reduce:transition-none ${drawer ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('footer.menu')}
          inert={!drawer}
          className={`fixed inset-y-0 left-0 z-[61] w-72 max-w-[85vw] flex flex-col bg-stage border-r border-white/[0.08] shadow-2xl overflow-y-auto overscroll-contain transition-[translate,visibility] duration-200 ease-out motion-reduce:transition-none ${drawer ? 'translate-x-0 visible' : '-translate-x-full invisible'}`}
        >
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-white/[0.06]">
            <Wordmark height={32} className="-my-1" />
            <button ref={closeRef} type="button" onClick={() => setDrawer(false)} aria-label={t('footer.closeMenu')} title={t('footer.closeMenu')} className="btn-icon -mr-1.5">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          {nav}
        </div>
      </div>

      {playlists && <PlaylistsDialog onClose={() => setPlaylists(false)} />}
    </div>
  );
};

export default StreamShell;
