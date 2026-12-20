// B11-031: the student's list of recordings they may watch, with resume position and caption flag (LC-477).
import { multi, sget, b11t } from '../../../lib/b11.js';
export default multi({
  id: 'student-recordings',
  code: 'B11-031',
  group: 'content11',
  order: 4131,
  who: ['student'],
  st: 'K',
  live: 'live/b11-replay.js',
  limit:
    'TEST IN BROWSER: the Replay tab must list only recordings the student may watch, newest first, and open one at the saved position.',
  closes: {
    'LC-477': [
      'K',
      'Cross-class list of watchable recordings with resume position and caption flag is built and tested; the tab needs a browser',
    ],
  },
  name: 'My recordings across my classes, with resume position',
  summary:
    'Lists every complete recording of the student’s classes that the replay rules allow, newest first, with how much they have watched, where to resume and whether captions exist.',
  actions: [
    sget(
      'My recordings',
      '/api/v1/b11/my-recordings',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'when', label: 'Date', fmt: 'time' },
          { key: 'watchedSec', label: 'Watched (s)' },
          { key: 'captions', label: 'Captions' },
        ],
      },
      { auto: true, who: ['student'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('GET', '/api/v1/b11/my-recordings', { need: 'any', roles: ['student'] }, r => {
      const rows = [];
      for (const rec of ctx.db.t('recordings').where(x => x.state === 'complete')) {
        const s = ctx.db.t('sessions').get(rec.sessionId);
        const c = s && ctx.db.t('classes').get(s.classId);
        if (!c || !ctx.portal.isEnrolled(r.user.externalId, c.cohortId)) continue;
        let ok = false;
        try {
          ok = ctx.replay.allowed(s, c, r.user, { relation: 'student' }).ok;
        } catch {}
        if (!ok) continue;
        const w = T('replay_watch').find(x => x.rid === rec.id && x.userId === r.user.id);
        rows.push({
          recordingId: rec.id,
          sessionId: s.id,
          title: c.title,
          when: s.actualStart || s.plannedStart,
          durationSec: rec.durationSec || null,
          watchedSec: w?.watchedSec || 0,
          resumeAt: w?.lastPos || 0,
          captions: ctx.db.t('captions').where(k => k.recordingId === rec.id).length > 0,
        });
      }
      rows.sort((a, b) => b.when - a.when);
      return { result: { rows } };
    });
  },
});
