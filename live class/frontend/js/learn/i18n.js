// Translation for the learner screens. The English sentence is the key: lt('Next class') returns it unchanged in
// English, and the Kiswahili text from locales/learn-sw.js when that language is chosen. A sentence with no
// translation is shown in English, never as a code. {name} placeholders are filled from `vars`.
import { currentLang } from '../core/i18n.js';
import sw from '../locales/learn-sw.js';

export function lt(text, vars = {}) {
  const raw = currentLang() === 'sw' ? (sw[text] ?? text) : text;
  return raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? `{${k}}` : String(vars[k])));
}

export const missingSwahili = keys => keys.filter(k => !(k in sw));
