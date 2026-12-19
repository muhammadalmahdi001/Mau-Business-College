// Small translation layer. t('key') returns the string for the chosen language, falling back to English and then to the key.
import en from '../locales/en.js';
import sw from '../locales/sw.js';
import { prefs } from './state.js';

const DICT = { en, sw };
export const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'sw', label: 'Kiswahili' },
];

export function currentLang() {
  const chosen = prefs.get().lang;
  if (chosen && DICT[chosen]) return chosen;
  return (navigator.language || 'en').toLowerCase().startsWith('sw') ? 'sw' : 'en';
}

export function t(key, vars = {}) {
  const raw = DICT[currentLang()][key] ?? en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? `{${k}}` : String(vars[k])));
}

// Every key in the Swahili file must exist in English and vice versa; used by the register and by tests.
export function missingKeys() {
  return { sw: Object.keys(en).filter(k => !(k in sw)), en: Object.keys(sw).filter(k => !(k in en)) };
}

export function applyLang() {
  document.documentElement.lang = currentLang();
}
prefs.subscribe(applyLang);
