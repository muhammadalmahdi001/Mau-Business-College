// B11-021: fallback when the browser lacks media APIs: what works, what to hide, what to tell the person (LC-125).
import { multi, sget, b11t } from '../../../lib/b11.js';
import { mediaSupport, classifyBrowser } from '../../../../frontend/js/shared/devices.js';
export default multi({
  id: 'media-fallback',
  code: 'B11-021',
  group: 'room11',
  order: 4121,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-permission-banner.js',
  limit:
    'TEST IN BROWSER: open the class in an old browser, in an in-app browser (messaging apps) and over plain http; the page must show the message and hide the controls that cannot work.',
  closes: {
    'LC-125': [
      'K',
      'Capability classification, controls to hide and the message text are built and tested; detection of the missing APIs needs real browsers',
    ],
  },
  name: 'Fallback when the browser cannot do media: message and controls to hide',
  summary:
    'The page sends which web features exist. The server classifies the browser as full, listen-only or unable to join, writes the message, and names the controls the page must hide so nobody is offered a button that cannot work.',
  actions: [
    sget(
      'Unsupported browsers seen',
      '/api/v1/b11/media-fallback/seen',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'browser', label: 'Browser' },
          { key: 'level', label: 'Level' },
          { key: 'count', label: 'People' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route(
      'POST',
      '/api/v1/b11/media-fallback',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.body, { caps: 'obj' });
        const s = mediaSupport(b.caps);
        const br = classifyBrowser(r.headers['user-agent'] || '');
        const hide = [
          ...(s.canSpeak ? [] : ['microphone', 'camera']),
          ...(s.canShare ? [] : ['share']),
          ...(s.canChooseSpeaker ? [] : ['speaker_select']),
        ];
        if (s.level !== 'full') {
          const rows = T('fallback_seen');
          const cur = rows.find(x => x.userId === r.user.id);
          const rec = {
            userId: r.user.id,
            browser: br.family + ' ' + (br.version ?? '?'),
            level: s.level,
            ts: Date.now(),
          };
          if (cur) rows.update(cur.id, rec);
          else rows.insert(rec);
        }
        return { result: { ...s, hide } };
      },
    );
    ctx.route('GET', '/api/v1/b11/media-fallback/seen', { need: 'admin' }, () => {
      const by = {};
      for (const x of T('fallback_seen').all()) {
        const k = x.browser + '|' + x.level;
        (by[k] ??= { browser: x.browser, level: x.level, count: 0 }).count++;
      }
      return { result: { rows: Object.values(by).sort((a, b) => b.count - a.count) } };
    });
  },
});
