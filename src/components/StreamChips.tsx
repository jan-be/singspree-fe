import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DuetIcon } from "./Icons";
import { hasTagFilters, loadLanguages, LOCALE_TO_LANGUAGE, type CatalogueLanguage, type SongFilters } from "../logic/songFilters";

/** The languages on the line at most: the largest ones (the rest are in the Filters panel) */
const MAX_LANGUAGES = 12;

/**
 * The "stream" front page's quick filters (logic/uiLab.ts): one line of pills
 * that scrolls sideways when the screen is narrower than it, as a streaming
 * site's topics do. "All", Duets, then the catalogue's languages, the user's
 * own first. One language at a time; the voice slider and the order are in
 * the Filters panel beside the search box (FiltersButton).
 */
const StreamChips = ({ filters, onChange }: { filters: SongFilters; onChange: (patch: Partial<SongFilters>) => void }) => {
  const { t, i18n } = useTranslation();
  const [languages, setLanguages] = useState<CatalogueLanguage[]>([]);
  useEffect(() => {
    let gone = false;
    loadLanguages().then(l => { if (!gone) setLanguages(l); });
    return () => { gone = true; };
  }, []);
  const own = LOCALE_TO_LANGUAGE[i18n.language?.substring(0, 2)];
  const largest = [...languages].sort((a, b) => b.count - a.count).slice(0, MAX_LANGUAGES);
  const shown = [
    ...languages.filter(l => l.name === own),
    ...largest.filter(l => l.name !== own),
    // (a language chosen in the panel that is not among the largest: its pill is here too)
    ...languages.filter(l => l.name === filters.language && l.name !== own && !largest.includes(l)),
  ];
  const chip = 'chip h-8 px-3 text-[13px] flex-shrink-0';

  return (
    <div className="flex items-center gap-2 overflow-x-auto overscroll-x-contain -mx-4 px-4 sm:-mx-6 sm:px-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <button type="button" aria-pressed={!hasTagFilters(filters)} onClick={() => onChange({ duet: false, language: null, voice: null })} className={chip}>
        {t('sections.all')}
      </button>
      <button type="button" aria-pressed={filters.duet} onClick={() => onChange({ duet: !filters.duet })} className={chip}>
        <DuetIcon />
        {t('sections.duets')}
      </button>
      {shown.map(l => (
        <button
          key={l.name}
          type="button"
          aria-pressed={filters.language === l.name}
          onClick={() => onChange({ language: filters.language === l.name ? null : l.name })}
          className={chip}
        >
          {l.name}
        </button>
      ))}
    </div>
  );
};

export default StreamChips;
