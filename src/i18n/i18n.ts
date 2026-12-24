import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from './locales/en.json';
import de from './locales/de.json';
import nl from './locales/nl.json';
import ja from './locales/ja.json';
import ko from './locales/ko.json';
import es from './locales/es.json';
import pt from './locales/pt.json';
import fr from './locales/fr.json';
import it from './locales/it.json';
import tr from './locales/tr.json';
import zh from './locales/zh.json';
import zhTW from './locales/zh-TW.json';
import th from './locales/th.json';
import id from './locales/id.json';
import pl from './locales/pl.json';
import ru from './locales/ru.json';
import ar from './locales/ar.json';
import hi from './locales/hi.json';
import vi from './locales/vi.json';
import sv from './locales/sv.json';
import tl from './locales/tl.json';

/** language code -> its own name, in the order the lists show them */
export const languageNames: Record<string, string> = {
  en: 'English',
  de: 'Deutsch',
  nl: 'Nederlands',
  ja: '日本語',
  ko: '한국어',
  es: 'Español',
  pt: 'Português',
  fr: 'Français',
  it: 'Italiano',
  tr: 'Türkçe',
  zh: '简体中文',
  'zh-TW': '繁體中文',
  th: 'ไทย',
  id: 'Bahasa Indonesia',
  pl: 'Polski',
  ru: 'Русский',
  ar: 'العربية',
  hi: 'हिन्दी',
  vi: 'Tiếng Việt',
  sv: 'Svenska',
  tl: 'Filipino',
};
export const supportedLanguages = Object.keys(languageNames);

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      de: { translation: de },
      nl: { translation: nl },
      ja: { translation: ja },
      ko: { translation: ko },
      es: { translation: es },
      pt: { translation: pt },
      fr: { translation: fr },
      it: { translation: it },
      tr: { translation: tr },
      zh: { translation: zh },
      'zh-TW': { translation: zhTW },
      th: { translation: th },
      id: { translation: id },
      pl: { translation: pl },
      ru: { translation: ru },
      ar: { translation: ar },
      hi: { translation: hi },
      vi: { translation: vi },
      sv: { translation: sv },
      tl: { translation: tl },
    },
    fallbackLng: 'en',
    supportedLngs: supportedLanguages,
    interpolation: {
      escapeValue: false, // React already escapes
    },
    detection: {
      // The language someone picked, else the browser's
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'singspree-lang',
      caches: ['localStorage'],
    },
  });

// Keep <html lang> and its direction (Arabic: right to left) in sync with the active UI language. Language is no longer
// part of the URL, so this is the only place that needs to know about it.
const syncHtmlLang = (lng: string) => {
  if (typeof document === 'undefined' || !lng) return;
  document.documentElement.lang = lng;
  document.documentElement.dir = i18n.dir(lng);
};
syncHtmlLang(i18n.language);
i18n.on('languageChanged', syncHtmlLang);

/** The page in `lang` from now on, kept for the next visit (the detector's cache above) */
export function chooseLanguage(lang: string) {
  if (lang === (i18n.language || 'en')) return;
  void i18n.changeLanguage(lang);
}

export default i18n;
