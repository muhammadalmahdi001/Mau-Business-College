// L4-016: each person's board settings follow them to every class: favourite pens, recent colours, stabiliser strength, shape snapping,
// palm rejection (ignore a resting hand when a pen is used), left-handed layout, voice language, high-contrast board.
import { l4Service } from '../../lib/l4.js';

export const DEFAULTS = {
  pens: [
    { color: '#14201c', w: 3, kind: 'pen' },
    { color: '#b3261e', w: 3, kind: 'pen' },
    { color: '#1d5fa8', w: 3, kind: 'pen' },
    { color: '#f5d90a', w: 18, kind: 'highlighter' },
  ],
  recent: [],
  stabiliser: 0.35,
  snap: true,
  palm: true,
  leftHanded: false,
  voiceLang: 'en',
  highContrast: false,
  grid: 0,
};
const HEX = /^#[0-9a-fA-F]{6}$/;
export function cleanPrefs(b) {
  const out = {};
  if (Array.isArray(b.pens)) {
    if (b.pens.length > 8) throw new Error('too_many_pens');
    out.pens = b.pens.map(p => {
      if (!p || !HEX.test(p.color) || !(p.w >= 0.5 && p.w <= 60) || !['pen', 'highlighter'].includes(p.kind))
        throw new Error('pen_invalid');
      return { color: p.color, w: p.w, kind: p.kind };
    });
  }
  if (Array.isArray(b.recent)) out.recent = b.recent.filter(c => HEX.test(c)).slice(0, 12);
  if (b.stabiliser !== undefined) {
    if (!(b.stabiliser >= 0 && b.stabiliser <= 0.9)) throw new Error('stabiliser_invalid');
    out.stabiliser = b.stabiliser;
  }
  for (const k of ['snap', 'palm', 'leftHanded', 'highContrast']) if (b[k] !== undefined) out[k] = !!b[k];
  if (b.voiceLang !== undefined) {
    if (!['en', 'sw'].includes(b.voiceLang)) throw new Error('language_invalid');
    out.voiceLang = b.voiceLang;
  }
  if (b.grid !== undefined) {
    if (!(b.grid >= 0 && b.grid <= 200)) throw new Error('grid_invalid');
    out.grid = b.grid;
  }
  return out;
}
export default l4Service({
  id: 'l4-prefs',
  code: 'L4-016',
  order: 7216,
  text: 'Personal board settings kept across classes: favourite pens, recent colours, stabiliser, snapping, palm rejection, left-handed layout, voice language, high contrast',
  routes(ctx, T) {
    ctx.route('GET', '/api/v1/l4/prefs', { need: 'any' }, r => ({
      prefs: { ...DEFAULTS, ...(T('prefs').find(x => x.userId === r.user.id)?.prefs || {}) },
    }));
    ctx.route('PUT', '/api/v1/l4/prefs', { need: 'any' }, r => {
      if (!r.body || typeof r.body !== 'object') throw new ctx.HttpError(400, 'body_required');
      let clean;
      try {
        clean = cleanPrefs(r.body);
      } catch (e) {
        throw new ctx.HttpError(400, e.message);
      }
      const row = T('prefs').find(x => x.userId === r.user.id);
      const prefs = { ...(row?.prefs || {}), ...clean };
      if (row) T('prefs').update(row.id, { prefs });
      else T('prefs').insert({ userId: r.user.id, prefs });
      return { prefs: { ...DEFAULTS, ...prefs } };
    });
  },
});
