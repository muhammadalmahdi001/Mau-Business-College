// B11-025: window and tab sharing: the surface policy of the class, the getDisplayMedia options, and a record of what was actually shared (LC-149).
import { multi, sget } from '../../../lib/b11.js';
const ALL = ['monitor', 'window', 'browser'];
export const displayOptions = (allowed = ALL, { audio = false } = {}) => ({
  video: {
    displaySurface: allowed.includes('browser') ? 'browser' : allowed[0] || 'window',
    cursor: 'always',
  },
  audio: !!audio,
  selfBrowserSurface: 'exclude',
  surfaceSwitching: 'include',
  systemAudio: 'exclude',
  monitorTypeSurfaces: allowed.includes('monitor') ? 'include' : 'exclude',
});
export default multi({
  id: 'share-surface',
  code: 'B11-025',
  group: 'room11',
  order: 4125,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-share.js',
  limit:
    'TEST IN BROWSER: share a window, a tab and the whole screen in Chrome, Edge and Firefox; a surface the class does not allow must be stopped within a second and reported.',
  closes: {
    'LC-149': [
      'K',
      'Surface policy per class, getDisplayMedia options (tab first, exclude this page) and the record of the surface chosen are built and tested; the picker is the browser’s',
    ],
  },
  name: 'Window and tab sharing: surface policy and record of what was shared',
  summary:
    'The lead trainer decides which surfaces may be shared (whole screen, window, browser tab). The page asks the browser for the tab picker first and checks the chosen surface against the policy as soon as it is known; a surface that is not allowed is stopped and the person is told why.',
  actions: [
    sget(
      'Allowed surfaces',
      '/api/v1/sessions/:sid/b11/share/policy',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = sid => ctx.sstate(sid, 'b11sharepolicy', () => ({ allowed: ALL }));
    ctx.route('GET', '/api/v1/sessions/:sid/b11/share/policy', { need: 'member' }, r => ({
      result: { allowed: P(r.session.id).allowed, options: displayOptions(P(r.session.id).allowed) },
    }));
    ctx.route('PUT', '/api/v1/sessions/:sid/b11/share/policy', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { allowed: 'arr:1..3' });
      const a = [...new Set(b.allowed)].filter(x => ALL.includes(x));
      if (!a.length) throw new ctx.HttpError(400, 'at_least_one_surface');
      P(r.session.id).allowed = a;
      ctx.save();
      ctx.log.audit(r, 'share.policy', { allowed: a });
      return { result: { allowed: a } };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b11/share/surface', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { displaySurface: 'enum:monitor|window|browser|unknown' });
      const allowed = P(r.session.id).allowed;
      const ok = b.displaySurface === 'unknown' || allowed.includes(b.displaySurface);
      ctx.db.t('b11_share_surfaces').insert({
        sid: r.session.id,
        userId: r.user.id,
        surface: b.displaySurface,
        allowed: ok,
        ts: Date.now(),
      });
      return {
        result: {
          allowed: ok,
          surface: b.displaySurface,
          message: ok
            ? null
            : 'Sharing a ' +
              (b.displaySurface === 'monitor'
                ? 'whole screen'
                : b.displaySurface === 'window'
                  ? 'window'
                  : 'tab') +
              ' is not allowed in this class. Choose: ' +
              allowed.join(', ') +
              '.',
        },
      };
    });
  },
});
