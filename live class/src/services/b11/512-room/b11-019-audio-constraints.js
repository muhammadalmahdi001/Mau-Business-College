// B11-019: echo cancellation, noise suppression and automatic gain control: requested, negotiated against what the browser supports, and checked against what it actually applied (LC-120, LC-121, LC-122).
import { multi, sget, b11t, prefs11 } from '../../../lib/b11.js';
import {
  audioConstraints,
  negotiateAudio,
  auditApplied,
  classifyBrowser,
} from '../../../../frontend/js/shared/devices.js';
export default multi({
  id: 'audio-constraints',
  code: 'B11-019',
  group: 'room11',
  order: 4119,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-device-select.js',
  limit:
    'TEST IN BROWSER: in Chrome, Edge, Firefox and Safari open a microphone with the three switches on and off and confirm track.getSettings() agrees; the browser report below lists any browser that ignores one.',
  closes: {
    'LC-120': [
      'K',
      'Echo cancellation is requested, negotiated with the browser’s supported list and audited against getSettings(); the check needs real browsers',
    ],
    'LC-121': [
      'K',
      'Noise suppression is requested, negotiated and audited the same way; needs real browsers',
    ],
    'LC-122': [
      'K',
      'Automatic gain control is requested, negotiated and audited the same way; needs real browsers',
    ],
  },
  name: 'Audio processing constraints: request, negotiate and audit echo, noise and gain',
  summary:
    'Gives the page the constraint set (all three on by default, each switchable per person, for example off for music lessons), removes keys the browser does not support, then records whether the browser really applied each one. An administrator sees which browsers ignore which setting.',
  actions: [
    sget(
      'Browsers that ignore a setting',
      '/api/v1/b11/audio/applied-summary',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'browser', label: 'Browser' },
          { key: 'key', label: 'Setting' },
          { key: 'ignored', label: 'Ignored' },
          { key: 'of', label: 'Reports' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'audio-proc');
    const T = b11t(ctx);
    const roles = ['admin', 'trainer', 'student'];
    const DEF = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    ctx.route('GET', '/api/v1/b11/audio/constraints', { need: 'any', roles }, r => ({
      result: { prefs: P.get(r.user.id, DEF), constraints: audioConstraints({ ...P.get(r.user.id, DEF) }) },
    }));
    ctx.route('PUT', '/api/v1/b11/audio/constraints', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, {
        echoCancellation: 'bool',
        noiseSuppression: 'bool',
        autoGainControl: 'bool',
      });
      return {
        result: P.set(r.user.id, {
          echoCancellation: b.echoCancellation,
          noiseSuppression: b.noiseSuppression,
          autoGainControl: b.autoGainControl,
        }),
      };
    });
    ctx.route('POST', '/api/v1/b11/audio/negotiate', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { supported: 'obj' });
      return { result: negotiateAudio(b.supported, audioConstraints({ ...P.get(r.user.id, DEF) })) };
    });
    ctx.route('POST', '/api/v1/b11/audio/applied-check', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { settings: 'obj', wanted: 'obj' });
      const br = classifyBrowser(r.headers['user-agent'] || '');
      const rows = auditApplied(b.settings, b.wanted);
      for (const x of rows)
        T('audio_audit').insert({
          userId: r.user.id,
          browser: br.family,
          key: x.key,
          ok: x.ok,
          ts: Date.now(),
        });
      return { result: { rows } };
    });
    ctx.route('GET', '/api/v1/b11/audio/applied-summary', { need: 'admin' }, () => {
      const by = {};
      for (const x of T('audio_audit').all()) {
        const k = x.browser + '|' + x.key;
        const a = (by[k] ??= { browser: x.browser, key: x.key, ignored: 0, of: 0 });
        a.of++;
        if (x.ok === false) a.ignored++;
      }
      return { result: { rows: Object.values(by).sort((a, b) => b.ignored - a.ignored) } };
    });
  },
});
