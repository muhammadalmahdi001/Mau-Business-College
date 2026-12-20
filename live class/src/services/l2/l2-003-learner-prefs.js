// L2-003: the learner's display and learning preferences, kept on the server so they follow the person
// from the phone to the laptop. Only known keys with known values are stored.
import { learnerService } from '../../lib/l2.js';

const CHOICES = {
  theme: ['auto', 'light', 'dark'],
  text: ['normal', 'large'],
  contrast: ['normal', 'high'],
  motion: ['auto', 'reduced'],
  lang: ['en', 'sw'],
  captionSize: ['small', 'medium', 'large', 'xlarge'],
  captionBg: ['solid', 'soft', 'none'],
  dataSaver: ['off', 'auto', 'on'],
  plannerView: ['week', 'month', 'agenda'],
  reminderLead: [5, 10, 15, 30, 60, 120],
};
const FLAGS = ['captions', 'reminders', 'focusMode', 'sounds', 'compactRoom'];

export const DEFAULT_PREFS = {
  theme: 'auto',
  text: 'normal',
  contrast: 'normal',
  motion: 'auto',
  lang: 'en',
  captions: false,
  captionSize: 'medium',
  captionBg: 'solid',
  dataSaver: 'auto',
  plannerView: 'week',
  reminders: true,
  reminderLead: 15,
  focusMode: false,
  sounds: true,
  compactRoom: false,
};

export function cleanPrefs(ctx, input) {
  const out = {};
  const bad = [];
  for (const [key, value] of Object.entries(input || {})) {
    if (key in CHOICES) {
      if (CHOICES[key].includes(value)) out[key] = value;
      else bad.push(key);
    } else if (FLAGS.includes(key)) {
      if (typeof value === 'boolean') out[key] = value;
      else bad.push(key);
    } else bad.push(key);
  }
  if (bad.length) throw new ctx.HttpError(400, 'invalid_preferences', { keys: bad });
  return out;
}

export default learnerService({
  id: 'l2-learner-prefs',
  code: 'L2-003',
  order: 7003,
  text: 'Learner preferences stored per person: theme, text size, contrast, captions, data saver, reminders',
  routes(ctx, T) {
    const rowOf = uid => T('prefs').find(p => p.userId === uid);
    ctx.route('GET', '/api/v1/learner/prefs', { need: 'any' }, r => {
      const row = rowOf(r.user.id);
      return {
        prefs: { ...DEFAULT_PREFS, ...(row?.prefs || {}) },
        updatedAt: row?.updatedAt || null,
        defaults: DEFAULT_PREFS,
      };
    });
    ctx.route('PUT', '/api/v1/learner/prefs', { need: 'any' }, r => {
      const patch = cleanPrefs(ctx, r.body?.prefs);
      const row = rowOf(r.user.id);
      const next = { ...(row?.prefs || {}), ...patch };
      const saved = row
        ? T('prefs').update(row.id, { prefs: next, updatedAt: Date.now() })
        : T('prefs').insert({ userId: r.user.id, prefs: next, updatedAt: Date.now() });
      return { prefs: { ...DEFAULT_PREFS, ...saved.prefs }, updatedAt: saved.updatedAt };
    });
    ctx.route('DELETE', '/api/v1/learner/prefs', { need: 'any' }, r => {
      const row = rowOf(r.user.id);
      if (row) T('prefs').remove(row.id);
      return { prefs: DEFAULT_PREFS, reset: true };
    });
  },
});
