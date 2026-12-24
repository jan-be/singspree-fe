import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DropdownChevron } from "./Dropdown";
import VoiceFilter from "./VoiceFilter";
import { DuetIcon } from "./Icons";
import { hasTagFilters, type CatalogueLanguage, type SongFilters } from "../logic/songFilters";
import { useLanguages } from "../logic/useLanguages";

const CHIP = 'chip h-7 px-2.5 text-xs';

// A combinable filter: quiet when off, lit pink when on
const CategoryPill = ({ label, icon, active, onClick }: { label: string; icon?: React.ReactNode; active: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-pressed={active} className={CHIP}>
    {icon}
    {label}
  </button>
);

// The user's own language has its own pill; this holds the rest. `active`: the language chosen (null: all)
const LanguageDropdown = ({ languages, active, onSelect }: {
  languages: CatalogueLanguage[]; active: string | null; onSelect: (name: string | null) => void;
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();

  useEffect(() => {
    // (its own document: it can sit in the second screen's window, SecondScreen)
    const doc = ref.current?.ownerDocument;
    if (!open || !doc) return undefined;
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node | null)) setOpen(false); };
    doc.addEventListener('mousedown', handler);
    return () => doc.removeEventListener('mousedown', handler);
  }, [open]);

  const isLangActive = languages.some(l => l.name === active);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`${CHIP} ${isLangActive ? 'is-on' : ''}`}
      >
        {isLangActive ? active : t('sections.moreLanguages')}
        <DropdownChevron open={open} className="-me-0.5" />
      </button>

      {open && (
        <div className="pop absolute top-full mt-2 left-0 rtl:left-auto rtl:right-0 z-50 p-1.5 max-h-72 overflow-y-auto min-w-52">
          <button
            type="button"
            onClick={() => { onSelect(null); setOpen(false); }}
            className={`menu-item ${!active ? 'bg-white/10 text-white' : ''}`}
          >
            {t('sections.allLanguages')}
          </button>
          <div className="my-1 h-px bg-white/8" aria-hidden="true" />
          {languages.map(lang => (
            <button
              type="button"
              key={lang.name}
              onClick={() => { onSelect(lang.name === active ? null : lang.name); setOpen(false); }}
              className={`menu-item justify-between gap-4 ${lang.name === active ? 'bg-white/10 text-white' : ''}`}
            >
              <span>{lang.name}</span>
              <span className="text-xs text-white/40 tabular-nums">{lang.count.toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * The song search's filters in the queue's and a playlist's pickers (logic/
 * songFilters.ts): duets, the user's language and the others, the voice
 * slider and "clear filters". `onChange` gets what changed. No order to choose:
 * there are enough buttons there already, and the songs worth adding next are
 * the recommended ones anyway. (The front page's: StreamChips, FiltersButton.)
 */
const SongFilterBar = ({ filters, onChange }: { filters: SongFilters; onChange: (patch: Partial<SongFilters>) => void }) => {
  const { t } = useTranslation();
  const { languages, own } = useLanguages();
  const otherLanguages = languages.filter(l => l.name !== own);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <CategoryPill
        label={t('sections.duets')}
        icon={<DuetIcon />}
        active={filters.duet}
        onClick={() => onChange({ duet: !filters.duet })}
      />
      {otherLanguages.length < languages.length && (
        <CategoryPill
          label={t('sections.songsInYourLanguage')}
          active={filters.language === own}
          onClick={() => onChange({ language: filters.language === own ? null : own })}
        />
      )}
      {otherLanguages.length > 0 && (
        <LanguageDropdown languages={otherLanguages} active={filters.language} onSelect={language => onChange({ language })} />
      )}
      <VoiceFilter value={filters.voice} onChange={voice => onChange({ voice })} chipClass={CHIP} />
      {hasTagFilters(filters) && (
        <button
          type="button"
          onClick={() => onChange({ duet: false, language: null, voice: null })}
          className="ms-1 text-xs text-white/45 hover:text-white underline decoration-white/20 underline-offset-4 transition-colors cursor-pointer"
        >
          {t('sections.clearFilters')}
        </button>
      )}
    </div>
  );
};

export default SongFilterBar;
