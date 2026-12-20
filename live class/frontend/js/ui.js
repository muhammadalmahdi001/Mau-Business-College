// Compatibility facade. Older live modules (frontend/js/live/*.js, smartkit) import these names from '/js/ui.js'.
// New code imports from core/ and ui/ directly.
import { h, clear, announce, download } from './core/dom.js';
import { toast } from './ui/toast.js';
import { fmtDateTime } from './core/format.js';
import { plainError } from './core/errors.js';

export { h, clear, announce, toast };
export const fmt = ts => (ts ? fmtDateTime(ts) : '—');
export const badge = (text, kind = '') => h('span', { class: 'badge ' + kind }, text);
export const guard =
  fn =>
  async (...args) => {
    try {
      return await fn(...args);
    } catch (e) {
      toast(e.plain || plainError(e), true);
    }
  };
export const dl = (name, text, type = 'text/plain') => download(name, text, type);
