import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Dropdown, { type DropdownOption } from "./Dropdown";
import VoiceFilter from "./VoiceFilter";
import { DuetIcon } from "./Icons";
import { loadLanguages, LOCALE_TO_LANGUAGE, type CatalogueLanguage, type Sort, type SongFilters } from "../logic/songFilters";

type Change = (patch: Partial<SongFilters>) => void;

/** The catalogue's languages, the user's own first */
const useLanguages = () => {
  const { i18n } = useTranslation();
  const [languages, setLanguages] = useState<CatalogueLanguage[]>([]);
  useEffect(() => {
    let gone = false;
    loadLanguages().then(l => { if (!gone) setLanguages(l); });
    return () => { gone = true; };
  }, []);
  const own = LOCALE_TO_LANGUAGE[i18n.language?.substring(0, 2)];
  return [...languages.filter(l => l.name === own), ...languages.filter(l => l.name !== own)];
};

const useSorts = (): DropdownOption<Sort>[] => {
  const { t } = useTranslation();
  return [
    { value: 'recommended', label: t('sections.recommended') },
    { value: 'popular', label: t('sections.popularAtParties') },
    { value: 'new', label: t('sections.newest') },
  ];
};

/** How many filters are set (the order counts when it is not the usual one) */
export const filterCount = (f: SongFilters) =>
  (f.duet ? 1 : 0) + (f.language ? 1 : 0) + (f.voice ? 1 : 0) + (f.sort !== 'recommended' && !f.q ? 1 : 0);

const SlidersIcon = ({ className = '' }: { className?: string }) => (
  <svg className={className} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </svg>
);

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <div className="pop-label mb-2">{label}</div>
    <div className="flex flex-wrap items-center gap-1.5">{children}</div>
  </div>
);

/**
 * Every song filter behind one button, beside the top bar's search box, with
 * the number of filters set on it. Its panel holds the order, duets, the
 * language and the voice slider: the same filters as the pill row's
 * (SongFilterBar, in the queue and a playlist).
 */
const FiltersButton = ({ filters, onChange }: { filters: SongFilters; onChange: Change }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const languages = useLanguages();
  const sorts = useSorts();
  const count = filterCount(filters);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e: MouseEvent) => { if (ref.current && !(e.target instanceof Node && ref.current.contains(e.target))) setOpen(false); };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const languageOptions: DropdownOption<string>[] = [
    { value: '', label: t('sections.allLanguages') },
    ...languages.map(l => ({ value: l.name, label: `${l.name} · ${l.count.toLocaleString()}` })),
  ];
  return (
    <div ref={ref} className="relative flex-shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={count ? `${t('sections.filters')} (${count})` : t('sections.filters')}
        className="relative flex items-center gap-2 font-medium text-white/85 bg-white/[0.08] border border-white/[0.14] hover:bg-white/[0.13] hover:text-white transition-colors cursor-pointer aria-expanded:bg-white/[0.16] aria-expanded:text-white h-10 rounded-xl px-3 text-sm"
      >
        <SlidersIcon />
        <span className="max-sm:hidden">{t('sections.filters')}</span>
        {count > 0 && (
          <span className="fill-hot min-w-5 h-5 px-1 rounded-full grid place-items-center text-[11px] font-bold tabular-nums max-sm:absolute max-sm:-top-1.5 max-sm:-right-1.5">{count}</span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label={t('sections.filters')} className="pop absolute right-0 top-full mt-2 z-50 w-[21rem] max-w-[calc(100vw-2rem)] p-4 space-y-4 text-left">
          <Row label={t('sections.sortBy')}>
            {sorts.map(o => (
              <button
                key={o.value}
                type="button"
                disabled={Boolean(filters.q)}
                aria-pressed={!filters.q && filters.sort === o.value}
                onClick={() => onChange({ sort: o.value })}
                className="chip h-8 px-3 text-[13px] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {o.label}
              </button>
            ))}
            {filters.q && <p className="basis-full text-xs text-white/45">{t('sections.sortedByRelevance')}</p>}
          </Row>
          <Row label={t('sections.songs')}>
            <button type="button" aria-pressed={filters.duet} onClick={() => onChange({ duet: !filters.duet })} className="chip h-8 px-3 text-[13px]">
              <DuetIcon />
              {t('sections.duets')}
            </button>
            <Dropdown
              value={filters.language ?? ''}
              options={languageOptions}
              onChange={language => onChange({ language: language || null })}
              label={t('footer.language')}
              className={`chip h-8 px-3 text-[13px] ${filters.language ? 'is-on' : ''}`}
            />
          </Row>
          <Row label={t('sections.voicePitch')}>
            <VoiceFilter value={filters.voice} onChange={voice => onChange({ voice })} chipClass="chip h-8 px-3 text-[13px]" />
          </Row>
          {count > 0 && (
            <div className="pt-3 border-t border-white/10 text-right">
              <button
                type="button"
                onClick={() => onChange({ duet: false, language: null, voice: null, sort: 'recommended' })}
                className="text-sm text-white/55 hover:text-white underline decoration-white/20 underline-offset-4 transition-colors cursor-pointer"
              >
                {t('sections.clearFilters')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default FiltersButton;
