import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loadLanguages, LOCALE_TO_LANGUAGE, type CatalogueLanguage } from './songFilters';

/** The catalogue's languages (none until they are here), and the name among them of the user's own */
export function useLanguages() {
  const { i18n } = useTranslation();
  const [languages, setLanguages] = useState<CatalogueLanguage[]>([]);
  useEffect(() => {
    let gone = false;
    loadLanguages().then(l => { if (!gone) setLanguages(l); });
    return () => { gone = true; };
  }, []);
  return { languages, own: LOCALE_TO_LANGUAGE[i18n.language?.substring(0, 2)] };
}
