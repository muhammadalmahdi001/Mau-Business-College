// B6-029: when a student’s connection keeps failing, the lead is told with the person’s recent state history and the student gets a recovery checklist; repeated failures suggest audio-only.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'device-failure-responder',
  code: 'B6-029',
  group: 'media6',
  order: 643,
  scope: 'session',
  who: ['staff'],
  name: 'Device failure responder: lead alerted and student guided after repeated media failures',
  closes: {
    'LC-123': ['B', 'Device or connection loss during class triggers staff alert and student guidance'],
  },
  summary:
    'Counts “failed” and “disconnected” media states per person in the last ten minutes. At three, the lead gets an alert and the person gets a checklist (check cable and permissions, close other camera apps, switch to audio-only). At five, audio-only is recommended.',
  actions: [
    get(
      'Struggling now',
      '/api/v1/sessions/:sid/b6/device-failures',
      tbl('rows', 'name|Person', 'failures|Failures (10 min)', 'last|Last failure|time', 'advice|Advice'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const win = 600000;
    const rows = sid => {
      const by = new Map();
      for (const e of ctx.db
        .t('media_events')
        .where(
          e => e.sessionId === sid && ['failed', 'disconnected'].includes(e.state) && Date.now() - e.ts < win,
        )) {
        const x = by.get(e.userId) || { userId: e.userId, failures: 0, last: 0 };
        x.failures++;
        x.last = Math.max(x.last, e.ts);
        by.set(e.userId, x);
      }
      return [...by.values()]
        .map(x => ({
          ...x,
          name: ctx.kit.userName(x.userId),
          advice: x.failures >= 5 ? 'Recommend audio-only' : x.failures >= 3 ? 'Send checklist' : 'Watch',
        }))
        .sort((a, b) => b.failures - a.failures);
    };
    ctx.bus.on('mevent', () => {});
    const origInsert = ctx.db.t('media_events').insert.bind(ctx.db.t('media_events'));
    ctx.db.t('media_events').insert = row => {
      const out = origInsert(row);
      try {
        if (['failed', 'disconnected'].includes(row.state)) {
          const x = rows(row.sessionId).find(y => y.userId === row.userId);
          if (x && x.failures === 3) {
            ctx.kit.alert({
              kind: 'media.device_failure',
              severity: 'warning',
              sessionId: row.sessionId,
              text: `${x.name} has lost the media connection ${x.failures} times in 10 minutes.`,
              key: `b6:dev:${row.sessionId}:${row.userId}`,
              ttlMs: 600000,
            });
            ctx.notify([row.userId], {
              type: 'media.checklist',
              sessionId: row.sessionId,
              title: 'Trouble with your connection?',
              body: 'Check the cable or Wi-Fi, allow microphone and camera in the browser, close other apps that use the camera, then rejoin. If it keeps failing, choose audio-only.',
              dedupeKey: `b6dev:${row.sessionId}:${row.userId}:${Math.floor(Date.now() / 600000)}`,
            });
          }
        }
      } catch {}
      return out;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b6/device-failures', { need: 'staff' }, r => ({
      rows: rows(r.session.id),
    }));
  },
});
